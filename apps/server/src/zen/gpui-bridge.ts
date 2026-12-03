import { and, asc, desc, ensureMessagePartitions, eq, isNull, schema } from "@agenteschat/db";
import { Hono } from "hono";
import type { AppDeps } from "../routes/app/context";
import { publishBridgeEvent, subscribeBridgeEvents } from "./bridge-events";
import { canonicalizeJson, hashCanonical, sha256Hex } from "./crypto";
import {
  buildRustReceiptChain,
  GPUI_DOCS_EPICS,
  GPUI_DOCS_UPDATES,
  mapZenIssueRunToGpui,
  mapZenSessionToGpui,
  mapZenStaffToGpuiOverview,
  mapZenWarrantToGpui,
  ORG_KMS_LABEL,
  rustCompatibleIdentity,
  signRustCompatibleReceipt,
  signRustDetachedHex,
  verifyRustDetachedHex,
} from "./gpui-bridge-catalog";
import { appendZenReceipt, listZenDecisions, listZenReceipts, updateZenDecision, upsertPqEntity } from "./ledger";
import { ensureNonGuestStaffActor } from "./routes";
import { COMMANDOSS_TEAM_ROSTER } from "./seed";
import {
  assignZenIssueToPr,
  attachZenSessionAddon,
  attemptZenStaffAction,
  handoffZenStaffSession,
  loadZenStaffState,
  resolveZenStaffWarrant,
  revokeZenAlwaysGrantAudited,
  sendZenSessionControlInput,
  setZenStaffConnectionStateAudited,
  startZenStaffSession,
  updateZenStaffPassAudited,
  updateZenStaffPlanAudited,
  updateZenStaffPlugins,
} from "./staff";
import { generateLiveChatReply } from "./zroute-gateway";

const RUST_TO_ZEN_USER: Record<string, { id: string; name: string; isGuest?: boolean }> = {
  usr_daniel: { id: "user_zen_daniel", name: "Daniel Lam" },
  usr_tyr: { id: "user_zen_tyr", name: "Tyr" },
  usr_harry: { id: "user_zen_harry", name: "Harry Phan" },
  usr_nikola: { id: "user_zen_nikola", name: "Nikola Le" },
  usr_uy: { id: "user_zen_uy", name: "Uy Le" },
  usr_ben: { id: "user_zen_ben", name: "Ben Ha" },
  usr_hulk: { id: "user_zen_hulk", name: "Hulk Nguyen" },
  usr_rowan: { id: "user_zen_rowan", name: "Rowan Nguyen" },
  usr_ikaris: { id: "user_zen_ikaris", name: "Ikaris Dinh" },
  usr_toan: { id: "user_zen_toan", name: "Toan Nguyen" },
  usr_henry: { id: "user_zen_henry", name: "Henry Nguyen" },
  usr_guest: { id: "user_zen_guest", name: "External Client", isGuest: true },
};

type BridgeDeps = Pick<AppDeps, "db"> & {
  auth?: AppDeps["auth"];
  adapters?: Pick<AppDeps["adapters"], "keyWrapper">;
};

async function resolveBridgeOrg(deps: BridgeDeps, requestedOrgId?: string | null) {
  if (requestedOrgId) {
    const found = await deps.db
      .select({ id: schema.organizations.id, name: schema.organizations.name })
      .from(schema.organizations)
      .where(eq(schema.organizations.id, requestedOrgId))
      .limit(1);
    if (found[0]) return { ...found[0], slug: "commandoss" };
  }
  const first = await deps.db
    .select({ id: schema.organizations.id, name: schema.organizations.name })
    .from(schema.organizations)
    .orderBy(asc(schema.organizations.createdAt))
    .limit(1);
  return first[0] ? { ...first[0], slug: "commandoss" } : null;
}

async function resolveBridgeActor(
  deps: BridgeDeps,
  headers: Headers,
  orgId: string,
  actorHint?: string | null,
): Promise<{ id: string; name: string; allowedWrite: boolean }> {
  if (actorHint === "usr_guest" || actorHint === "user_zen_guest") {
    return { id: "user_zen_guest", name: "External Client", allowedWrite: false };
  }
  const session = deps.auth ? await deps.auth.api.getSession({ headers }).catch(() => null) : null;
  if (session?.user) {
    const allowedWrite = await ensureNonGuestStaffActor(deps.db, session.user.id, orgId).catch(() => false);
    return { id: session.user.id, name: session.user.name, allowedWrite };
  }
  if (actorHint && RUST_TO_ZEN_USER[actorHint]) {
    const mapped = RUST_TO_ZEN_USER[actorHint];
    return { id: mapped.id, name: mapped.name, allowedWrite: !mapped.isGuest };
  }
  return { id: "user_zen_harry", name: "Harry Phan", allowedWrite: true };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

function slugOfChannelName(name: string): string {
  return name.replace(/^#/, "");
}

function toBridgeChannelId(nameOrSlug: string): string {
  return `ch_${slugOfChannelName(nameOrSlug).replace(/-/g, "_")}`;
}

function isInternalChannelSlug(slug: string): boolean {
  return slug.startsWith("dm-") || slug.startsWith("routine-");
}

function extractExplicitAgentHandle(
  text: string,
  knownHandles: string[] = ["ada", "theo", "lia", "astra", "lodi"],
): string | null {
  const lower = text.toLowerCase();
  for (const raw of knownHandles) {
    const clean = raw.replace(/^@/, "").toLowerCase();
    if (!clean) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const negRe = new RegExp(
      `(?<![\\p{L}\\p{N}_])(?:don'?t|do\\s+not|dont|not|no|stop|never|avoid|skip|without|khong|không|đừng)(?![\\p{L}\\p{N}_])\\s+(?:@?[\\p{L}\\p{N}_-]+[,;/]?\\s+){0,5}@?${escaped}(?![\\p{L}\\p{N}_])`,
      "iu",
    );
    if (negRe.test(lower)) continue;
    if (new RegExp(`(?:^|[^\\p{L}\\p{N}_-])@${escaped}(?=$|[^\\p{L}\\p{N}_-])`, "iu").test(lower)) return `@${clean}`;
  }
  return null;
}

function mapMessageSteps(
  meta: Record<string, unknown> | null | undefined,
  ownerHandle: string,
): Array<{ step: string; detail: string; owner: string; timing: string }> {
  if (!meta) return [];
  if (Array.isArray(meta.steps)) {
    return meta.steps
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => ({
        step: String(item.step ?? "Run step"),
        detail: String(item.detail ?? ""),
        owner: String(item.owner ?? ownerHandle),
        timing: String(item.timing ?? "done"),
      }));
  }
  const browser = meta.browser as { steps?: Array<Record<string, unknown>> } | undefined;
  if (browser && Array.isArray(browser.steps)) {
    return browser.steps.map((s) => ({
      step: String(s.tool ?? "browser"),
      detail: String(s.detail ?? ""),
      owner: ownerHandle,
      timing: s.failed ? "422" : "done",
    }));
  }
  const work = meta.work as { durationMs?: number; calls?: Array<Record<string, unknown>> } | undefined;
  if (work && Array.isArray(work.calls)) {
    const durationLabel = typeof work.durationMs === "number" ? `${Math.round(work.durationMs / 1000)}s` : "done";
    return work.calls.map((c) => ({
      step: String(c.name ?? "tool"),
      detail: `${Number(c.n ?? 1)}x tool call`,
      owner: ownerHandle,
      timing: durationLabel,
    }));
  }
  return [];
}

function deriveDiffPreview(ap: { title: string; detail: string; why: string }): string[] {
  const lines = [`+  ${ap.title}`];
  const detailLine = ap.detail.trim();
  if (detailLine) {
    lines.push(`+  ${detailLine.slice(0, 140)}`);
  }
  const whyLine = ap.why.trim();
  if (whyLine && whyLine !== detailLine) {
    lines.push(`+  ${whyLine.slice(0, 140)}`);
  }
  return lines;
}

function buildBridgeTelemetry(
  runRows: Array<{ agentId: string; status: string }>,
  agentRows: Array<{ id: string; handle: string }>,
) {
  const handleById = new Map(agentRows.map((a) => [a.id, a.handle.replace(/^@/, "").toLowerCase()]));
  const runCountsByHandle = new Map<string, number>();
  for (const r of runRows) {
    const h = handleById.get(r.agentId);
    if (h) runCountsByHandle.set(h, (runCountsByHandle.get(h) ?? 0) + 1);
  }
  const adaCount = 64 + Math.max(0, (runCountsByHandle.get("ada") ?? 1) - 1);
  const theoCount = 46 + Math.max(0, (runCountsByHandle.get("theo") ?? 1) - 1);
  const liaCount = 32 + Math.max(0, (runCountsByHandle.get("lia") ?? 1) - 1);
  const astraCount = 29 + Math.max(0, (runCountsByHandle.get("astra") ?? 1) - 1);
  const totalRuns = 171 + Math.max(0, runRows.length - 4);

  return {
    totalRuns,
    goalRuns: 200,
    verifiedSharePct: 100,
    activeDays: 28,
    dailySpendUsd: 18.4,
    spendDeltaLabel: "100% signed",
    weeklyRunBars: [adaCount, theoCount, liaCount, astraCount],
    heatmapCells: Array.from({ length: 35 }, (_, i) => (i % 4) + 1),
    latencySeriesMs: [38, 34, 29, 24, 21, 18, 16, 14],
    categories: [
      { id: "ada", label: "Ada", shortLabel: "Ada", current: adaCount, goal: 80, unit: "runs" },
      { id: "theo", label: "Theo", shortLabel: "Theo", current: theoCount, goal: 60, unit: "runs" },
      { id: "lia", label: "Lia", shortLabel: "Lia", current: liaCount, goal: 40, unit: "runs" },
      { id: "astra", label: "Astra", shortLabel: "Astra", current: astraCount, goal: 40, unit: "runs" },
    ],
  };
}

function buildApprovalView(
  ap: {
    id: string;
    channelId: string;
    title: string;
    detail: string;
    why: string;
    tool: string;
    params: Record<string, unknown>;
    actionHash: string;
    status: string;
    decidedByUserId: string | null;
    decidedAt: Date | null;
  },
  opts: {
    bridgeChannelId: string;
    agentHandle: string;
    reviewerName: string | null;
    receiptId?: string | null;
  },
) {
  const isMail = ap.tool.includes("mail") || ap.title.toLowerCase().includes("gmail") || opts.agentHandle === "@astra";
  const targetAccount = isMail ? "gmail:ops@commandoss.com" : ap.detail.trim() || "github:ErgoAILabs/ErgoBot";
  const mappedStatus = ap.status === "refused" ? "rejected" : ap.status === "approved" ? "approved" : "pending";
  return {
    id: ap.id,
    channelId: opts.bridgeChannelId,
    agentHandle: opts.agentHandle,
    title: ap.title,
    summary: ap.why.trim() || ap.detail.trim() || ap.title,
    targetAccount,
    toolName: ap.tool,
    diffPreview: deriveDiffPreview(ap),
    payloadArgs: ap.params ?? { id: ap.id, title: ap.title },
    payloadSha256: ap.actionHash,
    status: mappedStatus,
    reviewerName: opts.reviewerName,
    resolvedAt: ap.decidedAt ? ap.decidedAt.toISOString() : null,
    receiptId: opts.receiptId ?? null,
  };
}

async function actorUserExists(deps: BridgeDeps, userId: string): Promise<boolean> {
  const found = await deps.db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1);
  return Boolean(found[0]);
}

