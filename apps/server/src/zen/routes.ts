import { and, eq, isNull, schema } from "@agenteschat/db";
import { requirePermission } from "@agenteschat/engine";
import { z } from "zod";
import { type AppDeps, createAppRouter, requireSession } from "../routes/app/context";
import { publishBridgeEvent } from "./bridge-events";
import { registerDopaMarketAppRoutes } from "./dopa-markets";
import {
  appendZenReceipt,
  listZenDecisions,
  listZenEntities,
  listZenReceipts,
  simulateZenTamperCheck,
  updateZenDecision,
  verifyZenLedger,
} from "./ledger";
import { ZEN_DEMO_PERSONAS } from "./seed";
import {
  assignZenIssueToPr,
  attachZenSessionAddon,
  attemptZenStaffAction,
  checkZenStaffPolicyProbe,
  exportZenEvidencePack,
  finishZenStaffTask,
  getZenOrgPublishedKey,
  handoffZenStaffSession,
  loadZenStaffState,
  resolveZenStaffWarrant,
  revokeZenAlwaysGrantAudited,
  sendZenSessionControlInput,
  setZenStaffConnectionStateAudited,
  simulateZenStaffCrashRecovery,
  startZenStaffSession,
  updateZenStaffPassAudited,
  updateZenStaffPlanAudited,
  updateZenStaffPlugins,
  verifyZenEvidencePackOffline,
  type ZenEvidencePack,
} from "./staff";
import {
  clearOrgLiveGateway,
  deletePoolAccount,
  generateLiveChatReply,
  getOrgLiveGatewayPublicView,
  mintGeminiFreeAccount,
  resolveActiveLiveGateway,
  runGatewayPlayground,
  saveOrgLiveGateway,
  saveOrgRoutingTiers,
  syncPoolAccountModels,
  updatePoolAccountState,
  upsertPoolAccount,
} from "./zroute-gateway";
import { probeLiveGatewayModels } from "./zroute-gateway-protocol";

export async function ensureNonGuestStaffActor(db: AppDeps["db"], userId: string, orgId: string): Promise<boolean> {
  await requirePermission(db, userId, orgId, "read");
  const heldRoles = await db
    .select({ name: schema.orgRoles.name })
    .from(schema.organizationMemberRoles)
    .innerJoin(schema.orgRoles, eq(schema.organizationMemberRoles.roleId, schema.orgRoles.id))
    .where(and(eq(schema.organizationMemberRoles.orgId, orgId), eq(schema.organizationMemberRoles.userId, userId)));
  return !heldRoles.some((r) => r.name.toLowerCase().includes("guest"));
}

function guestForbiddenJson(c: { json: (body: unknown, status: 403) => Response }) {
  return c.json(
    {
      ok: false,
      code: "FORBIDDEN_GUEST",
      message: "External guests have read-only access and cannot modify AI Staff sessions or policy.",
    },
    403,
  );
}

async function parseJsonBody<T extends z.ZodTypeAny>(
  req: { text: () => Promise<string> },
  schema: T,
  allowEmpty = false,
): Promise<
  { ok: true; data: z.infer<T> } | { ok: false; errorBody: { ok: false; error: { code: string; message: string } } }
> {
  let rawObj: unknown = {};
  let rawText = "";
  try {
    rawText = await req.text();
  } catch {
    return {
      ok: false,
      errorBody: { ok: false, error: { code: "invalid_request", message: "Unable to read request body" } },
    };
  }
  if (rawText.trim().length > 0) {
    try {
      rawObj = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        errorBody: { ok: false, error: { code: "invalid_request", message: "Invalid JSON request body" } },
      };
    }
  } else if (!allowEmpty) {
    return {
      ok: false,
      errorBody: { ok: false, error: { code: "invalid_request", message: "JSON request body is required" } },
    };
  }
  const parsed = schema.safeParse(rawObj);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const msg = firstIssue
      ? `${firstIssue.path.join(".") || "body"}: ${firstIssue.message}`
      : "Invalid request payload";
    return {
      ok: false,
      errorBody: { ok: false, error: { code: "invalid_request", message: msg } },
    };
  }
  return { ok: true, data: parsed.data };
}

