import { type BlobStore, createPostgresBlobStore, type KeyWrapper } from "@agenteschat/adapters";
import { and, type Database, eq, schema } from "@agenteschat/db";
import {
  createArtifact,
  createBlobStoreResolver,
  createCalendarEvent,
  mailDetail,
  notify,
  notifyApproval,
} from "@agenteschat/engine";
import { hashCanonical } from "./crypto";

export interface ShowcaseSeedOptions {
  keyWrapper: KeyWrapper;
  platformBlobs?: BlobStore;
}

/**
 * Idempotently populates showcase-ready Home, Approvals, Working Now (active missions),
 * Threads, Tasks, Drive artifacts, Dashboards, Calendar events, and Connected Apps
 * so every screen in `ergo-zen-poc` is alive immediately on login or redeploy.
 */
export async function ensureZenShowcaseSeeded(
  db: Database,
  orgId: string,
  options: ShowcaseSeedOptions,
): Promise<void> {
  const now = new Date();
  const tMinus = (mins: number) => new Date(now.getTime() - mins * 60_000);
  const tPlusHours = (hours: number) => new Date(now.getTime() + hours * 3600_000);
  const isoDay = (offsetDays: number) => {
    const d = new Date(now.getTime() + offsetDays * 86_400_000);
    return d.toISOString().slice(0, 10);
  };

  const harryId = "user_zen_harry";
  const henryId = "user_zen_henry";
  const danielId = "user_zen_daniel";
  const tyrId = "user_zen_tyr";
  const benId = "user_zen_ben";
  const nikolaId = "user_zen_nikola";
  const guestId = "user_zen_guest";

  const agentRows = await db
    .select({ id: schema.agents.id, handle: schema.agents.handle })
    .from(schema.agents)
    .where(eq(schema.agents.orgId, orgId));
  const agentByHandle = new Map(agentRows.map((a) => [a.handle, a.id]));
  const adaId = agentByHandle.get("ada");
  const theoId = agentByHandle.get("theo");
  const liaId = agentByHandle.get("lia");
  const astraId = agentByHandle.get("astra");
  if (!adaId || !theoId || !liaId || !astraId) return;

  const chanRows = await db
    .select({ id: schema.channels.id, name: schema.channels.name })
    .from(schema.channels)
    .where(eq(schema.channels.orgId, orgId));
  const chanByName = new Map(chanRows.map((c) => [c.name, c.id]));
  const releaseChanId = chanByName.get("ship-log") ?? chanByName.get("release-2-4");
  const opsChanId = chanByName.get("mentor-help") ?? chanByName.get("ops-triage");
  const archChanId = chanByName.get("agent-architecture") ?? chanByName.get("zen-architecture");
  const execSecChanId = chanByName.get("treasury-keys-vault") ?? chanByName.get("exec-security");
  const clientChanId = chanByName.get("demo-showcase") ?? chanByName.get("client-shared");
  if (!releaseChanId || !opsChanId || !archChanId || !execSecChanId || !clientChanId) return;

  const [machine] = await db
    .select({ id: schema.machines.id })
    .from(schema.machines)
    .where(eq(schema.machines.orgId, orgId))
    .limit(1);

  // 1. Connected Apps & Operations Mailbox (completes Lodi 3/3 setup and lights up Connectors & Email Draft cards)
  const desiredConnectors = [
    {
      connector: "github",
      label: "GitHub",
      serverUrl: "https://api.githubcopilot.com/mcp/",
      accountLabel: "CommandOSSLabs",
      toolPrefix: "github",
    },
    {
      connector: "linear",
      label: "Linear",
      serverUrl: "https://mcp.linear.app/mcp",
      accountLabel: "CommandOSS",
      toolPrefix: "linear",
    },
    {
      connector: "url:https://mcp.figma.com/mcp",
      label: "Figma",
      serverUrl: "https://mcp.figma.com/mcp",
      accountLabel: "CommandOSS Design",
      toolPrefix: "figma",
    },
    {
      connector: "url:https://mcp.slack.com/mcp",
      label: "Slack",
      serverUrl: "https://mcp.slack.com/mcp",
      accountLabel: "CommandOSS",
      toolPrefix: "slack",
    },
  ];

  for (const conn of desiredConnectors) {
    await db
      .insert(schema.connectorConnections)
      .values({
        orgId,
        connector: conn.connector,
        label: conn.label,
        serverUrl: conn.serverUrl,
        authType: "api_key",
        accountLabel: conn.accountLabel,
        toolPrefix: conn.toolPrefix,
        reviewedAt: now,
        status: "active",
        createdByUserId: harryId,
      })
      .onConflictDoNothing();
  }

  const [githubConn] = await db
    .select({ id: schema.connectorConnections.id })
    .from(schema.connectorConnections)
    .where(and(eq(schema.connectorConnections.orgId, orgId), eq(schema.connectorConnections.connector, "github")))
    .limit(1);

  let [opsMailbox] = await db
    .select()
    .from(schema.mailAccounts)
    .where(and(eq(schema.mailAccounts.orgId, orgId), eq(schema.mailAccounts.address, "ops@commandoss.com")))
    .limit(1);
  if (!opsMailbox) {
    [opsMailbox] = await db
      .insert(schema.mailAccounts)
      .values({
        orgId,
        provider: "gmail",
        via: "imap",
        address: "ops@commandoss.com",
        label: "CommandOSS Operations",
        status: "active",
        createdByUserId: tyrId,
      })
      .returning();
  }

  // 2. Refresh live status lines on Ada & Theo so Team + Home -> Working Now match active missions
  await db
    .update(schema.agents)
    .set({
      statusEmoji: "",
      statusText: "Running 18 desktop & iPhone sign-in checks on staging",
      statusSource: "self",
    })
    .where(eq(schema.agents.id, theoId));
  await db
    .update(schema.agents)
    .set({
      statusEmoji: "",
      statusText: "Checking key backup script & checksums on Mac Studio",
      statusSource: "self",
    })
    .where(eq(schema.agents.id, adaId));

  // 3. Ensure Lia's release approval has GitHub connector + notification, and seed Astra's pending Gmail renewal draft + 2 decided approvals
  const existingApprovals = await db.select().from(schema.approvals).where(eq(schema.approvals.orgId, orgId));

  const liaPending = existingApprovals.find((a) => a.tool === "github_create_deployment" && a.status === "pending");
  if (liaPending) {
    if (githubConn && !liaPending.connectionId) {
      await db
        .update(schema.approvals)
        .set({ connectionId: githubConn.id })
        .where(eq(schema.approvals.id, liaPending.id));
    }
    await notifyApproval({ db }, liaPending, [harryId, henryId, danielId]).catch(() => {});
  }

  let astraPending = existingApprovals.find((a) => a.tool === "mail_create_draft");
  if (!astraPending && opsMailbox) {
    const astraRunId = Bun.randomUUIDv7();
    const astraTriggerId = Bun.randomUUIDv7();
    const astraCardMsgId = Bun.randomUUIDv7();
    const astraApprovalId = Bun.randomUUIDv7();
    const draftBodyText = [
      "Hi Figma billing team,",
      "",
      "Please keep our CommandOSS November renewal at 12 active seats while we archive two inactive contractor logins before Friday.",
      "",
      "Thanks,",
      "Tyr & CommandOSS Operations",
    ].join("\n");
    const draftParams = {
      to: ["billing@figma.com"],
      cc: ["tyr@commandoss.com"],
      subject: "Confirm November Figma seat count (12 active seats)",
      body: draftBodyText,
    };
    const draftHash = hashCanonical({
      tool: "mail_create_draft",
      scope: "mail:draft",
      connectionId: opsMailbox.id,
      params: draftParams,
    });

    await db.insert(schema.messages).values({
      id: astraTriggerId,
      createdAt: tMinus(15),
      orgId,
      channelId: opsChanId,
      authorType: "person",
      authorUserId: tyrId,
      body: "@astra Figma's November invoice lists 14 seats instead of 12. Prepare a Gmail renewal draft for review before anything goes out.",
      mentionedAgentIds: [astraId],
    });

    await db.insert(schema.agentRuns).values({
      id: astraRunId,
      orgId,
      agentId: astraId,
      channelId: opsChanId,
      threadRootId: astraTriggerId,
      triggerMessageId: astraTriggerId,
      trigger: "mention",
      hop: 1,
      status: "waiting_approval",
      turns: 1,
      brain: "model",
      createdAt: tMinus(14),
      startedAt: tMinus(14),
    });

    await db.insert(schema.messages).values({
      id: astraCardMsgId,
      createdAt: tMinus(14),
      orgId,
      channelId: opsChanId,
      threadId: astraTriggerId,
      authorType: "agent",
      authorAgentId: astraId,
      agentRunId: astraRunId,
      hop: 1,
      body: "",
      meta: { approvalId: astraApprovalId },
    });

    [astraPending] = await db
      .insert(schema.approvals)
      .values({
        id: astraApprovalId,
        orgId,
        runId: astraRunId,
        agentId: astraId,
        channelId: opsChanId,
        threadRootId: astraTriggerId,
        messageId: astraCardMsgId,
        connectionId: opsMailbox.id,
        toolUseId: "toolu_zen_figma_draft_12",
        tool: "mail_create_draft",
        scope: "mail:draft",
        params: draftParams,
        actionHash: draftHash,
        title: "Save Figma 12-seat renewal draft in Gmail",
        detail: mailDetail({
          from: "ops@commandoss.com",
          to: ["billing@figma.com"],
          cc: ["tyr@commandoss.com"],
          bcc: [],
          subject: "Confirm November Figma seat count (12 active seats)",
          body: draftBodyText,
          original: null,
        }),
        why: "Figma's November invoice billed 14 seats (+2 contractor accounts). Prepared a draft reply in ops@commandoss.com for human review before sending.",
        status: "pending",
        ownerUserId: harryId,
        requestedByUserId: tyrId,
        highRisk: false,
        expiresAt: tPlusHours(48),
        createdAt: tMinus(14),
      })
      .returning();

    // Also add 2 historical decided approvals so the Decided tab in Approvals has real records
    const decidedPreviewParams = { channel: "#client-shared", environment: "pilot-staging", checksPassed: 18 };
    await db.insert(schema.approvals).values([
      {
        id: Bun.randomUUIDv7(),
        orgId,
        agentId: theoId,
        channelId: clientChanId,
        threadRootId: Bun.randomUUIDv7(),
        toolUseId: "toolu_zen_client_summary",
        tool: "post_partner_status",
        scope: "channels:write",
        params: decidedPreviewParams,
        actionHash: hashCanonical({ tool: "post_partner_status", params: decidedPreviewParams }),
        title: "Share v2.4.0 sign-in test status in #client-shared",
        detail: "Posts 18/18 passing custom-domain Google sign-in checks to #client-shared without internal notes.",
        why: "External Client asked for an update on custom-domain invite testing.",
        status: "approved",
        ownerUserId: benId,
        requestedByUserId: tyrId,
        decidedByUserId: harryId,
        decidedAt: tMinus(22),
        executedAt: tMinus(22),
        result: { content: "Posted verified 18/18 check summary in #client-shared", isError: false },
        highRisk: false,
        expiresAt: tPlusHours(24),
        createdAt: tMinus(24),
      },
      {
        id: Bun.randomUUIDv7(),
        orgId,
        agentId: adaId,
        channelId: archChanId,
        threadRootId: Bun.randomUUIDv7(),
        connectionId: githubConn?.id ?? null,
        toolUseId: "toolu_zen_pr421_open",
        tool: "create_pull_request",
        scope: "github:pr.write",
        params: { repo: "CommandOSSLabs/ergo-auth", pullNumber: 421 },
        actionHash: hashCanonical({ tool: "create_pull_request", pr: 421 }),
        title: "Open PR #421 for custom-domain Google invite matching",
        detail: "GitHub · CommandOSSLabs/ergo-auth (PR #421 -> staging 2.4.0-rc.4)",
        why: "Fixes HTTP 422 on verified custom email domains with 14 passing unit tests.",
        status: "approved",
        ownerUserId: henryId,
        requestedByUserId: harryId,
        decidedByUserId: henryId,
        decidedAt: tMinus(25),
        executedAt: tMinus(25),
        result: { content: "Opened PR #421 and deployed 2.4.0-rc.4 to staging", isError: false },
        highRisk: false,
        expiresAt: tPlusHours(24),
        createdAt: tMinus(26),
      },
    ]);
  }
  if (astraPending && astraPending.status === "pending") {
    await notifyApproval({ db }, astraPending, [harryId, tyrId, danielId]).catch(() => {});
  }

  // 4. Seed Active Missions + Threads (powers Home -> Working Now, Threads -> Working & Missions, and Task Manager)
  const existingMissions = await db
    .select({ id: schema.missions.id })
    .from(schema.missions)
    .where(eq(schema.missions.orgId, orgId));

  let mentionMsgIdForHarry: string | null = null;

  if (existingMissions.length === 0) {
    // Thread + Active Mission 1: @theo in #release-2-4
    const theoRootId = Bun.randomUUIDv7();
    const theoReplyId = Bun.randomUUIDv7();
    const theoMissionId = Bun.randomUUIDv7();

    await db.insert(schema.messages).values([
      {
        id: theoRootId,
        createdAt: tMinus(9),
        orgId,
        channelId: releaseChanId,
        authorType: "person",
        authorUserId: benId,
        body: "@theo Run the full 18-case desktop and iPhone Safari custom-domain Google sign-in matrix on `2.4.0-rc.4` while @harry reviews the release card.",
        mentionedAgentIds: [theoId],
        mentionedUserIds: [harryId],
      },
      {
        id: theoReplyId,
        createdAt: tMinus(6),
        orgId,
        channelId: releaseChanId,
        threadId: theoRootId,
        authorType: "agent",
        authorAgentId: theoId,
        hop: 1,
        body: "Desktop Chrome, Desktop Safari, and iPhone 15 Pro checks are green (`15/18`). Running the final 3 custom-domain invite redirect checks on iPhone 16 Safari now.",
      },
    ]);

    await db.insert(schema.threads).values({
      orgId,
      channelId: releaseChanId,
      rootMessageId: theoRootId,
      title: "18-viewport Google sign-in verification on v2.4.0-rc.4",
      state: "open",
      openedByReplyAt: tMinus(6),
      createdBy: benId,
    });

    await db.insert(schema.missions).values({
      id: theoMissionId,
      orgId,
      threadRootId: theoRootId,
      channelId: releaseChanId,
      agentId: theoId,
      ownerId: harryId,
      machineId: machine?.id ?? null,
      executor: "agent",
      title: "Run 18 desktop & iPhone Safari sign-in checks on v2.4.0-rc.4",
      goal: "Verify custom-domain Google invite links across desktop and iPhone viewports with zero console errors before v2.4.0 goes live.",
      status: "active",
      mainSessionId: Bun.randomUUIDv7(),
      repoDir: "apps/auth-e2e",
      branch: "agentes/theo/signin-matrix-240",
      baseBranch: "main",
      baseSha: "9f42c18e7b20",
      worktreePath: "worktrees/theo-signin-240",
      worktreeState: "ready",
      planVersion: 1,
      planDone: 3,
      planTotal: 4,
      planWaiting: 0,
      createdBy: benId,
      createdAt: tMinus(8),
      updatedAt: tMinus(2),
      startedAt: tMinus(8),
    });

    await db.insert(schema.missionPlanVersions).values({
      orgId,
      missionId: theoMissionId,
      version: 1,
      source: "executor",
      items: [
        { id: "p1", title: "Verify Gmail & Google Workspace standard login on staging", status: "done" },
        { id: "p2", title: "Test custom-domain invite acceptance on macOS Chrome & Safari", status: "done" },
        { id: "p3", title: "Check mobile layout and error banners at 390px and 320px", status: "done" },
        { id: "p4", title: "Finish iPhone 16 Safari invite cookie round-trip check", status: "doing" },
      ],
    });

    // Thread + Active Mission 2: @ada in #zen-architecture (+ direct @harry mention from Henry)
    const adaRootId = Bun.randomUUIDv7();
    const adaReplyId = Bun.randomUUIDv7();
    const henryMentionId = Bun.randomUUIDv7();
    const adaMissionId = Bun.randomUUIDv7();
    mentionMsgIdForHarry = henryMentionId;

    await db.insert(schema.messages).values([
      {
        id: adaRootId,
        createdAt: tMinus(13),
        orgId,
        channelId: archChanId,
        authorType: "person",
        authorUserId: nikolaId,
        body: "@ada Dry-run Sunday's key rotation script and portable workspace export checksums on `ergo-byoc-mac-studio-01`.",
        mentionedAgentIds: [adaId],
      },
      {
        id: adaReplyId,
        createdAt: tMinus(10),
        orgId,
        channelId: archChanId,
        threadId: adaRootId,
        authorType: "agent",
        authorAgentId: adaId,
        hop: 1,
        body: "Outbound tunnel and zero-port firewall checks passed (`2/3`). Verifying the redacted `.ergo-bundle.json` signature round-trip on Mac Studio now.",
      },
      {
        id: henryMentionId,
        createdAt: tMinus(5),
        orgId,
        channelId: archChanId,
        threadId: adaRootId,
        authorType: "person",
        authorUserId: henryId,
        body: "@harry Once @theo finishes step 4/4 on iPhone Safari, we are clear to hold-to-approve `v2.4.0` in Approvals.",
        mentionedUserIds: [harryId],
      },
    ]);

    await db.insert(schema.threads).values({
      orgId,
      channelId: archChanId,
      rootMessageId: adaRootId,
      title: "Sunday key rotation dry-run & bundle checksum check",
      state: "open",
      openedByReplyAt: tMinus(10),
      createdBy: nikolaId,
    });

    await db.insert(schema.missions).values({
      id: adaMissionId,
      orgId,
      threadRootId: adaRootId,
      channelId: archChanId,
      agentId: adaId,
      ownerId: henryId,
      machineId: machine?.id ?? null,
      executor: "claude",
      title: "Verify Sunday key rotation script & bundle checksums",
      goal: "Dry-run Sunday's hardware key backup script and portable export verification on ergo-byoc-mac-studio-01.",
      status: "active",
      mainSessionId: Bun.randomUUIDv7(),
      repoDir: "packages/security-vault",
      branch: "agentes/ada/key-rotation-check",
      baseBranch: "main",
      baseSha: "9f42c18e7b20",
      worktreePath: "worktrees/ada-key-check",
      worktreeState: "ready",
      planVersion: 1,
      planDone: 2,
      planTotal: 3,
      planWaiting: 0,
      createdBy: nikolaId,
      createdAt: tMinus(12),
      updatedAt: tMinus(3),
      startedAt: tMinus(12),
    });

    await db.insert(schema.missionPlanVersions).values({
      orgId,
      missionId: adaMissionId,
      version: 1,
      source: "executor",
      items: [
        { id: "k1", title: "Confirm 0 open inbound ports on ergo-byoc-mac-studio-01", status: "done" },
        { id: "k2", title: "Verify API credentials strip cleanly from portable export", status: "done" },
        { id: "k3", title: "Run ML-DSA-65 receipt signature round-trip on backup archive", status: "doing" },
      ],
    });
  }

  // 5. Seed Inbox Notifications for Harry ("Waiting on you" mention + "Since your last visit" completed work)
  if (mentionMsgIdForHarry) {
    await notify(
      { db },
      {
        orgId,
        userIds: [harryId],
        kind: "mention",
        groupKey: `seed-mention-henry-v240`,
        waiting: false,
        actor: { type: "user", id: henryId },
        source: {
          channelId: archChanId,
          messageId: mentionMsgIdForHarry,
          label: "zen-architecture",
        },
        latest: {
          text: "@harry Once @theo finishes step 4/4 on iPhone Safari, we are clear to hold-to-approve v2.4.0 in Approvals.",
        },
      },
    ).catch(() => {});
  }

  const [morningRoutine] = await db
    .select({ id: schema.routines.id, name: schema.routines.name })
    .from(schema.routines)
    .where(eq(schema.routines.orgId, orgId))
    .limit(1);

  if (morningRoutine) {
    await notify(
      { db },
      {
        orgId,
        userIds: [harryId],
        kind: "routine_finished",
        groupKey: `seed-routine-done:${morningRoutine.id}`,
        waiting: false,
        actor: { type: "agent", id: liaId },
        source: {
          channelId: releaseChanId,
          routineId: morningRoutine.id,
          label: morningRoutine.name,
        },
        latest: {
          title: morningRoutine.name,
          text: "3 PRs merged overnight, 0 open blockers on staging 2.4.0-rc.4.",
        },
      },
    ).catch(() => {});
  }

  await notify(
    { db },
    {
      orgId,
      userIds: [harryId],
      kind: "agent_reply",
      groupKey: `seed-agent-reply:${releaseChanId}:pr421`,
      waiting: false,
      actor: { type: "agent", id: adaId },
      source: {
        channelId: releaseChanId,
        label: "release-2-4",
      },
      latest: {
        text: "Opened PR #421 on ergo-byoc-mac-studio-01 and passed all 14 custom-domain Google invite tests.",
      },
    },
  ).catch(() => {});

  // 6. Seed More Kanban Tasks (#18..#20) + Due Dates + Task Comments
  const existingTask18 = await db
    .select({ id: schema.issues.id })
    .from(schema.issues)
    .where(and(eq(schema.issues.orgId, orgId), eq(schema.issues.number, 18)))
    .limit(1);

  if (!existingTask18[0]) {
    await db
      .insert(schema.issueCounters)
      .values({ orgId, last: 20 })
      .onConflictDoUpdate({ target: schema.issueCounters.orgId, set: { last: 20 } });

    await db
      .update(schema.issues)
      .set({ dueDate: isoDay(0) })
      .where(and(eq(schema.issues.orgId, orgId), eq(schema.issues.number, 14)));
    await db
      .update(schema.issues)
      .set({ dueDate: isoDay(1) })
      .where(and(eq(schema.issues.orgId, orgId), eq(schema.issues.number, 15)));
    await db
      .update(schema.issues)
      .set({ dueDate: isoDay(2) })
      .where(and(eq(schema.issues.orgId, orgId), eq(schema.issues.number, 16)));

    const [task18] = await db
      .insert(schema.issues)
      .values({
        orgId,
        number: 18,
        title: "Hold-to-approve v2.4.0 production rollout & customer note",
        description: "Review @lia's SHA-256 deployment card in Approvals once @theo completes iPhone Safari checks.",
        status: "todo",
        priority: "high",
        assigneeType: "person",
        assigneeId: harryId,
        labels: ["release-2.4", "approval"],
        dueDate: isoDay(0),
        channelId: releaseChanId,
        criteria: [
          {
            id: "r1",
            text: "Confirm PR #421 unit tests green on Mac Studio",
            done: true,
            doneBy: { type: "agent", id: adaId },
          },
          { id: "r2", text: "Hold 0.6s to approve v2.4.0 production deploy", done: false },
        ],
        createdByType: "agent",
        createdById: liaId,
      })
      .returning();

    await db.insert(schema.issues).values([
      {
        orgId,
        number: 19,
        title: "Confirm 12 active Figma seats before Friday renewal",
        description: "Review @astra's Gmail draft in Approvals so Figma renews at 12 seats instead of 14.",
        status: "todo",
        priority: "normal",
        assigneeType: "person",
        assigneeId: tyrId,
        labels: ["operations", "billing"],
        dueDate: isoDay(3),
        channelId: opsChanId,
        createdByType: "agent",
        createdById: astraId,
      },
      {
        orgId,
        number: 20,
        title: "Add iPhone 16 Safari & 320px viewports to sign-in smoke suite",
        description: "Added mobile viewport assertions for custom-domain Google invite links.",
        status: "done",
        priority: "normal",
        assigneeType: "person",
        assigneeId: benId,
        labels: ["qa", "mobile"],
        dueDate: isoDay(-1),
        channelId: releaseChanId,
        createdByType: "person",
        createdById: benId,
      },
    ]);

    if (task18) {
      await db.insert(schema.issueActivity).values([
        {
          orgId,
          issueId: task18.id,
          kind: "comment",
          authorType: "agent",
          authorId: liaId,
          text: "Staged the v2.4.0 deployment card in `#release-2-4` with commit `9f42c18e7b20` and customer changelog notes.",
        },
        {
          orgId,
          issueId: task18.id,
          kind: "comment",
          authorType: "person",
          authorId: henryId,
          text: "Diff and action hash look clean. Ready for @harry's hold-to-approve check.",
        },
      ]);
    }
  }

  // 7. Seed My Home Mural Widgets + Shared Workspace Dashboard
  const existingBoards = await db
    .select({ id: schema.dashboards.id, kind: schema.dashboards.kind })
    .from(schema.dashboards)
    .where(eq(schema.dashboards.orgId, orgId));

  if (!existingBoards.some((b) => b.kind === "home")) {
    const [harryHome] = await db
      .insert(schema.dashboards)
      .values({
        orgId,
        kind: "home",
        title: "",
        ownerUserId: harryId,
        audience: "private",
        editPolicy: "owner",
        homeTiles: [
          { key: "waiting", position: 0, w: 2, h: 1 },
          { key: "working", position: 1, w: 2, h: 1 },
        ],
      })
      .returning();

    if (harryHome) {
      const homeWidgets = [
        {
          agentId: theoId,
          title: "Staging sign-in checks",
          prompt: "Count passing desktop and iPhone sign-in checks on staging",
          format: "kpi",
          kind: "kpi",
          position: 2,
          w: 1,
          h: 1,
          sources: ["ergo-byoc-mac-studio-01"],
          spec: {
            kind: "kpi",
            value: 18,
            suffix: "/18",
            delta: { text: "100% green", up: true },
            note: "Desktop & iPhone Safari suite",
            spark: [12, 14, 15, 17, 18, 18],
          },
          summary: "18/18 sign-in checks passing",
        },
        {
          agentId: adaId,
          title: "Signed action records",
          prompt: "Share of agent actions and approvals with verified ML-DSA-65 signatures",
          format: "kpi",
          kind: "kpi",
          position: 3,
          w: 1,
          h: 1,
          sources: ["Safety & Export"],
          spec: {
            kind: "kpi",
            value: 100,
            suffix: "%",
            delta: { text: "0 tampered", up: true },
            note: "Verified across 4 AI teammates",
            spark: [100, 100, 100, 100, 100],
          },
          summary: "100% signed action provenance",
        },
        {
          agentId: astraId,
          title: "Completed runs this week",
          prompt: "Tasks completed by each AI teammate over the last 7 days",
          format: "bars",
          kind: "bars",
          position: 4,
          w: 2,
          h: 1,
          sources: ["CommandOSS Workspace"],
          spec: {
            kind: "bars",
            labels: ["Ada", "Theo", "Lia", "Astra"],
            values: [64, 46, 32, 29],
            unit: "runs",
            note: "171 verified runs · $18.40 daily spend",
          },
          summary: "171 verified runs across 4 agents",
        },
      ];

      for (const w of homeWidgets) {
        const [inserted] = await db
          .insert(schema.dashboardWidgets)
          .values({
            orgId,
            dashboardId: harryHome.id,
            agentId: w.agentId,
            title: w.title,
            prompt: w.prompt,
            format: w.format,
            kind: w.kind,
            spec: w.spec,
            sources: w.sources,
            position: w.position,
            w: w.w,
            h: w.h,
            schedule: "manual",
            status: "ok",
            createdByUserId: harryId,
            refreshedAt: tMinus(4),
            titleSetByUser: true,
          })
          .returning();
        if (inserted) {
          await db.insert(schema.dashboardWidgetUpdates).values({
            orgId,
            widgetId: inserted.id,
            status: "ok",
            summary: w.summary,
            spec: w.spec,
            createdAt: tMinus(4),
          });
        }
      }
    }
  }

  if (!existingBoards.some((b) => b.kind === "board")) {
    const [sharedBoard] = await db
      .insert(schema.dashboards)
      .values({
        orgId,
        kind: "board",
        title: "CommandOSS Release & Operations Overview",
        about: "Live v2.4.0 rollout gates, staging sign-in response times, and November software renewals.",
        ownerUserId: harryId,
        ownerAgentId: liaId,
        audience: "workspace",
        editPolicy: "owner",
        pinned: true,
        position: 0,
      })
      .returning();

    if (sharedBoard) {
      const boardWidgets = [
        {
          agentId: liaId,
          title: "v2.4.0 rollout readiness",
          format: "goal",
          kind: "goal",
          position: 0,
          w: 1,
          h: 1,
          sources: ["GitHub", "#release-2-4"],
          spec: {
            kind: "goal",
            pct: 92,
            line: "11 of 12 release gates green",
            note: "Waiting on Hold-to-Approve",
          },
          summary: "92% ready (11/12 gates)",
        },
        {
          agentId: astraId,
          title: "November software budget",
          format: "kpi",
          kind: "kpi",
          position: 1,
          w: 1,
          h: 1,
          sources: ["Google Drive", "Gmail"],
          spec: {
            kind: "kpi",
            value: 4200,
            prefix: "$",
            delta: { text: "On budget", up: true },
            note: "Figma 12-seat adjustment staged",
            spark: [4350, 4280, 4200, 4200],
          },
          summary: "$4,200 monthly SaaS spend",
        },
        {
          agentId: theoId,
          title: "Staging sign-in latency",
          format: "line",
          kind: "line",
          position: 2,
          w: 2,
          h: 1,
          sources: ["ergo-byoc-mac-studio-01"],
          spec: {
            kind: "line",
            labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Today"],
            values: [42, 38, 34, 29, 23, 19],
            unit: "ms",
            note: "19 ms p95 on custom-domain invite check",
          },
          summary: "19 ms p95 sign-in latency",
        },
        {
          agentId: liaId,
          title: "Active release & ops queue",
          format: "list",
          kind: "list",
          position: 3,
          w: 2,
          h: 1,
          sources: ["Approvals", "Tasks"],
          spec: {
            kind: "list",
            rows: [
              { text: "PR #421 custom-domain Google sign-in", meta: "14/14 green", tone: "ok" },
              { text: "Release v2.4.0 production deploy", meta: "Hold to approve", tone: "warn" },
              { text: "Figma 12-seat November renewal draft", meta: "Draft queued", tone: "warn" },
              { text: "Mac Studio outbound encrypted runner", meta: "0 open ports", tone: "ok" },
            ],
          },
          summary: "2 items awaiting human approval",
        },
      ];

      for (const w of boardWidgets) {
        const [inserted] = await db
          .insert(schema.dashboardWidgets)
          .values({
            orgId,
            dashboardId: sharedBoard.id,
            agentId: w.agentId,
            title: w.title,
            prompt: w.title,
            format: w.format,
            kind: w.kind,
            spec: w.spec,
            sources: w.sources,
            position: w.position,
            w: w.w,
            h: w.h,
            schedule: "manual",
            status: "ok",
            createdByUserId: harryId,
            refreshedAt: tMinus(5),
            titleSetByUser: true,
          })
          .returning();
        if (inserted) {
          await db.insert(schema.dashboardWidgetUpdates).values({
            orgId,
            widgetId: inserted.id,
            status: "ok",
            summary: w.summary,
            spec: w.spec,
            createdAt: tMinus(5),
          });
        }
      }
    }
  }

  // 8. Seed Drive Files (`artifacts` + blob bytes so every Drive row previews & downloads cleanly)
  const existingArtifacts = await db
    .select({ id: schema.artifacts.id })
    .from(schema.artifacts)
    .where(eq(schema.artifacts.orgId, orgId))
    .limit(1);

  if (!existingArtifacts[0]) {
    const platform = options.platformBlobs ?? createPostgresBlobStore(db);
    const blobs = createBlobStoreResolver({
      db,
      keyWrappers: [options.keyWrapper],
      platform,
    });
    const artifactDeps = { db, blobs };

    await createArtifact(artifactDeps, { type: "person", userId: harryId }, orgId, {
      title: "v2.4.0 Customer Release Notes & Sign-In Checklist",
      channelId: releaseChanId,
      content: {
        kind: "document",
        markdown: [
          "# CommandOSS Release v2.4.0",
          "",
          "## What shipped",
          "1. **Custom-Domain Google Invite Sign-In (`PR #421`)**: Verified company email domains now pass `/api/auth/google-invite` cleanly without `HTTP 422`.",
          "2. **18-Viewport Browser Verification**: `@theo` checked macOS Chrome, macOS Safari, iPhone 15 Pro, and iPhone 16 viewports.",
          "3. **Signed Action History**: Every deploy and approval writes a tamper-checked ML-DSA-65 record in **Safety & Export**.",
        ].join("\n"),
      },
    });

    await createArtifact(artifactDeps, { type: "person", userId: henryId }, orgId, {
      title: "PR #421 Diff: Custom-Domain Google Invite Verification",
      channelId: releaseChanId,
      content: {
        kind: "diff",
        files: [
          {
            path: "packages/auth/google-invite.ts",
            patch: [
              "@@ -42,7 +42,9 @@ export async function verifyGoogleInviteDomain(invite, profile) {",
              "-  if (profile.hd !== invite.orgPrimaryDomain) {",
              "-    throw new AuthError(422, 'domain_mismatch');",
              "+  const allowedDomains = new Set([invite.orgPrimaryDomain, ...invite.verifiedCustomDomains]);",
              "+  if (!allowedDomains.has(profile.hd)) {",
              "+    throw new AuthError(422, 'domain_mismatch');",
              "   }",
              "   return acceptWorkspaceInvite(invite.id, profile.email);",
            ].join("\n"),
          },
        ],
      },
    });

    await createArtifact(artifactDeps, { type: "person", userId: tyrId }, orgId, {
      title: "November 2026 Cloud & SaaS Renewal Tracker",
      channelId: opsChanId,
      content: {
        kind: "table",
        columns: ["Vendor", "Owner", "Active Seats", "Monthly Spend", "Status"],
        rows: [
          ["Datapipe Analytics", "Tyr", "Workspace", "$4,200", "Approved · Matches cap"],
          ["Figma Organization", "Tyr", "12 seats", "$540", "Pending Gmail draft approval"],
          ["Linear Business", "Harry Phan", "12 seats", "$192", "Verified · No increase"],
          ["Cloudflare Zero Trust", "Nikola Le", "12 seats", "$0 (Free tier)", "Active · 0 open ports"],
        ],
      },
    });

    await createArtifact(artifactDeps, { type: "person", userId: nikolaId }, orgId, {
      title: "Mac Studio Zero-Port Runner Setup Guide",
      channelId: archChanId,
      content: {
        kind: "document",
        markdown: [
          "# Pairing `ergo-byoc-mac-studio-01`",
          "",
          "1. Outbound-only post-quantum mTLS tunnel with **0 open inbound firewall ports**.",
          "2. Scoped workspace folder `/Volumes/Dev/ergo-byoc-runner` granted only to `@ada` and `@theo`.",
          "3. API keys stay sealed on the control plane and never enter exported `.ergo-bundle.json` files.",
        ].join("\n"),
      },
    });

    await createArtifact(artifactDeps, { type: "person", userId: tyrId }, orgId, {
      title: "Partner Pilot Sign-In Verification Summary",
      channelId: clientChanId,
      content: {
        kind: "document",
        markdown: [
          "# Partner Pilot Sign-In Status (`v2.4.0-rc.4`)",
          "",
          "All custom-domain Google invite checks passed across desktop and mobile browsers (`18/18 OK`).",
          "Shared strictly with `#client-shared` pilot participants; internal rooms remain isolated.",
        ].join("\n"),
      },
    });

    await createArtifact(artifactDeps, { type: "person", userId: harryId }, orgId, {
      title: "Private Leadership Key Rotation & Pricing Floor Brief",
      channelId: execSecChanId,
      content: {
        kind: "document",
        markdown: [
          "# Leadership Security & Partner Floor (`#exec-security`)",
          "",
          "1. Enterprise partner floor remains `$2,500/mo`.",
          "2. Sunday 02:00 ICT root key rotation runs on sealed hardware keys; scoped strictly to `#exec-security`.",
        ].join("\n"),
      },
    });
  }

  // 9. Seed Team Calendar Events + 1 Agent Proposal
  const existingEvents = await db
    .select({ id: schema.calendarEvents.id })
    .from(schema.calendarEvents)
    .where(eq(schema.calendarEvents.orgId, orgId))
    .limit(1);

  if (!existingEvents[0]) {
    const calDeps = { db };
    await createCalendarEvent(calDeps, harryId, orgId, {
      title: "v2.4.0 Production Release Sign-Off",
      description: "Final hold-to-approve check with @lia, @theo, Harry Phan, and Henry Nguyen.",
      start: tPlusHours(2).toISOString(),
      end: tPlusHours(2.5).toISOString(),
      timezone: "Asia/Ho_Chi_Minh",
      location: "#release-2-4",
      channelId: releaseChanId,
      participants: [
        { type: "person", id: harryId },
        { type: "person", id: henryId },
        { type: "agent", id: liaId },
        { type: "agent", id: theoId },
      ],
    });

    await createCalendarEvent(calDeps, tyrId, orgId, {
      title: "Partner Pilot Sign-In Walkthrough",
      description: "Walk External Client through custom-domain Google sign-in in #client-shared.",
      start: tPlusHours(20).toISOString(),
      end: tPlusHours(21).toISOString(),
      timezone: "Asia/Ho_Chi_Minh",
      location: "#client-shared · Google Meet",
      channelId: clientChanId,
      participants: [
        { type: "person", id: tyrId },
        { type: "person", id: danielId },
        { type: "person", id: guestId },
        { type: "agent", id: astraId },
      ],
    });

    await createCalendarEvent(calDeps, henryId, orgId, {
      title: "Safety Rules & Mac Runner Weekly Check",
      description: "Review the 9 workspace safety rules and Sunday hardware key backup status.",
      start: tPlusHours(44).toISOString(),
      end: tPlusHours(45).toISOString(),
      timezone: "Asia/Ho_Chi_Minh",
      recurrence: "weekly",
      location: "#zen-architecture",
      channelId: archChanId,
      participants: [
        { type: "person", id: henryId },
        { type: "person", id: nikolaId },
        { type: "person", id: harryId },
        { type: "agent", id: adaId },
      ],
    });

    await db.insert(schema.calendarProposals).values({
      orgId,
      agentId: liaId,
      requesterUserId: harryId,
      channelId: releaseChanId,
      title: "24h Post-Release v2.4.0 Customer Check-In",
      description: "Review custom-domain Google invite metrics 24 hours after v2.4.0 goes live.",
      startAt: tPlusHours(26),
      endAt: tPlusHours(26.5),
      participants: [
        { type: "person", id: harryId },
        { type: "person", id: tyrId },
        { type: "agent", id: liaId },
      ],
      note: "Proposed by @lia so we confirm zero 422 invite errors after tomorrow's rollout.",
      status: "pending",
    });
  }
}