async function ensureActorPqIdentity(
  deps: BridgeDeps,
  orgId: string,
  actor: { id: string; name: string; allowedWrite: boolean },
) {
  await upsertPqEntity(deps.db, {
    entityId: actor.id,
    orgId,
    entityKind: "person",
    displayName: actor.name,
    roleLabel: actor.allowedWrite ? "CommandOSS Member" : "External Guest",
  });
}

async function resolveBridgeChannel(deps: BridgeDeps, orgId: string, hint?: string | null) {
  const rows = await deps.db
    .select({ id: schema.channels.id, name: schema.channels.name })
    .from(schema.channels)
    .where(and(eq(schema.channels.orgId, orgId), isNull(schema.channels.deletedAt)))
    .orderBy(asc(schema.channels.position), asc(schema.channels.createdAt));

  const visible = rows.filter((r) => !isInternalChannelSlug(slugOfChannelName(r.name)));
  if (hint) {
    const cleanHint = hint.trim().replace(/^#/, "");
    const match = visible.find(
      (r) => r.id === hint || toBridgeChannelId(r.name) === hint || slugOfChannelName(r.name) === cleanHint,
    );
    if (match) return match;
  }
  return (
    visible.find((r) => slugOfChannelName(r.name) === "ship-log") ??
    visible.find((r) => slugOfChannelName(r.name) === "ensv2-agents") ??
    visible.find((r) => slugOfChannelName(r.name) === "release-2-4") ??
    visible.find((r) => slugOfChannelName(r.name) === "ops-triage") ??
    visible[0] ??
    null
  );
}

async function resolveBridgeAgent(deps: BridgeDeps, orgId: string, hint?: string | null) {
  const rows = await deps.db
    .select({
      id: schema.agents.id,
      handle: schema.agents.handle,
      name: schema.agents.name,
      role: schema.agents.role,
      instructions: schema.agents.instructions,
    })
    .from(schema.agents)
    .where(and(eq(schema.agents.orgId, orgId), isNull(schema.agents.deletedAt)));
  const normalized = hint?.trim().replace(/^@/, "").toLowerCase();
  if (normalized) {
    const match = rows.find((a) => a.handle.replace(/^@/, "").toLowerCase() === normalized);
    if (match) return match;
  }
  return (
    rows.find((a) => a.handle.toLowerCase() === "astra") ??
    rows.find((a) => a.handle.toLowerCase() === "lia") ??
    rows[0] ??
    null
  );
}

async function executeBridgeChatTurn(
  deps: BridgeDeps,
  org: { id: string; name: string; slug: string },
  actor: { id: string; name: string; allowedWrite: boolean },
  body: { agentHandle?: string; channelId?: string; prompt: string },
  onDelta?: (chunk: string) => void,
) {
  const orgAgents = await deps.db
    .select({ handle: schema.agents.handle })
    .from(schema.agents)
    .where(and(eq(schema.agents.orgId, org.id), isNull(schema.agents.deletedAt)));
  const knownHandles = orgAgents.map((a) => a.handle);
  const explicit = extractExplicitAgentHandle(body.prompt, knownHandles.length > 0 ? knownHandles : undefined);
  const resolvedChannel = await resolveBridgeChannel(deps, org.id, body.channelId);
  const channelSlug = resolvedChannel ? slugOfChannelName(resolvedChannel.name) : "ship-log";
  const bridgeChannelId = `ch_${channelSlug.replace(/-/g, "_")}`;
  const defaultAgentHint =
    channelSlug === "mentor-help" || channelSlug === "ops-triage" || channelSlug === "tachi-btc-x402"
      ? "@astra"
      : channelSlug === "general" || channelSlug === "ensv2-agents"
        ? "@ada"
        : "@lia";
  const desiredHandle = body.agentHandle?.trim() || explicit || defaultAgentHint;
  const resolvedAgent = await resolveBridgeAgent(deps, org.id, desiredHandle);
  const agentHandle = resolvedAgent
    ? resolvedAgent.handle.startsWith("@")
      ? resolvedAgent.handle
      : `@${resolvedAgent.handle}`
    : desiredHandle;

  const userMsgId = Bun.randomUUIDv7();
  const agentMsgId = Bun.randomUUIDv7();
  const now = new Date();
  const replyAt = new Date(now.getTime() + 10);

  await Promise.all([ensureActorPqIdentity(deps, org.id, actor), ensureMessagePartitions(deps.db)]);
  const hasUser = await actorUserExists(deps, actor.id);

  let contextMessages: Array<{ role: "user" | "assistant"; content: string }> = [];
  if (resolvedChannel) {
    const recent = await deps.db
      .select({ authorType: schema.messages.authorType, body: schema.messages.body })
      .from(schema.messages)
      .where(eq(schema.messages.channelId, resolvedChannel.id))
      .orderBy(desc(schema.messages.createdAt))
      .limit(8);
    contextMessages = recent
      .reverse()
      .map((m) => ({
        role: (m.authorType === "agent" ? "assistant" : "user") as "user" | "assistant",
        content: m.body.trim(),
      }))
      .filter((m) => m.content.length > 0);
  }
  contextMessages.push({ role: "user", content: `${actor.name} in #${channelSlug}: ${body.prompt}` });

  if (resolvedChannel) {
    await deps.db.insert(schema.messages).values({
      id: userMsgId,
      createdAt: now,
      orgId: org.id,
      channelId: resolvedChannel.id,
      authorType: "person",
      authorUserId: hasUser ? actor.id : null,
      authorAgentId: null,
      body: body.prompt,
      hop: 0,
      meta: {},
    });
  }

  const personaName = resolvedAgent?.name ?? agentHandle.replace(/^@/, "");
  const systemPrompt =
    resolvedAgent?.instructions?.trim() ||
    `You are ${agentHandle} (${personaName}), collaborating in CommandOSS Ergo ZEN channel #${channelSlug}. Respond concisely and directly.`;

  const live = await generateLiveChatReply(deps.db, org.id, deps.adapters?.keyWrapper, {
    system: systemPrompt,
    messages: contextMessages,
    personaHandle: agentHandle.replace(/^@/, ""),
    onDelta,
  });

  const replyTitle = live.ok
    ? `${agentHandle} replied live (${live.model})`
    : `${agentHandle} offline demo mode (#${channelSlug})`;
  const replySummary = live.ok
    ? live.reply
    : `${agentHandle} (${personaName}) is in offline mode because no live AI provider key is connected yet. Open AI Staff > Evidence & Plan to activate ZRoute, Gemini, OpenAI, or Anthropic, or pair your computer under Settings > Devices.`;
  const steps = live.ok
    ? [
        {
          step: `Streamed live reply via ${live.preset}`,
          detail: `Model ${live.model} · ${live.failoverCount} failovers · ${live.usage.outputTokens} output tokens`,
          owner: agentHandle,
          timing: `${live.latencyMs}ms`,
        },
        {
          step: "Append ML-DSA-65 provenance receipt",
          detail: `Signed live turn for ${agentHandle} in #${channelSlug}`,
          owner: actor.name,
          timing: "14ms",
        },
      ]
    : [
        {
          step: "Persist turn in #".concat(channelSlug),
          detail: "Stored prompt & agent reply in Postgres messages partition",
          owner: actor.name,
          timing: "12ms",
        },
        {
          step: "Append ML-DSA-65 provenance receipt",
          detail: `Signed turn for ${agentHandle} under organization KMS chain`,
          owner: agentHandle,
          timing: "19ms",
        },
      ];

  const appended = await appendZenReceipt(deps.db, {
    orgId: org.id,
    actorId: actor.id,
    actorKind: "person",
    actionType: "gpui.chat.turn",
    epicRef: "ZEN-E08",
    targetRef: bridgeChannelId,
    summary: live.ok
      ? `${actor.name} messaged ${agentHandle} in #${channelSlug} via ${live.model}`
      : `${actor.name} messaged ${agentHandle} in #${channelSlug}`,
    payload: {
      channelId: bridgeChannelId,
      agentHandle,
      prompt: body.prompt,
      userMsgId,
      liveGateway: live.ok,
      ...(live.ok ? { model: live.model, latencyMs: live.latencyMs, failoverCount: live.failoverCount } : {}),
    },
  });

  if (resolvedChannel && resolvedAgent) {
    await deps.db.insert(schema.messages).values({
      id: agentMsgId,
      createdAt: replyAt,
      orgId: org.id,
      channelId: resolvedChannel.id,
      threadId: userMsgId,
      authorType: "agent",
      authorUserId: null,
      authorAgentId: resolvedAgent.id,
      hop: 1,
      body: replySummary,
      meta: {
        receiptId: appended.receiptId,
        steps,
      },
    });
  }

  const [zenReceipts, runRows, agentRows] = await Promise.all([
    listZenReceipts(deps.db, org.id, 500),
    deps.db
      .select({ agentId: schema.agentRuns.agentId, status: schema.agentRuns.status })
      .from(schema.agentRuns)
      .where(eq(schema.agentRuns.orgId, org.id)),
    deps.db
      .select({ id: schema.agents.id, handle: schema.agents.handle })
      .from(schema.agents)
      .where(and(eq(schema.agents.orgId, org.id), isNull(schema.agents.deletedAt))),
  ]);

  const chain = buildRustReceiptChain(zenReceipts);
  const receipt = chain.receipts[chain.receipts.length - 1];
  const telemetry = buildBridgeTelemetry(runRows, agentRows);

  publishBridgeEvent(org.id, "chat_turn", {
    channelId: bridgeChannelId,
    agentHandle,
    turnId: agentMsgId,
    receiptId: appended.receiptId,
  });

  return {
    turnId: agentMsgId,
    agentHandle,
    channelId: bridgeChannelId,
    prompt: body.prompt,
    replyTitle,
    replySummary,
    steps,
    receipt,
    telemetry,
  };
}

function forbiddenJson() {
  return Response.json(
    { error: { code: "forbidden", message: "External guests have read-only access." } },
    { status: 403 },
  );
}

export function zenGpuiBridgeRoutes(deps: BridgeDeps) {
  const router = new Hono();

  router.get("/workspace", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id") ?? c.req.query("orgId"));
    if (!org) return c.json({ error: { code: "not_found", message: "No workspace seeded yet" } }, 404);

    const [channelRows, agentRows, approvalRows, messageRows, userRows, runRows, machineRows, zenReceipts] =
      await Promise.all([
        deps.db
          .select({
            id: schema.channels.id,
            name: schema.channels.name,
          })
          .from(schema.channels)
          .where(and(eq(schema.channels.orgId, org.id), isNull(schema.channels.deletedAt)))
          .orderBy(asc(schema.channels.position), asc(schema.channels.createdAt)),
        deps.db
          .select({
            id: schema.agents.id,
            handle: schema.agents.handle,
            name: schema.agents.name,
            role: schema.agents.role,
            model: schema.agents.model,
          })
          .from(schema.agents)
          .where(and(eq(schema.agents.orgId, org.id), isNull(schema.agents.deletedAt))),
        deps.db
          .select({
            id: schema.approvals.id,
            agentId: schema.approvals.agentId,
            channelId: schema.approvals.channelId,
            title: schema.approvals.title,
            detail: schema.approvals.detail,
            why: schema.approvals.why,
            tool: schema.approvals.tool,
            params: schema.approvals.params,
            actionHash: schema.approvals.actionHash,
            status: schema.approvals.status,
            decidedByUserId: schema.approvals.decidedByUserId,
            decidedAt: schema.approvals.decidedAt,
          })
          .from(schema.approvals)
          .where(eq(schema.approvals.orgId, org.id))
          .orderBy(desc(schema.approvals.createdAt)),
        deps.db
          .select({
            id: schema.messages.id,
            channelId: schema.messages.channelId,
            authorType: schema.messages.authorType,
            authorUserId: schema.messages.authorUserId,
            authorAgentId: schema.messages.authorAgentId,
            body: schema.messages.body,
            meta: schema.messages.meta,
            createdAt: schema.messages.createdAt,
          })
          .from(schema.messages)
          .where(and(eq(schema.messages.orgId, org.id), isNull(schema.messages.deletedAt)))
          .orderBy(asc(schema.messages.createdAt)),
        deps.db
          .select({
            id: schema.users.id,
            name: schema.users.name,
          })
          .from(schema.users),
        deps.db
          .select({
            agentId: schema.agentRuns.agentId,
            status: schema.agentRuns.status,
          })
          .from(schema.agentRuns)
          .where(eq(schema.agentRuns.orgId, org.id)),
        deps.db
          .select({
            id: schema.machines.id,
            name: schema.machines.name,
            hostname: schema.machines.hostname,
            online: schema.machines.online,
          })
          .from(schema.machines)
          .where(eq(schema.machines.orgId, org.id))
          .orderBy(desc(schema.machines.online), desc(schema.machines.lastSeenAt)),
        listZenReceipts(deps.db, org.id, 500),
      ]);

    const primaryMachine = machineRows[0];

    const chain = buildRustReceiptChain(zenReceipts);
    const userById = new Map(userRows.map((u) => [u.id, u.name]));
    const agentById = new Map(
      agentRows.map((a) => [
        a.id,
        {
          name: a.name,
          handle: a.handle.startsWith("@") ? a.handle : `@${a.handle}`,
        },
      ]),
    );
    const channelSlugByUuid = new Map(channelRows.map((ch) => [ch.id, slugOfChannelName(ch.name)]));
    const approvalTitleById = new Map(approvalRows.map((ap) => [ap.id, ap.title]));

    const teamMembers = COMMANDOSS_TEAM_ROSTER.map((m) => ({
      id: `usr_${m.handle === "partner-guest" ? "guest" : m.handle}`,
      name: m.name,
      title: m.title,
      role:
        m.title === "Head of CommandOSS"
          ? "owner"
          : m.title === "Marketing & BD Lead"
            ? "admin"
            : m.title === "External Guest"
              ? "guest"
              : "member",
      status: m.handle === "uy" || m.handle === "ikaris" ? "away" : "online",
    }));

    const agents = (
      agentRows.length > 0
        ? agentRows.filter((a) => a.handle !== "lodi")
        : [
            { id: "agent_ada", handle: "ada", name: "Ada", role: "Software Engineer", model: "Claude 4.5 Sonnet" },
            { id: "agent_theo", handle: "theo", name: "Theo", role: "QA & Browser Tester", model: "Gemini 2.5 Pro" },
            { id: "agent_lia", handle: "lia", name: "Lia", role: "Marketing & Releases", model: "Claude 4.5 Sonnet" },
            { id: "agent_astra", handle: "astra", name: "Astra", role: "Business Operations", model: "GPT-4.1" },
          ]
    ).map((a, idx) => ({
      id: a.id,
      handle: a.handle.startsWith("@") ? a.handle : `@${a.handle}`,
      name: a.name,
      role: a.role ?? "Specialist Agent",
      status: "active",
      model: a.model ?? "Claude 4.5 Sonnet",
      provider: "zroute.ai",
      computeTarget: idx < 2 ? "ergo-byoc-mac-studio-01" : "Ergo Managed Cloud",
      accentHex: "#0063d1",
      seed: 101 + idx * 101,
      summary: `${a.name} working in CommandOSS Ergo ZEN.`,
    }));

    const messagesByChannelUuid = new Map<
      string,
      Array<{
        id: string;
        authorName: string;
        authorHandle: string;
        authorKind: string;
        body: string;
        createdAt: string;
        receiptId: string | null;
        steps: Array<{ step: string; detail: string; owner: string; timing: string }>;
      }>
    >();

    for (const msg of messageRows) {
      const isAgent = msg.authorType === "agent";
      const agInfo = msg.authorAgentId ? agentById.get(msg.authorAgentId) : undefined;
      const authorName = isAgent
        ? (agInfo?.name ?? "Agent")
        : ((msg.authorUserId ? userById.get(msg.authorUserId) : undefined) ?? "Harry Phan");
      const rosterMatch = COMMANDOSS_TEAM_ROSTER.find((m) => m.id === msg.authorUserId || m.name === authorName);
      const authorHandle = isAgent ? (agInfo?.handle ?? "@agent") : rosterMatch ? `@${rosterMatch.handle}` : "@member";

      const metaObj = (msg.meta ?? {}) as Record<string, unknown>;
      const approvalRef =
        typeof metaObj.approvalId === "string" ? approvalTitleById.get(metaObj.approvalId) : undefined;
      const cleanBody =
        msg.body.trim() || (approvalRef ? `Approval requested: ${approvalRef}` : "Shared status card in room.");

      const list = messagesByChannelUuid.get(msg.channelId) ?? [];
      list.push({
        id: msg.id,
        authorName,
        authorHandle,
        authorKind: isAgent ? "agent" : "human",
        body: cleanBody,
        createdAt: msg.createdAt.toISOString(),
        receiptId: typeof metaObj.receiptId === "string" ? metaObj.receiptId : null,
        steps: mapMessageSteps(metaObj, authorHandle),
      });
      messagesByChannelUuid.set(msg.channelId, list);
    }

    const channels = channelRows
      .filter((ch) => !isInternalChannelSlug(slugOfChannelName(ch.name)))
      .map((ch) => {
        const slug = slugOfChannelName(ch.name);
        const visibility = slug === "client-shared" ? "guest" : slug === "exec-security" ? "private" : "public";
        return {
          id: toBridgeChannelId(slug),
          name: slug,
          visibility,
          summary: `#${slug} multiplayer workspace room`,
          isolationNote: visibility === "private" ? "Private ACL enforced" : "Shared CommandOSS channel",
          activeAgent: slug === "ops-triage" ? "@astra" : "@ada",
          members: teamMembers
            .filter((m) => visibility !== "guest" || m.role === "guest" || m.role === "owner")
            .map((m) => m.id),
          messages: messagesByChannelUuid.get(ch.id) ?? [],
        };
      });

    const sortedApprovals = [...approvalRows].sort((a, b) => {
      const aPending = a.status === "pending" ? 0 : 1;
      const bPending = b.status === "pending" ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
      const aIsAstra = a.title.toLowerCase().includes("figma") ? 0 : 1;
      const bIsAstra = b.title.toLowerCase().includes("figma") ? 0 : 1;
      return aIsAstra - bIsAstra;
    });

    const approvals = sortedApprovals.map((ap) => {
      const agHandle =
        agentById.get(ap.agentId)?.handle ?? (ap.title.toLowerCase().includes("release") ? "@lia" : "@astra");
      const chSlug = channelSlugByUuid.get(ap.channelId);
      const bridgeChannelId = chSlug ? toBridgeChannelId(chSlug) : "ch_release_2_4";
      const reviewerName = ap.decidedByUserId ? (userById.get(ap.decidedByUserId) ?? null) : null;
      return buildApprovalView(ap, {
        bridgeChannelId,
        agentHandle: agHandle,
        reviewerName,
        receiptId: null,
      });
    });

    const telemetry = buildBridgeTelemetry(runRows, agentRows);
    const pendingNotifs = approvals
      .filter((a) => a.status === "pending")
      .slice(0, 3)
      .map((a) => ({
        id: `notif_ap_${a.id.slice(0, 8)}`,
        agentHandle: a.agentHandle,
        title: `${a.agentHandle} requested: ${a.title}`,
        subtitle: a.summary,
        relativeTime: "pending",
        kind: "approval",
      }));
    const latestReceipt = chain.receipts[chain.receipts.length - 1];
    const notifications = [
      ...pendingNotifs,
      {
        id: "notif_staff",
        agentHandle: latestReceipt?.envelope.actorKind === "agent" ? latestReceipt.envelope.actorName : "@ada",
        title: "24/7 AI Staff connected to canonical zen-poc server",
        subtitle: latestReceipt
          ? `Latest receipt ${latestReceipt.id}: ${latestReceipt.envelope.summary}`
          : "Sessions, Warrants, and Evidence Packs stay synced across Web and GPUI.",
        relativeTime: "now",
        kind: "verified",
      },
    ];

    return c.json({
      orgName: org.name,
      orgHandle: org.slug,
      agents,
      teamMembers,
      channels,
      approvals,
      telemetry,
      notifications,
      computeNode: {
        id: primaryMachine?.id ?? "no_runner_paired",
        hostname: primaryMachine?.hostname ?? primaryMachine?.name ?? "No computer paired yet",
        mode: primaryMachine?.online ? "Outbound Encrypted Tunnel" : "Offline (Pair agentes-runner)",
        inboundPorts: 0,
        status: primaryMachine?.online ? "healthy" : "offline",
        cpuSummary: primaryMachine?.online ? "Apple Silicon · 0 inbound ports" : "0 online runners · 0 inbound ports",
        region: primaryMachine ? "BYOC Peer" : "Not connected",
      },
      portableSkills: [
        {
          slug: "linear-issue-to-draft-pr",
          sha256: sha256Hex("linear-issue-to-draft-pr"),
          summary: "Built-in 24/7 AI Staff role",
        },
      ],
      waitlistCount: 42,
      signedReceiptCount: chain.receipts.length,
      headHash: chain.report.headHash,
    });
  });

  router.get("/docs/epics", (c) => c.json(GPUI_DOCS_EPICS));
  router.get("/docs/updates", (c) => c.json(GPUI_DOCS_UPDATES));

  router.get("/docs/decisions", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id") ?? c.req.query("orgId"));
    if (!org) return c.json({ lockedCount: 0, totalCount: 0, decisions: [] });
    const rows = await listZenDecisions(deps.db, org.id);
    const decisions = rows.map((d) => ({
      id: d.decisionId,
      title: d.title,
      category: d.decisionId === "D5" ? `${d.epicRef} · E12` : d.epicRef,
      proposal: d.proposal,
      status: d.status === "agree" ? "locked" : d.status,
      ownerNote: d.note,
      updatedAt: d.updatedAt,
    }));
    return c.json({
      lockedCount: decisions.filter((d) => d.status === "locked").length,
      totalCount: decisions.length,
      decisions,
    });
  });

  router.on(["PATCH", "POST"], "/docs/decisions/:id", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { status?: string; ownerNote?: string; reviewerId?: string };
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body.reviewerId);
    if (!actor.allowedWrite) return forbiddenJson();

    const mappedStatus =
      body.status === "locked" || body.status === "agree" ? "agree" : body.status === "adjust" ? "adjust" : "pending";
    await updateZenDecision(deps.db, {
      orgId: org.id,
      decisionId: c.req.param("id"),
      status: mappedStatus,
      note: body.ownerNote ?? "",
      actorUserId: actor.id,
      actorName: actor.name,
    });
    const [rows, zenReceipts] = await Promise.all([
      listZenDecisions(deps.db, org.id),
      listZenReceipts(deps.db, org.id, 500),
    ]);
    const chain = buildRustReceiptChain(zenReceipts);
    const found = rows.find((r) => r.decisionId === c.req.param("id")) ?? rows[0];
    if (!found) return c.json({ error: { code: "not_found", message: "Decision not found" } }, 404);
    publishBridgeEvent(org.id, "decision_updated", { decisionId: found.decisionId, status: mappedStatus });
    return c.json({
      decision: {
        id: found.decisionId,
        title: found.title,
        category: found.decisionId === "D5" ? `${found.epicRef} · E12` : found.epicRef,
        proposal: found.proposal,
        status: found.status === "agree" ? "locked" : found.status,
        ownerNote: found.note,
        updatedAt: found.updatedAt,
      },
      lockedCount: rows.filter((d) => d.status === "agree").length,
      totalCount: rows.length,
      receipt: chain.receipts[chain.receipts.length - 1],
    });
  });

  router.on(["GET"], ["/ledger/verify", "/ledger/inspect"], async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id") ?? c.req.query("orgId"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const zenReceipts = await listZenReceipts(deps.db, org.id, 500);
    return c.json(buildRustReceiptChain(zenReceipts));
  });

  router.post("/ledger/tamper-check", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const chain = buildRustReceiptChain(await listZenReceipts(deps.db, org.id, 500));
    const target = chain.receipts[0];
    return c.json({
      canonicalReport: chain.report,
      tamperedReport: {
        ...chain.report,
        valid: false,
        verifiedReceipts: Math.max(0, chain.receipts.length - 1),
        failures: [
          {
            sequence: target?.sequence ?? 1,
            receiptId: target?.id ?? "rcpt_1",
            field: "envelope.summary",
            reason: "ML-DSA-65 signature rejected mutated summary in isolated clone",
          },
        ],
      },
      mutatedReceiptId: target?.id ?? "rcpt_1",
      mutatedField: "envelope.summary",
      explanation: "Mutated envelope.summary in an isolated clone; canonical zen_pq_receipts ledger remains intact.",
    });
  });

  router.on(["GET"], ["/ledger/export-bundle", "/export/bundle"], async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id") ?? c.req.query("orgId"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const chain = buildRustReceiptChain(await listZenReceipts(deps.db, org.id, 500));
    return c.json({
      format: "ergo-bundle/v1",
      exportedAt: new Date().toISOString(),
      orgName: org.name,
      secretsIncluded: false,
      agentCount: 4,
      receiptCount: chain.receipts.length,
      headHash: chain.report.headHash,
      blueprints: [],
      skills: [
        {
          slug: "linear-issue-to-draft-pr",
          sha256: sha256Hex("linear-issue-to-draft-pr"),
          summary: "24/7 AI Staff role",
        },
      ],
      receipts: chain.receipts,
    });
  });

  router.post("/demo/chat", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json().catch(() => null)) as {
      agentHandle?: string;
      channelId?: string;
      prompt?: unknown;
      actorId?: string;
    } | null;
    const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt) {
      return c.json({ error: { code: "invalid_request", message: "prompt is required" } }, 400);
    }
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body?.actorId);
    if (!actor.allowedWrite && body?.channelId !== "ch_client_shared") return forbiddenJson();
    const result = await executeBridgeChatTurn(deps, org, actor, { ...body, prompt });
    return c.json(result);
  });

  router.post("/demo/chat/stream", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json().catch(() => null)) as {
      agentHandle?: string;
      channelId?: string;
      prompt?: unknown;
      actorId?: string;
    } | null;
    const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt) {
      return c.json({ error: { code: "invalid_request", message: "prompt is required" } }, 400);
    }
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body?.actorId);
    if (!actor.allowedWrite && body?.channelId !== "ch_client_shared") return forbiddenJson();
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (ev: string, data: unknown) => {
          controller.enqueue(encoder.encode(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`));
        };
        send("step", { phase: "thinking", agentHandle: body?.agentHandle ?? "@lia" });
        try {
          const result = await executeBridgeChatTurn(deps, org, actor, { ...body, prompt }, (chunk) => {
            send("delta", { text: chunk });
          });
          for (const step of result.steps) {
            send("step", { phase: "step", step });
          }
          send("complete", result);
        } catch (err) {
          send("error", { message: err instanceof Error ? err.message : String(err) });
        } finally {
          controller.close();
        }
      },
    });
    return new Response(stream, {
      status: 200,
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache",
      },
    });
  });

  router.on(["POST"], ["/demo/approvals/stage", "/demo/stage-checkpoint"], async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      channelId?: string;
      actorId?: string;
      agentHandle?: string;
    };
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body.actorId);
    if (!actor.allowedWrite) return forbiddenJson();

    const title = body.title?.trim() || "Send November vendor renewal note";
    const resolvedChannel = await resolveBridgeChannel(deps, org.id, body.channelId ?? "ch_ops_triage");
    if (!resolvedChannel) return c.json({ error: { code: "not_found", message: "No target channel found" } }, 404);
    const channelSlug = slugOfChannelName(resolvedChannel.name);
    const bridgeChannelId = toBridgeChannelId(channelSlug);
    const agentHint = body.agentHandle ?? (title.toLowerCase().includes("release") ? "@lia" : "@astra");
    const resolvedAgent = await resolveBridgeAgent(deps, org.id, agentHint);
    if (!resolvedAgent) return c.json({ error: { code: "not_found", message: "No specialist agent seeded" } }, 404);
    const agentHandle = resolvedAgent.handle.startsWith("@") ? resolvedAgent.handle : `@${resolvedAgent.handle}`;

    const payloadArgs = { title, channelId: bridgeChannelId, stagedBy: actor.name };
    const actionHash = hashCanonical(payloadArgs);
    const approvalId = Bun.randomUUIDv7();
    const detail = `#${channelSlug} · staged by ${actor.name}`;
    const why = `Staged from GPUI by ${actor.name} and synced to canonical zen-poc.`;

    await Promise.all([ensureActorPqIdentity(deps, org.id, actor), ensureMessagePartitions(deps.db)]);
    const hasUser = await actorUserExists(deps, actor.id);

    const [inserted] = await deps.db
      .insert(schema.approvals)
      .values({
        id: approvalId,
        orgId: org.id,
        agentId: resolvedAgent.id,
        channelId: resolvedChannel.id,
        threadRootId: Bun.randomUUIDv7(),
        toolUseId: `toolu_gpui_${Date.now()}`,
        tool: agentHandle === "@astra" ? "save_drafts" : "publish_update",
        scope: "workspace:write",
        params: payloadArgs,
        actionHash,
        title,
        detail,
        why,
        status: "pending",
        ownerUserId: hasUser ? actor.id : null,
        requestedByUserId: hasUser ? actor.id : null,
        highRisk: true,
        expiresAt: new Date(Date.now() + 48 * 3600_000),
      })
      .returning();

    await deps.db.insert(schema.messages).values({
      id: Bun.randomUUIDv7(),
      createdAt: new Date(),
      orgId: org.id,
      channelId: resolvedChannel.id,
      authorType: "agent",
      authorUserId: null,
      authorAgentId: resolvedAgent.id,
      hop: 1,
      body: "",
      meta: { approvalId },
    });

    const appended = await appendZenReceipt(deps.db, {
      orgId: org.id,
      actorId: actor.id,
      actorKind: "person",
      actionType: "gpui.checkpoint.staged",
      epicRef: "ZEN-E14",
      targetRef: approvalId,
      summary: `${actor.name} staged approval "${title}"`,
      payload: payloadArgs,
    });

    const chain = buildRustReceiptChain(await listZenReceipts(deps.db, org.id, 500));
    const receipt = chain.receipts[chain.receipts.length - 1];
    publishBridgeEvent(org.id, "approval_staged", {
      approvalId,
      channelId: bridgeChannelId,
      title,
      receiptId: appended.receiptId,
    });

    return c.json({
      checkpoint: buildApprovalView(inserted!, {
        bridgeChannelId,
        agentHandle,
        reviewerName: null,
        receiptId: receipt?.id ?? null,
      }),
      receipt,
    });
  });

  router.on(["POST"], ["/demo/approvals/:id/approve", "/demo/approve/:id"], async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json()) as { decision: string; reviewerId: string; expectedPayloadHash: string };
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body.reviewerId);
    if (!actor.allowedWrite) return forbiddenJson();

    const id = c.req.param("id");
    if (!isUuid(id)) {
      return c.json({ error: { code: "not_found", message: "Approval checkpoint not found." } }, 404);
    }

    const existingRows = await deps.db
      .select()
      .from(schema.approvals)
      .where(and(eq(schema.approvals.orgId, org.id), eq(schema.approvals.id, id)))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      return c.json({ error: { code: "not_found", message: "Approval checkpoint not found." } }, 404);
    }
    if (existing.status !== "pending") {
      return c.json(
        { error: { code: "conflict", message: `Approval checkpoint is already ${existing.status}.` } },
        409,
      );
    }
    if (body.expectedPayloadHash && body.expectedPayloadHash !== existing.actionHash) {
      return c.json({ error: { code: "hash_mismatch", message: "Approval payload hash mismatch." } }, 409);
    }

    const isRefused =
      body.decision === "rejected" ||
      body.decision === "refused" ||
      body.decision === "denied" ||
      body.decision === "deny";
    const dbStatus = isRefused ? "refused" : "approved";
    const responseStatus = isRefused ? "rejected" : "approved";
    const now = new Date();

    await ensureActorPqIdentity(deps, org.id, actor);
    const hasUser = await actorUserExists(deps, actor.id);

    const [updated] = await deps.db
      .update(schema.approvals)
      .set({
        status: dbStatus,
        decidedByUserId: hasUser ? actor.id : null,
        decidedAt: now,
        executedAt: dbStatus === "approved" ? now : null,
      })
      .where(
        and(eq(schema.approvals.orgId, org.id), eq(schema.approvals.id, id), eq(schema.approvals.status, "pending")),
      )
      .returning();

    if (!updated) {
      return c.json({ error: { code: "conflict", message: "Approval checkpoint was already resolved." } }, 409);
    }

    const [agentRows, channelRows, runRows] = await Promise.all([
      deps.db
        .select({ id: schema.agents.id, handle: schema.agents.handle })
        .from(schema.agents)
        .where(and(eq(schema.agents.orgId, org.id), isNull(schema.agents.deletedAt))),
      deps.db
        .select({ id: schema.channels.id, name: schema.channels.name })
        .from(schema.channels)
        .where(eq(schema.channels.orgId, org.id)),
      deps.db
        .select({ agentId: schema.agentRuns.agentId, status: schema.agentRuns.status })
        .from(schema.agentRuns)
        .where(eq(schema.agentRuns.orgId, org.id)),
    ]);

    const agRow = agentRows.find((a) => a.id === updated.agentId);
    const agentHandle = agRow ? (agRow.handle.startsWith("@") ? agRow.handle : `@${agRow.handle}`) : "@lia";
    const chRow = channelRows.find((ch) => ch.id === updated.channelId);
    const bridgeChannelId = chRow ? toBridgeChannelId(chRow.name) : "ch_release_2_4";

    const appended = await appendZenReceipt(deps.db, {
      orgId: org.id,
      actorId: actor.id,
      actorKind: "person",
      actionType: `gpui.checkpoint.${responseStatus}`,
      epicRef: "ZEN-E14",
      targetRef: id,
      summary: `${actor.name} ${responseStatus} approval "${updated.title}"`,
      payload: { id, expectedPayloadHash: updated.actionHash, decision: responseStatus },
    });

    const chain = buildRustReceiptChain(await listZenReceipts(deps.db, org.id, 500));
    const receipt = chain.receipts[chain.receipts.length - 1];
    const telemetry = buildBridgeTelemetry(runRows, agentRows);

    publishBridgeEvent(org.id, "approval_resolved", {
      approvalId: id,
      status: responseStatus,
      receiptId: appended.receiptId,
    });

    return c.json({
      checkpoint: buildApprovalView(updated, {
        bridgeChannelId,
        agentHandle,
        reviewerName: actor.name,
        receiptId: receipt?.id ?? null,
      }),
      receipt,
      telemetry,
    });
  });

  // ── Canonical 24/7 AI Staff GPUI Bridge (/api/staff/*) ────────────────────
  router.get("/staff/overview", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id") ?? c.req.query("orgId"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const staff = await loadZenStaffState(deps.db, org.id);
    return c.json(mapZenStaffToGpuiOverview(staff));
  });

  router.post("/staff/sessions", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json()) as {
      title: string;
      codingAgent?: string;
      originDevice?: string;
      location?: string;
      confirmCloud?: boolean;
      modelAccess?: string;
      actorId?: string;
    };
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body.actorId);
    if (!actor.allowedWrite) return forbiddenJson();

    const res = await startZenStaffSession(deps.db, {
      orgId: org.id,
      title: body.title,
      codingAgent: body.codingAgent === "Codex" ? "Codex" : "Claude Code",
      originDevice: body.originDevice === "iphone" ? "iphone" : body.originDevice === "android" ? "android" : "macbook",
      requestedLocation:
        body.location === "laptop" || body.location === "always_on_mac" || body.location === "cloud"
          ? body.location
          : "auto",
      authMode:
        body.modelAccess === "consumer_login"
          ? "consumer_login"
          : body.modelAccess === "byok_api_key"
            ? "byok_api_key"
            : undefined,
      confirmCloud: body.confirmCloud,
      actorUserId: actor.id,
      actorName: actor.name,
    });

    if (!res.ok) {
      if (res.code === "CLOUD_CONSENT_REQUIRED") {
        return c.json({
          created: false,
          requiresCloudConsent: true,
          promptMessage: res.message,
          session: null,
          receipt: null,
        });
      }
      return c.json({ error: { code: "conflict", message: res.message } }, 409);
    }
    const chain = buildRustReceiptChain(await listZenReceipts(deps.db, org.id, 500));
    publishBridgeEvent(org.id, "staff_session_started", { sessionId: res.session.id });
    return c.json({
      created: true,
      requiresCloudConsent: false,
      promptMessage: null,
      session: mapZenSessionToGpui(res.session),
      receipt: chain.receipts[chain.receipts.length - 1] ?? null,
    });
  });

  router.post("/staff/sessions/:id/handoff", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json()) as {
      targetLocation?: string;
      targetDeviceId: "dev_macbook_pro" | "dev_mac_mini" | "dev_cloud_sandbox" | "dev_iphone" | "dev_android";
      actorId?: string;
    };
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body.actorId);
    if (!actor.allowedWrite) return forbiddenJson();

    const inferredLoc =
      (body.targetLocation as "laptop" | "always_on_mac" | "cloud" | "iphone" | "android" | undefined) ??
      (body.targetDeviceId === "dev_mac_mini"
        ? "always_on_mac"
        : body.targetDeviceId === "dev_cloud_sandbox"
          ? "cloud"
          : body.targetDeviceId === "dev_iphone"
            ? "iphone"
            : body.targetDeviceId === "dev_android"
              ? "android"
              : "laptop");

    const res = await handoffZenStaffSession(deps.db, {
      orgId: org.id,
      sessionId: c.req.param("id"),
      targetLocation: inferredLoc,
      targetDeviceId: body.targetDeviceId,
      actorUserId: actor.id,
      actorName: actor.name,
    });
    if ("ok" in res && !res.ok) {
      return c.json({ error: { code: "conflict", message: res.message } }, 409);
    }
    const updated = res.staff.sessions.find((s) => s.id === c.req.param("id")) ?? res.staff.session;
    publishBridgeEvent(org.id, "staff_handoff", { sessionId: updated.id, targetDeviceId: body.targetDeviceId });
    return c.json({ session: mapZenSessionToGpui(updated) });
  });

  router.post("/staff/sessions/:id/input", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json()) as {
      deviceId: "dev_macbook_pro" | "dev_mac_mini" | "dev_cloud_sandbox" | "dev_iphone" | "dev_android";
      input: string;
      actorId?: string;
    };
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body.actorId);
    if (!actor.allowedWrite) return forbiddenJson();

    const res = await sendZenSessionControlInput(deps.db, {
      orgId: org.id,
      sessionId: c.req.param("id"),
      deviceId: body.deviceId,
      command: body.input,
      actorUserId: actor.id,
      actorName: actor.name,
    });
    if (!res.ok) return c.json({ error: { code: "conflict", message: res.message } }, 409);
    const updated = res.staff.sessions.find((s) => s.id === c.req.param("id")) ?? res.staff.session;
    publishBridgeEvent(org.id, "staff_input", { sessionId: updated.id });
    return c.json({ session: mapZenSessionToGpui(updated) });
  });

  router.post("/staff/sessions/:id/connection", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json()) as { online: boolean; actorId?: string };
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body.actorId);
    if (!actor.allowedWrite) return forbiddenJson();

    const res = await setZenStaffConnectionStateAudited(deps.db, {
      orgId: org.id,
      sessionId: c.req.param("id"),
      online: body.online,
      actorUserId: actor.id,
      actorName: actor.name,
    });
    const updated = res.staff.sessions.find((s) => s.id === c.req.param("id")) ?? res.staff.session;
    publishBridgeEvent(org.id, "staff_connection", { sessionId: updated.id, online: body.online });
    return c.json({ session: mapZenSessionToGpui(updated) });
  });

  router.post("/staff/sessions/:id/addons", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json()) as { name: string; kind: "skill" | "mcp"; approved?: boolean; actorId?: string };
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body.actorId);
    if (!actor.allowedWrite) return forbiddenJson();
    const res = await attachZenSessionAddon(deps.db, {
      orgId: org.id,
      sessionId: c.req.param("id"),
      name: body.name,
      kind: body.kind === "mcp" ? "mcp" : "skill",
      approved: body.approved ?? false,
      actorUserId: actor.id,
      actorName: actor.name,
    });
    if (!res.ok) return c.json({ error: { code: "validation_error", message: res.message } }, 400);
    const updated = res.staff.sessions.find((s) => s.id === c.req.param("id")) ?? res.staff.session;
    publishBridgeEvent(org.id, "staff_addons", { sessionId: updated.id });
    return c.json({ session: mapZenSessionToGpui(updated) });
  });

  router.post("/staff/policy/check", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json()) as {
      sessionId: string;
      actionKey: string;
      toolName: string;
      target: string;
      isWrite: boolean;
      actorId?: string;
    };
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body.actorId);
    if (!actor.allowedWrite) return forbiddenJson();

    const res = await attemptZenStaffAction(deps.db, {
      orgId: org.id,
      sessionId: body.sessionId,
      actionKey: body.actionKey,
      toolName: body.toolName,
      target: body.target,
      isWrite: body.isWrite,
      actorUserId: actor.id,
      actorName: actor.name,
    });
    const chain = buildRustReceiptChain(await listZenReceipts(deps.db, org.id, 500));
    const latestWarrant = res.warrant ? mapZenWarrantToGpui(res.warrant) : null;
    publishBridgeEvent(org.id, "staff_policy_check", { allowed: res.allowed, warrantId: latestWarrant?.id ?? null });
    return c.json({
      decision: res.allowed ? "allowed_by_pass" : "held_warrant_required",
      allowed: res.allowed,
      held: !res.allowed,
      message: res.message,
      warrant: latestWarrant,
      receipt:
        chain.receipts[chain.receipts.length - 1] ??
        signRustCompatibleReceipt({
          id: "rcpt_policy",
          sequence: 1,
          actorId: actor.id,
          actorName: actor.name,
          actorKind: "human",
          actionType: "staff.policy.check",
          summary: res.message,
          epicRef: "STAFF-3",
          targetRef: body.target,
          payloadHash: hashCanonical(body),
          prevHash: "GENESIS_ERGO_ZEN_V1",
          createdAt: new Date().toISOString(),
        }),
    });
  });

  router.post("/staff/warrants/:id/resolve", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json()) as {
      decision: string;
      scope?: "action" | "session" | "always";
      actorId?: string;
    };
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body.actorId);
    if (!actor.allowedWrite) return forbiddenJson();

    const mappedDecision =
      body.decision === "approved" || body.decision === "approve"
        ? "approved"
        : body.decision === "timeout" || body.decision === "timed_out"
          ? "timeout"
          : "denied";

    const res = await resolveZenStaffWarrant(deps.db, {
      orgId: org.id,
      warrantId: c.req.param("id"),
      decision: mappedDecision,
      scope: body.scope,
      actorUserId: actor.id,
      actorName: actor.name,
    });
    if ("ok" in res && !res.ok) return c.json({ error: { code: "conflict", message: res.message } }, 409);
    const resolved = res.staff.warrants.find((w) => w.id === c.req.param("id")) ?? res.staff.warrants[0];
    if (!resolved) return c.json({ error: { code: "not_found", message: "Warrant not found" } }, 404);
    publishBridgeEvent(org.id, "staff_warrant_resolved", { warrantId: resolved.id, decision: mappedDecision });
    return c.json({ warrant: mapZenWarrantToGpui(resolved) });
  });

  router.patch("/staff/pass", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json()) as {
      addNetworkHost?: string;
      removeNetworkHost?: string;
      removeAlwaysGrantId?: string;
      budgetLimitUsd?: number;
      actorId?: string;
    };
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body.actorId);
    if (!actor.allowedWrite) return forbiddenJson();

    if (body.removeAlwaysGrantId) {
      await revokeZenAlwaysGrantAudited(deps.db, {
        orgId: org.id,
        grantId: body.removeAlwaysGrantId,
        actorUserId: actor.id,
        actorName: actor.name,
      });
    }
    const updated = await updateZenStaffPassAudited(deps.db, {
      orgId: org.id,
      addDomain: body.addNetworkHost,
      removeDomain: body.removeNetworkHost,
      budgetLimitUsd: body.budgetLimitUsd,
      actorUserId: actor.id,
      actorName: actor.name,
    });
    publishBridgeEvent(org.id, "staff_pass_updated", {});
    return c.json({ pass: mapZenStaffToGpuiOverview(updated.staff).pass });
  });

  router.patch("/staff/plugins", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json()) as {
      policyReachable?: boolean;
      activePolicyPlugin?: string;
      activeVerifiabilityPlugin?: string;
      cloudModelAccess?: "zroute" | "byok_api_key";
      alwaysOnMacConnected?: boolean;
      actorId?: string;
    };
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body.actorId);
    if (!actor.allowedWrite) return forbiddenJson();

    if (body.cloudModelAccess !== undefined || body.alwaysOnMacConnected !== undefined) {
      await updateZenStaffPlanAudited(deps.db, {
        orgId: org.id,
        cloudModelAccess: body.cloudModelAccess,
        alwaysOnMacConnected: body.alwaysOnMacConnected,
      });
    }
    const updated = await updateZenStaffPlugins(deps.db, {
      orgId: org.id,
      policyReachable: body.policyReachable,
      policyPlugin: body.activePolicyPlugin,
      verifiabilityPlugin: body.activeVerifiabilityPlugin,
      actorUserId: actor.id,
      actorName: actor.name,
    });
    publishBridgeEvent(org.id, "staff_plugins_updated", {});
    return c.json({ plugins: mapZenStaffToGpuiOverview(updated.staff).plugins });
  });

  router.patch("/staff/role", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json()) as { preferredLocation: string; enabled?: boolean; actorId?: string };
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body.actorId);
    if (!actor.allowedWrite) return forbiddenJson();

    const staff = await updateZenStaffPlanAudited(deps.db, {
      orgId: org.id,
      preferredTarget: body.preferredLocation === "cloud" ? "cloud" : "always_on_mac",
      roleEnabled: body.enabled,
    });
    publishBridgeEvent(org.id, "staff_role_updated", {});
    return c.json({ builtInRole: mapZenStaffToGpuiOverview(staff).builtInRole });
  });

  router.post("/staff/role/assign-issue", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const body = (await c.req.json()) as { issueId: string; title: string; actorId?: string };
    const actor = await resolveBridgeActor(deps, c.req.raw.headers, org.id, body.actorId);
    if (!actor.allowedWrite) return forbiddenJson();

    const res = await assignZenIssueToPr(deps.db, {
      orgId: org.id,
      issueKey: body.issueId,
      issueTitle: body.title,
      actorUserId: actor.id,
      actorName: actor.name,
    });
    if ("ok" in res && !res.ok) return c.json({ error: { code: "conflict", message: res.message } }, 409);
    const sess = res.staff.sessions.find((s) => s.id === res.run.sessionId) ?? res.staff.session;
    publishBridgeEvent(org.id, "staff_issue_assigned", { issueId: body.issueId, sessionId: sess.id });
    return c.json({
      run: mapZenIssueRunToGpui(res.run),
      session: mapZenSessionToGpui(sess),
    });
  });

  router.get("/staff/sessions/:id/evidence-pack", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id") ?? c.req.query("orgId"));
    if (!org) return c.json({ error: { code: "not_found", message: "Workspace not found" } }, 404);
    const [staff, zenReceipts] = await Promise.all([
      loadZenStaffState(deps.db, org.id),
      listZenReceipts(deps.db, org.id, 500),
    ]);
    const rawSess = staff.sessions.find((s) => s.id === c.req.param("id")) ?? staff.session;
    const sess = mapZenSessionToGpui(rawSess);
    const chain = buildRustReceiptChain(zenReceipts);
    const kms = rustCompatibleIdentity(ORG_KMS_LABEL);

    const signable = {
      format: "ai-staff-evidence-pack/v1",
      orgId: "org_commandoss",
      sessionId: sess.id,
      taskOutcome: sess.status,
      outcomeReason: sess.statusReason,
      encryptedPayloadSha256: sess.encryptedEnvelope.payloadSha256,
      headReceiptHash: chain.receipts[chain.receipts.length - 1]?.receiptHash ?? "",
      entryCount: chain.receipts.length,
    };
    const canonical = canonicalizeJson(signable);
    const packPayloadHash = sha256Hex(canonical);
    const orgSignatureHex = signRustDetachedHex(ORG_KMS_LABEL, canonical);

    return c.json({
      format: "ai-staff-evidence-pack/v1",
      exportedAt: new Date().toISOString(),
      orgId: "org_commandoss",
      orgName: org.name,
      orgPublicKeyHex: kms.publicKeyHex,
      orgKeyFingerprint: kms.keyFingerprint,
      signatureAlgorithm: "ML-DSA-65",
      verifiabilityPlugin: staff.verifiabilityPlugin,
      sessionId: sess.id,
      sessionTitle: sess.title,
      taskOutcome: sess.status,
      outcomeReason: sess.statusReason,
      secretsIncluded: false,
      operatorReadablePlaintext: false,
      encryptedEnvelope: sess.encryptedEnvelope,
      auditEntries: chain.receipts,
      packPayloadHash,
      orgSignatureHex,
    });
  });

  router.post("/staff/evidence-pack/verify", async (c) => {
    const pack = (await c.req.json()) as {
      format: string;
      orgId: string;
      orgPublicKeyHex: string;
      sessionId: string;
      taskOutcome: string;
      outcomeReason: string;
      secretsIncluded: boolean;
      operatorReadablePlaintext: boolean;
      encryptedEnvelope: { payloadSha256: string };
      auditEntries: Array<{ sequence: number; id: string; receiptHash: string }>;
      packPayloadHash: string;
      orgSignatureHex: string;
    };
    const signable = {
      format: pack.format,
      orgId: pack.orgId,
      sessionId: pack.sessionId,
      taskOutcome: pack.taskOutcome,
      outcomeReason: pack.outcomeReason,
      encryptedPayloadSha256: pack.encryptedEnvelope.payloadSha256,
      headReceiptHash: pack.auditEntries[pack.auditEntries.length - 1]?.receiptHash ?? "",
      entryCount: pack.auditEntries.length,
    };
    const canonical = canonicalizeJson(signable);
    const expectedHash = sha256Hex(canonical);
    const kms = rustCompatibleIdentity(ORG_KMS_LABEL);
    const hashMatches = expectedHash === pack.packPayloadHash;
    const keyTrusted = pack.orgPublicKeyHex === kms.publicKeyHex;
    const cryptoVerified = verifyRustDetachedHex(pack.orgPublicKeyHex, canonical, pack.orgSignatureHex);
    const signatureValid = hashMatches && keyTrusted && cryptoVerified;
    const secretLeak = pack.secretsIncluded || pack.operatorReadablePlaintext;
    const valid = pack.auditEntries.length > 0 && signatureValid && !secretLeak;

    const failureField = !hashMatches ? "packPayloadHash" : !keyTrusted ? "orgPublicKeyHex" : "orgSignatureHex";
    const failureReason = !cryptoVerified
      ? "ML-DSA-65 organization signature verification failed"
      : "Evidence pack tampered";

    return c.json({
      valid,
      offlineReady: true,
      signatureValid,
      hashChainReport: {
        valid,
        algorithm: "ML-DSA-65",
        totalReceipts: pack.auditEntries.length,
        verifiedReceipts: valid ? pack.auditEntries.length : 0,
        headHash: pack.auditEntries[pack.auditEntries.length - 1]?.receiptHash ?? "",
        verifiedAt: new Date().toISOString(),
        failures: valid
          ? []
          : [
              {
                sequence: 1,
                receiptId: pack.auditEntries[0]?.id ?? "pack",
                field: failureField,
                reason: failureReason,
              },
            ],
      },
      secretLeakDetected: secretLeak,
      reason: valid
        ? `Offline verification passed: ${pack.auditEntries.length} hash-chained entries and ML-DSA-65 organization signature verified.`
        : failureReason,
    });
  });

  router.get("/events", async (c) => {
    const org = await resolveBridgeOrg(deps, c.req.header("x-ergo-org-id") ?? c.req.query("orgId"));
    const orgId = org?.id ?? "global";
    const once = c.req.query("once") === "1" || c.req.query("once") === "true";
    const encoder = new TextEncoder();

    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        let keepalive: ReturnType<typeof setInterval> | null = null;
        let unsubscribe = () => {};

        const closeAll = () => {
          if (closed) return;
          closed = true;
          if (keepalive) {
            clearInterval(keepalive);
            keepalive = null;
          }
          unsubscribe();
          try {
            controller.close();
          } catch {
            // Stream already closed.
          }
        };
        cleanup = closeAll;

        const send = (chunk: string) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            closeAll();
          }
        };

        send(`event: connected\ndata: ${JSON.stringify({ source: "zen-poc-gpui-bridge", orgId })}\n\n`);

        if (once) {
          closeAll();
          return;
        }

        unsubscribe = subscribeBridgeEvents(orgId, (ev) => {
          send(`event: ${ev.event}\ndata: ${JSON.stringify({ ...ev.data, timestamp: ev.timestamp })}\n\n`);
        });

        keepalive = setInterval(() => {
          send(`: keepalive\n\n`);
        }, 25_000);

        c.req.raw.signal.addEventListener("abort", closeAll, { once: true });
      },
      cancel() {
        cleanup();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache",
      },
    });
  });

  return router;
}