export function zenAppRoutes(deps: AppDeps) {
  const app = createAppRouter(deps);
  app.use("/organizations/:orgId/zen/*", requireSession(deps.auth));
  registerDopaMarketAppRoutes(app, deps, ensureNonGuestStaffActor);

  app.get("/organizations/:orgId/zen/overview", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    await requirePermission(deps.db, user.id, orgId, "read");

    const [verification, decisions, receipts, entities, staff] = await Promise.all([
      verifyZenLedger(deps.db, orgId),
      listZenDecisions(deps.db, orgId),
      listZenReceipts(deps.db, orgId, 30),
      listZenEntities(deps.db, orgId),
      loadZenStaffState(deps.db, orgId),
    ]);

    return c.json({
      codename: "ZEN",
      product: "Ergo (PoC · CommandOSS Customer Zero)",
      personas: ZEN_DEMO_PERSONAS,
      currentUser: { id: user.id, name: user.name, email: user.email },
      verification,
      decisions,
      receipts,
      entities,
      staff,
    });
  });

  app.get("/organizations/:orgId/zen/staff", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    await requirePermission(deps.db, user.id, orgId, "read");
    const [staff, verification] = await Promise.all([
      loadZenStaffState(deps.db, orgId),
      verifyZenLedger(deps.db, orgId),
    ]);
    return c.json({ staff, verification });
  });

  app.post("/organizations/:orgId/zen/staff/sessions", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const parsed = z
      .object({
        title: z.string().max(240).default("Inspect repository and prepare draft PR"),
        codingAgent: z.enum(["Claude Code", "Codex"]).default("Claude Code"),
        originDevice: z.enum(["macbook", "iphone", "android"]).default("macbook"),
        requestedLocation: z.enum(["auto", "laptop", "always_on_mac", "cloud"]).default("auto"),
        authMode: z.enum(["vendor_cli_local", "zroute_cloud", "byok_api_key", "consumer_login"]).optional(),
        confirmCloud: z.boolean().optional(),
      })
      .parse(await c.req.json());
    const result = await startZenStaffSession(deps.db, {
      orgId,
      ...parsed,
      actorUserId: user.id,
      actorName: user.name,
    });
    if (!result.ok) {
      return c.json(result, 409);
    }
    publishBridgeEvent(orgId, "staff_session_started", { sessionId: result.session.id });
    return c.json(result);
  });

  app.post("/organizations/:orgId/zen/staff/handoff", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const parsed = z
      .object({
        sessionId: z.string().optional(),
        targetLocation: z.enum(["laptop", "always_on_mac", "cloud", "iphone", "android"]),
        targetDeviceId: z
          .enum(["dev_macbook_pro", "dev_mac_mini", "dev_cloud_sandbox", "dev_iphone", "dev_android"])
          .optional(),
      })
      .parse(await c.req.json());
    const result = await handoffZenStaffSession(deps.db, {
      orgId,
      sessionId: parsed.sessionId,
      targetLocation: parsed.targetLocation,
      targetDeviceId: parsed.targetDeviceId,
      actorUserId: user.id,
      actorName: user.name,
    });
    if ("ok" in result && !result.ok) {
      return c.json(result, 409);
    }
    publishBridgeEvent(orgId, "staff_handoff", { targetLocation: parsed.targetLocation });
    return c.json(result);
  });

  app.post("/organizations/:orgId/zen/staff/control-input", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const parsed = z
      .object({
        sessionId: z.string(),
        deviceId: z.enum(["dev_macbook_pro", "dev_mac_mini", "dev_cloud_sandbox", "dev_iphone", "dev_android"]),
        command: z.string().min(1).max(240),
      })
      .parse(await c.req.json());
    const result = await sendZenSessionControlInput(deps.db, {
      orgId,
      ...parsed,
      actorUserId: user.id,
      actorName: user.name,
    });
    if (!result.ok) {
      return c.json(result, 409);
    }
    publishBridgeEvent(orgId, "staff_input", { sessionId: parsed.sessionId });
    return c.json(result);
  });

  app.post("/organizations/:orgId/zen/staff/crash-recover", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const parsed = z.object({ sessionId: z.string().optional() }).parse(await c.req.json());
    const result = await simulateZenStaffCrashRecovery(deps.db, {
      orgId,
      sessionId: parsed.sessionId,
      actorUserId: user.id,
      actorName: user.name,
    });
    publishBridgeEvent(orgId, "staff_crash_recovered", { sessionId: parsed.sessionId ?? null });
    return c.json(result);
  });

  app.post("/organizations/:orgId/zen/staff/connection", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const parsed = z
      .object({
        sessionId: z.string().optional(),
        online: z.boolean(),
      })
      .parse(await c.req.json());
    const result = await setZenStaffConnectionStateAudited(deps.db, {
      orgId,
      ...parsed,
      actorUserId: user.id,
      actorName: user.name,
    });
    publishBridgeEvent(orgId, "staff_connection", { online: parsed.online });
    return c.json(result);
  });

  app.post("/organizations/:orgId/zen/staff/finish", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const parsed = z
      .object({
        sessionId: z.string(),
        outcome: z.enum(["done", "failed", "blocked"]),
        reason: z.string().max(400).default(""),
      })
      .parse(await c.req.json());
    const result = await finishZenStaffTask(deps.db, {
      orgId,
      ...parsed,
      actorUserId: user.id,
      actorName: user.name,
    });
    publishBridgeEvent(orgId, "staff_task_finished", { sessionId: parsed.sessionId, outcome: parsed.outcome });
    return c.json(result);
  });

  app.post("/organizations/:orgId/zen/staff/addons", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const parsed = z
      .object({
        sessionId: z.string(),
        name: z.string().min(1).max(120),
        kind: z.enum(["skill", "mcp"]),
        approved: z.boolean().default(true),
      })
      .parse(await c.req.json());
    const result = await attachZenSessionAddon(deps.db, {
      orgId,
      ...parsed,
      actorUserId: user.id,
      actorName: user.name,
    });
    if (!result.ok) {
      return c.json(result, 409);
    }
    publishBridgeEvent(orgId, "staff_addons", { sessionId: parsed.sessionId });
    return c.json(result);
  });

  app.post("/organizations/:orgId/zen/staff/pass", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const parsed = z
      .object({
        addDomain: z.string().max(120).optional(),
        removeDomain: z.string().max(120).optional(),
        addTool: z.string().max(80).optional(),
        removeTool: z.string().max(80).optional(),
        addCommand: z.string().max(120).optional(),
        removeCommand: z.string().max(120).optional(),
        addPath: z.string().max(160).optional(),
        removePath: z.string().max(160).optional(),
        addSecretRef: z.string().max(80).optional(),
        removeSecretRef: z.string().max(80).optional(),
        budgetLimitUsd: z.number().positive().max(10000).optional(),
        expiresAt: z.string().max(60).optional(),
      })
      .parse(await c.req.json());
    const result = await updateZenStaffPassAudited(deps.db, {
      orgId,
      ...parsed,
      actorUserId: user.id,
      actorName: user.name,
    });
    publishBridgeEvent(orgId, "staff_pass_updated", {});
    return c.json(result);
  });

  app.post("/organizations/:orgId/zen/staff/policy-toggle", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const parsed = z
      .object({
        reachable: z.boolean().optional(),
        policyPlugin: z.string().max(80).optional(),
        verifiabilityPlugin: z.string().max(80).optional(),
      })
      .parse(await c.req.json());
    const updated = await updateZenStaffPlugins(deps.db, {
      orgId,
      policyReachable: parsed.reachable,
      policyPlugin: parsed.policyPlugin,
      verifiabilityPlugin: parsed.verifiabilityPlugin,
      actorUserId: user.id,
      actorName: user.name,
    });
    const writeProbe = checkZenStaffPolicyProbe(orgId, { isWrite: true, actionKey: "git:merge_pr" });
    const readProbe = checkZenStaffPolicyProbe(orgId, { isWrite: false, actionKey: "fs:read", toolName: "read_file" });
    publishBridgeEvent(orgId, "staff_plugins_updated", {});
    return c.json({ staff: updated.staff, receiptId: updated.receiptId, writeProbe, readProbe });
  });

  app.post("/organizations/:orgId/zen/staff/policy-probe", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const parsed = z
      .object({
        isWrite: z.boolean(),
        actionKey: z.string().default("git:merge_pr"),
        toolName: z.string().default("gh_pr_merge"),
        target: z.string().default("ErgoAILabs/ErgoBot#421"),
        command: z.string().max(240).optional(),
        estimatedSpendUsd: z.number().min(0).max(10000).optional(),
        sessionId: z.string().optional(),
      })
      .parse(await c.req.json());
    const result = await attemptZenStaffAction(deps.db, {
      orgId,
      ...parsed,
      actorUserId: user.id,
      actorName: user.name,
    });
    publishBridgeEvent(orgId, "staff_policy_check", { allowed: result.allowed });
    return c.json(result);
  });

  app.post("/organizations/:orgId/zen/staff/warrants/:warrantId/resolve", async (c) => {
    const orgId = c.req.param("orgId");
    const warrantId = c.req.param("warrantId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const parsed = z
      .object({
        decision: z.enum(["approved", "denied", "timeout"]),
        scope: z.enum(["action", "session", "always"]).optional(),
      })
      .parse(await c.req.json());
    const result = await resolveZenStaffWarrant(deps.db, {
      orgId,
      warrantId,
      decision: parsed.decision,
      scope: parsed.scope,
      actorUserId: user.id,
      actorName: user.name,
    });
    if ("ok" in result && !result.ok) {
      return c.json(result, 409);
    }
    publishBridgeEvent(orgId, "staff_warrant_resolved", { warrantId, decision: parsed.decision });
    return c.json(result);
  });

  app.post("/organizations/:orgId/zen/staff/grants/:grantId/revoke", async (c) => {
    const orgId = c.req.param("orgId");
    const grantId = c.req.param("grantId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const result = await revokeZenAlwaysGrantAudited(deps.db, {
      orgId,
      grantId,
      actorUserId: user.id,
      actorName: user.name,
    });
    publishBridgeEvent(orgId, "staff_pass_updated", { revokedGrantId: grantId });
    return c.json(result);
  });

  app.post("/organizations/:orgId/zen/staff/assign-issue", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const parsed = z
      .object({
        issueKey: z.string().max(40),
        issueTitle: z.string().max(240),
        repo: z.string().max(120).optional(),
        codingAgent: z.enum(["Claude Code", "Codex"]).optional(),
        targetLocation: z.enum(["always_on_mac", "cloud"]).optional(),
      })
      .parse(await c.req.json());
    const result = await assignZenIssueToPr(deps.db, {
      orgId,
      ...parsed,
      actorUserId: user.id,
      actorName: user.name,
    });
    if ("ok" in result && !result.ok) {
      return c.json(result, 409);
    }
    publishBridgeEvent(orgId, "staff_issue_assigned", { issueKey: parsed.issueKey });
    return c.json(result);
  });

  app.post("/organizations/:orgId/zen/staff/plan", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const parsed = z
      .object({
        activePlan: z.enum(["Free ($0/mo)", "Pro ($20/mo)", "Team ($40/seat)"]).optional(),
        cloudModelAccess: z.enum(["zroute", "byok_api_key"]).optional(),
        alwaysOnMacConnected: z.boolean().optional(),
        preferredTarget: z.enum(["always_on_mac", "cloud"]).optional(),
        roleEnabled: z.boolean().optional(),
      })
      .parse(await c.req.json());
    const staff = await updateZenStaffPlanAudited(deps.db, { orgId, ...parsed });
    publishBridgeEvent(orgId, "staff_role_updated", { activePlan: parsed.activePlan ?? null });
    return c.json({ staff });
  });

  app.get("/organizations/:orgId/zen/staff/public-key", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    await requirePermission(deps.db, user.id, orgId, "read");
    return c.json(getZenOrgPublishedKey(orgId));
  });

  app.get("/organizations/:orgId/zen/staff/evidence-pack", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    await requirePermission(deps.db, user.id, orgId, "read");
    const sessionId = c.req.query("sessionId") || undefined;
    try {
      return c.json(await exportZenEvidencePack(deps.db, orgId, sessionId));
    } catch (err) {
      return c.json({ ok: false, message: err instanceof Error ? err.message : "Session not found" }, 404);
    }
  });

  app.post("/organizations/:orgId/zen/staff/evidence-pack/verify", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    await requirePermission(deps.db, user.id, orgId, "read");
    const body = (await c.req.json()) as ZenEvidencePack & { expectedOrgPublicKeyHex?: string };
    const expectedKey = body.expectedOrgPublicKeyHex ?? getZenOrgPublishedKey(orgId).orgPublicKeyHex;
    return c.json(verifyZenEvidencePackOffline(body, expectedKey));
  });

  const decisionBody = z.object({
    status: z.enum(["pending", "agree", "adjust"]),
    note: z.string().max(1000).default(""),
  });

  app.post("/organizations/:orgId/zen/decisions/:decisionId", async (c) => {
    const orgId = c.req.param("orgId");
    const decisionId = c.req.param("decisionId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }

    const parsed = decisionBody.parse(await c.req.json());
    const result = await updateZenDecision(deps.db, {
      orgId,
      decisionId,
      status: parsed.status,
      note: parsed.note,
      actorUserId: user.id,
      actorName: user.name,
    });
    const verification = await verifyZenLedger(deps.db, orgId);
    publishBridgeEvent(orgId, "decision_updated", { decisionId, status: parsed.status });
    return c.json({ ...result, verification });
  });

  app.post("/organizations/:orgId/zen/tamper-check", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    await requirePermission(deps.db, user.id, orgId, "read");
    const result = await simulateZenTamperCheck(deps.db, orgId);
    return c.json(result);
  });

  app.get("/organizations/:orgId/zen/export-bundle", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    await requirePermission(deps.db, user.id, orgId, "read");

    const [agentRows, skillRows, credRows, receipts] = await Promise.all([
      deps.db
        .select({
          id: schema.agents.id,
          handle: schema.agents.handle,
          name: schema.agents.name,
          role: schema.agents.role,
          model: schema.agents.model,
          instructions: schema.agents.instructions,
          appearance: schema.agents.appearance,
          monthlyBudgetNanoUsd: schema.agents.monthlyBudgetNanoUsd,
        })
        .from(schema.agents)
        .where(and(eq(schema.agents.orgId, orgId), isNull(schema.agents.deletedAt))),
      deps.db
        .select({
          slug: schema.skills.slug,
          name: schema.skills.name,
          description: schema.skills.description,
          version: schema.skills.version,
          body: schema.skills.body,
        })
        .from(schema.skills)
        .where(eq(schema.skills.orgId, orgId)),
      deps.db
        .select({
          provider: schema.providerCredentials.provider,
          label: schema.providerCredentials.label,
          keyHint: schema.providerCredentials.keyHint,
          options: schema.providerCredentials.options,
        })
        .from(schema.providerCredentials)
        .where(and(eq(schema.providerCredentials.orgId, orgId), isNull(schema.providerCredentials.revokedAt))),
      listZenReceipts(deps.db, orgId, 15),
    ]);

    return c.json({
      format: "ergo-bundle/v1",
      epic: "ZEN-E15 (No Vendor Lock-In)",
      exportedAt: new Date().toISOString(),
      exportedBy: { id: user.id, email: user.email },
      secretsIncluded: false,
      secretPolicy: "Zero raw API keys or vault secrets exported; credential references carry provider + keyHint only.",
      providerReferences: credRows.map((cr) => ({
        provider: cr.provider,
        label: cr.label,
        keyHintRedacted: `***${cr.keyHint}`,
        endpointBaseUrl: cr.options?.endpoint?.baseURL ?? null,
      })),
      agents: agentRows,
      skillsMarkdown: skillRows,
      provenanceReceipts: receipts,
    });
  });

  app.get("/organizations/:orgId/zen/gateway", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    return c.json(await getOrgLiveGatewayPublicView(deps.db, orgId, deps.adapters.keyWrapper));
  });

  app.post("/organizations/:orgId/zen/gateway/probe", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const bodyRes = await parseJsonBody(
      c.req,
      z.object({
        baseURL: z.string().min(1).max(500),
        style: z.enum(["openai", "anthropic", "gemini"]).default("openai"),
        preset: z.string().max(80).optional(),
        apiKey: z.string().max(1000).optional(),
        useSavedKey: z.boolean().optional(),
      }),
    );
    if (!bodyRes.ok) return c.json(bodyRes.errorBody, 400);
    const parsed = bodyRes.data;

    let apiKey = parsed.apiKey?.trim() ?? "";
    if (!apiKey && parsed.useSavedKey !== false) {
      const active = await resolveActiveLiveGateway(deps.db, orgId, deps.adapters.keyWrapper);
      if (active) apiKey = active.apiKey;
    }
    if (!apiKey) {
      return c.json(
        { ok: false, status: 400, latencyMs: 0, models: [], error: "Enter an API key or save a gateway key first." },
        400,
      );
    }
    const allowPrivate = process.env.MODEL_ENDPOINTS_PRIVATE === "true" || process.env.NODE_ENV === "test";
    const result = await probeLiveGatewayModels({
      baseURL: parsed.baseURL,
      style: parsed.style,
      preset: parsed.preset,
      apiKey,
      allowPrivate,
    });
    return c.json(result, result.ok ? 200 : 400);
  });

  app.post("/organizations/:orgId/zen/gateway", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const bodyRes = await parseJsonBody(
      c.req,
      z.object({
        preset: z.string().min(1).max(80).default("zroute-prod"),
        style: z.enum(["openai", "anthropic", "gemini"]).default("openai"),
        baseURL: z.string().min(1).max(500),
        apiKey: z.string().max(1000).optional(),
        defaultModel: z.string().max(200).optional(),
        fastModel: z.string().max(200).optional(),
        fallbackModels: z.array(z.string().max(200)).max(8).optional(),
        discoveredModels: z
          .array(z.object({ id: z.string().max(200), label: z.string().max(200) }))
          .max(100)
          .optional(),
        enabled: z.boolean().default(true),
      }),
    );
    if (!bodyRes.ok) return c.json(bodyRes.errorBody, 400);
    const parsed = bodyRes.data;

    const allowPrivate = process.env.MODEL_ENDPOINTS_PRIVATE === "true" || process.env.NODE_ENV === "test";
    let view: Awaited<ReturnType<typeof saveOrgLiveGateway>>;
    try {
      view = await saveOrgLiveGateway(deps.db, deps.adapters.keyWrapper, {
        orgId,
        preset: parsed.preset,
        style: parsed.style,
        baseURL: parsed.baseURL,
        apiKey: parsed.apiKey,
        defaultModel: parsed.defaultModel,
        fastModel: parsed.fastModel,
        fallbackModels: parsed.fallbackModels,
        discoveredModels: parsed.discoveredModels,
        enabled: parsed.enabled,
        updatedBy: user.name,
        allowPrivate,
      });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 400);
    }

    await appendZenReceipt(deps.db, {
      orgId,
      actorId: user.id,
      actorKind: "person",
      actionType: "gateway.configured",
      epicRef: "ZEN-GW",
      targetRef: view.baseURL,
      summary: `${user.name} activated ${view.preset} live AI gateway (${view.defaultModel || "auto-catalog"})`,
      payload: {
        preset: view.preset,
        style: view.style,
        baseURL: view.baseURL,
        keyMask: view.keyMask,
        defaultModel: view.defaultModel,
        enabled: view.enabled,
      },
    });
    publishBridgeEvent(orgId, "gateway_updated", { preset: view.preset, model: view.defaultModel });
    return c.json(view);
  });

  app.post("/organizations/:orgId/zen/gateway/test-chat", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const bodyRes = await parseJsonBody(
      c.req,
      z.object({
        prompt: z
          .string()
          .min(1)
          .max(1000)
          .default("Confirm live ZRoute connectivity for Ergo ZEN in one short sentence."),
      }),
      true,
    );
    if (!bodyRes.ok) return c.json(bodyRes.errorBody, 400);
    const parsed = bodyRes.data;

    const res = await generateLiveChatReply(deps.db, orgId, deps.adapters.keyWrapper, {
      system: "You are @ada, Staff Engineer in CommandOSS Ergo ZEN. Reply concisely.",
      messages: [{ role: "user", content: parsed.prompt }],
      personaHandle: "ada",
    });

    if (!res.ok) {
      return c.json({ ok: false, error: res.error }, 400);
    }
    const receipt = await appendZenReceipt(deps.db, {
      orgId,
      actorId: user.id,
      actorKind: "person",
      actionType: "gateway.test_chat",
      epicRef: "ZEN-GW",
      targetRef: res.model,
      summary: `${user.name} verified live ZRoute reply via ${res.model} in ${res.latencyMs}ms`,
      payload: {
        preset: res.preset,
        model: res.model,
        latencyMs: res.latencyMs,
        failoverCount: res.failoverCount,
      },
    });
    return c.json({
      ok: true,
      reply: res.reply,
      model: res.model,
      latencyMs: res.latencyMs,
      failoverCount: res.failoverCount,
      usage: res.usage,
      receiptId: receipt.receiptId,
    });
  });

  app.delete("/organizations/:orgId/zen/gateway", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const view = await clearOrgLiveGateway(deps.db, orgId);
    await appendZenReceipt(deps.db, {
      orgId,
      actorId: user.id,
      actorKind: "person",
      actionType: "gateway.reset",
      epicRef: "ZEN-GW",
      targetRef: "demo-gateway",
      summary: `${user.name} reset AI chat gateway to built-in demo mode`,
      payload: { resetBy: user.name },
    });
    publishBridgeEvent(orgId, "gateway_updated", { preset: "demo", model: "" });
    return c.json(view);
  });

  app.post("/organizations/:orgId/zen/gateway/accounts", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const bodyRes = await parseJsonBody(
      c.req,
      z.object({
        accountId: z.string().max(100).optional(),
        label: z.string().max(120).optional(),
        preset: z.string().min(1).max(80).default("zroute-prod"),
        style: z.enum(["openai", "anthropic", "gemini"]).default("openai"),
        baseURL: z.string().min(1).max(500),
        apiKey: z.string().max(1000).optional(),
        defaultModel: z.string().max(200).optional(),
        discoveredModels: z
          .array(z.object({ id: z.string().max(200), label: z.string().max(200) }))
          .max(100)
          .optional(),
        priority: z.number().int().min(1).max(1000).optional(),
        enabled: z.boolean().optional(),
      }),
    );
    if (!bodyRes.ok) return c.json(bodyRes.errorBody, 400);
    const parsed = bodyRes.data;

    const allowPrivate = process.env.MODEL_ENDPOINTS_PRIVATE === "true" || process.env.NODE_ENV === "test";
    try {
      await upsertPoolAccount(deps.db, deps.adapters.keyWrapper, {
        orgId,
        ...parsed,
        updatedBy: user.name,
        allowPrivate,
      });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 400);
    }
    await appendZenReceipt(deps.db, {
      orgId,
      actorId: user.id,
      actorKind: "person",
      actionType: "gateway.account_upserted",
      epicRef: "ZEN-GW",
      targetRef: parsed.baseURL,
      summary: `${user.name} saved pool account ${parsed.label || parsed.preset}`,
      payload: { preset: parsed.preset, style: parsed.style, baseURL: parsed.baseURL },
    });
    publishBridgeEvent(orgId, "gateway_updated", { preset: parsed.preset, action: "account_upserted" });
    return c.json(await getOrgLiveGatewayPublicView(deps.db, orgId, deps.adapters.keyWrapper));
  });

  app.post("/organizations/:orgId/zen/gateway/accounts/:accountId/sync", async (c) => {
    const orgId = c.req.param("orgId");
    const accountId = c.req.param("accountId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const syncRes = await syncPoolAccountModels(deps.db, orgId, accountId, deps.adapters.keyWrapper);
    const view = await getOrgLiveGatewayPublicView(deps.db, orgId, deps.adapters.keyWrapper);
    return c.json({ ...syncRes, view }, syncRes.ok ? 200 : 400);
  });

  app.post("/organizations/:orgId/zen/gateway/accounts/:accountId/state", async (c) => {
    const orgId = c.req.param("orgId");
    const accountId = c.req.param("accountId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const bodyRes = await parseJsonBody(
      c.req,
      z.object({
        enabled: z.boolean().optional(),
        clearAuthError: z.boolean().optional(),
        clearCooldown: z.boolean().optional(),
      }),
    );
    if (!bodyRes.ok) return c.json(bodyRes.errorBody, 400);
    const parsed = bodyRes.data;
    await updatePoolAccountState(deps.db, orgId, accountId, parsed);
    publishBridgeEvent(orgId, "gateway_updated", { accountId, action: "account_state" });
    return c.json(await getOrgLiveGatewayPublicView(deps.db, orgId, deps.adapters.keyWrapper));
  });

  app.delete("/organizations/:orgId/zen/gateway/accounts/:accountId", async (c) => {
    const orgId = c.req.param("orgId");
    const accountId = c.req.param("accountId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    await deletePoolAccount(deps.db, orgId, accountId);
    await appendZenReceipt(deps.db, {
      orgId,
      actorId: user.id,
      actorKind: "person",
      actionType: "gateway.account_removed",
      epicRef: "ZEN-GW",
      targetRef: accountId,
      summary: `${user.name} removed pool account ${accountId}`,
      payload: { accountId },
    });
    publishBridgeEvent(orgId, "gateway_updated", { accountId, action: "account_removed" });
    return c.json(await getOrgLiveGatewayPublicView(deps.db, orgId, deps.adapters.keyWrapper));
  });

  app.post("/organizations/:orgId/zen/gateway/routing", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const slotSchema = z.object({ accountId: z.string().min(1).max(120), model: z.string().max(200).default("") });
    const tierSchema = z.object({
      primary: slotSchema.nullable().default(null),
      fallbacks: z.array(slotSchema).max(5).default([]),
    });
    const bodyRes = await parseJsonBody(
      c.req,
      z.object({
        default: tierSchema.optional(),
        fast: tierSchema.optional(),
        coding: tierSchema.optional(),
      }),
    );
    if (!bodyRes.ok) return c.json(bodyRes.errorBody, 400);
    const parsed = bodyRes.data;
    await saveOrgRoutingTiers(deps.db, orgId, parsed, user.name);
    await appendZenReceipt(deps.db, {
      orgId,
      actorId: user.id,
      actorKind: "person",
      actionType: "gateway.routing_updated",
      epicRef: "ZEN-GW",
      targetRef: "routing-tiers",
      summary: `${user.name} updated ZRoute routing tiers (default, fast, coding)`,
      payload: { tiers: Object.keys(parsed) },
    });
    publishBridgeEvent(orgId, "gateway_updated", { action: "routing_updated" });
    return c.json(await getOrgLiveGatewayPublicView(deps.db, orgId, deps.adapters.keyWrapper));
  });

  app.post("/organizations/:orgId/zen/gateway/playground", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const bodyRes = await parseJsonBody(
      c.req,
      z.object({
        prompt: z.string().min(1).max(2000),
        system: z.string().max(1000).optional(),
        columns: z
          .array(
            z.object({
              label: z.string().max(80).optional(),
              accountId: z.string().max(120).optional(),
              model: z.string().max(200).optional(),
            }),
          )
          .max(3)
          .optional(),
      }),
    );
    if (!bodyRes.ok) return c.json(bodyRes.errorBody, 400);
    const parsed = bodyRes.data;

    const result = await runGatewayPlayground(deps.db, orgId, deps.adapters.keyWrapper, parsed);
    await appendZenReceipt(deps.db, {
      orgId,
      actorId: user.id,
      actorKind: "person",
      actionType: "gateway.playground_run",
      epicRef: "ZEN-GW",
      targetRef: `${result.columns.length} columns`,
      summary: `${user.name} ran ${result.columns.length}-column gateway comparison`,
      payload: { live: result.live, models: result.columns.map((col) => col.model) },
    });
    return c.json(result);
  });

  app.post("/organizations/:orgId/zen/gateway/mint-gemini-free", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuestStaffActor(deps.db, user.id, orgId))) {
      return guestForbiddenJson(c);
    }
    const minted = await mintGeminiFreeAccount(deps.db, deps.adapters.keyWrapper, orgId, user.name);
    if (!minted.ok) {
      return c.json({ ok: false, error: minted.error }, 400);
    }
    await appendZenReceipt(deps.db, {
      orgId,
      actorId: user.id,
      actorKind: "person",
      actionType: "gateway.gemini_free_minted",
      epicRef: "ZEN-GW",
      targetRef: minted.accountId,
      summary: `${user.name} provisioned a Gemini Free credits account in the pool`,
      payload: { accountId: minted.accountId },
    });
    return c.json({ ok: true, accountId: minted.accountId, view: minted.publicView });
  });

  return app;
}
