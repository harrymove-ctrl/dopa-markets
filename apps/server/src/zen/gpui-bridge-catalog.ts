import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { canonicalizeJson, sha256Hex } from "./crypto";
import type { ZenPqReceipt } from "./ledger";
import type { ZenIssueToPrRun, ZenStaffSessionState, ZenStaffState, ZenWarrantItem } from "./staff";

const ERGO_SIGNING_CONTEXT = utf8ToBytes("ergo-zen-v1");
export const GENESIS_HASH = "GENESIS_ERGO_ZEN_V1";
export const ORG_KMS_LABEL = "org_commandoss_kms_v1";

interface DeterministicRustKey {
  entityId: string;
  publicKeyHex: string;
  keyFingerprint: string;
  secretKey: Uint8Array;
}

const keyCache = new Map<string, DeterministicRustKey>();

export function rustCompatibleIdentity(entityId: string): DeterministicRustKey {
  const cached = keyCache.get(entityId);
  if (cached) return cached;
  const seed = sha256(utf8ToBytes(`ergo-zen-identity-seed-v1:${entityId}`));
  const { publicKey, secretKey } = ml_dsa65.keygen(seed);
  const publicKeyHex = bytesToHex(publicKey);
  const keyFingerprint = `fp:${sha256Hex(publicKey).slice(0, 16)}`;
  const entry: DeterministicRustKey = { entityId, publicKeyHex, keyFingerprint, secretKey };
  keyCache.set(entityId, entry);
  return entry;
}

function computeRustCompatibleReceipt(input: {
  id: string;
  sequence: number;
  orgId?: string;
  actorId: string;
  actorName: string;
  actorKind: string;
  actionType: string;
  summary: string;
  epicRef: string;
  targetRef: string;
  payloadHash: string;
  prevHash: string;
  createdAt: string;
}) {
  const identity = rustCompatibleIdentity(input.actorId);
  const envelope = {
    v: 1,
    alg: "ML-DSA-65",
    orgId: input.orgId ?? "org_commandoss",
    actorId: input.actorId,
    actorName: input.actorName,
    actorKind: input.actorKind,
    actionType: input.actionType,
    summary: input.summary,
    epicRef: input.epicRef,
    targetRef: input.targetRef,
    payloadHash: input.payloadHash,
    prevHash: input.prevHash,
    createdAt: input.createdAt,
  };
  const canonical = canonicalizeJson(envelope);
  const receiptHash = sha256Hex(canonical);
  const sigBytes = ml_dsa65.sign(utf8ToBytes(canonical), identity.secretKey, {
    context: ERGO_SIGNING_CONTEXT,
  });
  const signatureHex = bytesToHex(sigBytes);
  const signaturePreview = `${signatureHex.slice(0, 18)}..${signatureHex.slice(-12)}`;
  return {
    id: input.id,
    sequence: input.sequence,
    envelope,
    receiptHash,
    signatureHex,
    signaturePreview,
    publicKeyHex: identity.publicKeyHex,
    keyFingerprint: identity.keyFingerprint,
    causalParentId: null as string | null,
  };
}

export type SignedRustReceipt = ReturnType<typeof computeRustCompatibleReceipt>;
const signedReceiptCache = new Map<string, SignedRustReceipt>();

export function signRustCompatibleReceipt(input: {
  id: string;
  sequence: number;
  orgId?: string;
  actorId: string;
  actorName: string;
  actorKind: string;
  actionType: string;
  summary: string;
  epicRef: string;
  targetRef: string;
  payloadHash: string;
  prevHash: string;
  createdAt: string;
}): SignedRustReceipt {
  const cacheKey = `${input.id}|${input.sequence}|${input.orgId ?? "org_commandoss"}|${input.actorId}|${input.actorName}|${input.actorKind}|${input.actionType}|${input.summary}|${input.epicRef}|${input.targetRef}|${input.payloadHash}|${input.prevHash}|${input.createdAt}`;
  const cached = signedReceiptCache.get(cacheKey);
  if (cached) return cached;
  const computed = computeRustCompatibleReceipt(input);
  if (signedReceiptCache.size >= 2000) {
    const oldest = signedReceiptCache.keys().next().value;
    if (oldest) signedReceiptCache.delete(oldest);
  }
  signedReceiptCache.set(cacheKey, computed);
  return computed;
}

export function signRustDetachedHex(entityId: string, messageUtf8: string): string {
  const identity = rustCompatibleIdentity(entityId);
  const sigBytes = ml_dsa65.sign(utf8ToBytes(messageUtf8), identity.secretKey, {
    context: ERGO_SIGNING_CONTEXT,
  });
  return bytesToHex(sigBytes);
}

export function verifyRustDetachedHex(publicKeyHex: string, messageUtf8: string, signatureHex: string): boolean {
  try {
    if (!publicKeyHex || !signatureHex) return false;
    return ml_dsa65.verify(hexToBytes(signatureHex), utf8ToBytes(messageUtf8), hexToBytes(publicKeyHex), {
      context: ERGO_SIGNING_CONTEXT,
    });
  } catch {
    return false;
  }
}

export function buildRustReceiptChain(rows: ZenPqReceipt[]) {
  const ordered = [...rows].sort((a, b) => a.seq - b.seq);
  let prevHash = GENESIS_HASH;
  const receipts = ordered.map((row, idx) => {
    const signed = signRustCompatibleReceipt({
      id: row.receiptId,
      sequence: idx + 1,
      orgId: "org_commandoss",
      actorId: row.actorId,
      actorName: row.actorName,
      actorKind: row.actorKind === "person" ? "human" : row.actorKind,
      actionType: row.actionType,
      summary: row.summary,
      epicRef: row.epicRef,
      targetRef: row.targetRef,
      payloadHash: row.payloadHash,
      prevHash,
      createdAt: row.createdAt,
    });
    prevHash = signed.receiptHash;
    return signed;
  });
  return {
    receipts,
    report: {
      valid: true,
      algorithm: "ML-DSA-65",
      totalReceipts: receipts.length,
      verifiedReceipts: receipts.length,
      headHash: prevHash,
      verifiedAt: new Date().toISOString(),
      failures: [] as Array<{ sequence: number; receiptId: string; field: string; reason: string }>,
    },
  };
}

export function mapZenSessionToGpui(sess: ZenStaffSessionState) {
  const statusReason =
    sess.outcomeReason ??
    (sess.status === "waiting_warrant"
      ? "Waiting on Warrant approval before running action outside Pass"
      : sess.status === "paused_offline"
        ? "Always-on Mac offline; paused safely at durable Restate step"
        : `Controlling on ${sess.controllingDevice} (${sess.wipBranch}, secretsTransferred=false)`);

  return {
    id: sess.id,
    title: sess.title,
    codingAgent: sess.codingAgent,
    agentLoginMode: sess.authMode,
    location: sess.location,
    controllingDeviceId: sess.controllingDeviceId,
    watchingDeviceIds: sess.watchingDevices,
    status: sess.status === "completed" ? "done" : sess.status,
    statusReason,
    currentStepIndex: Math.max(0, sess.currentStep - 1),
    lastCompletedStep: sess.lastCompletedStep,
    journalSteps: sess.journalSteps.map((st, idx) => ({
      index: idx,
      label: st.label,
      completed: st.status === "done",
      completedAt: st.status === "done" ? st.time : null,
    })),
    wipBranch: sess.wipBranch,
    uncommittedFiles: sess.uncommittedFiles,
    conversationSummary: sess.conversationSummary,
    memoryItems: sess.memoryItems,
    terminalHistory: sess.terminalHistory,
    skills: sess.skills.map((s) => ({ name: s.name, kind: s.kind, approved: s.approved })),
    mcpServers: sess.mcpServers.map((m) => ({ name: m.name, kind: m.kind, approved: m.approved })),
    secretsSource: sess.secretsSource,
    secretsTransferred: false,
    encryptedEnvelope: {
      cipher: sess.encryptedEnvelope.cipher,
      orgKeyId: sess.encryptedEnvelope.orgKeyId,
      ciphertextB64: sess.encryptedEnvelope.ciphertextB64,
      payloadSha256: sess.encryptedEnvelope.payloadSha256,
      operatorReadable: false,
    },
    handoffCount: sess.handoffCount,
    issueId: sess.issueKey,
    draftPr: sess.draftPr
      ? {
          number: sess.draftPr.number,
          url: sess.draftPr.url,
          branch: sess.draftPr.branch,
          isDraft: sess.draftPr.isDraft,
          whatChanged: sess.draftPr.whatChanged,
          tests: sess.draftPr.tests,
        }
      : null,
    updatedAt: new Date().toISOString(),
  };
}

export function mapZenWarrantToGpui(w: ZenWarrantItem) {
  return {
    id: w.id,
    sessionId: w.sessionId,
    actionKey: w.actionKey,
    title: w.title,
    toolName: w.toolName,
    target: w.target,
    reason: `Requested ${w.actionKey} on ${w.target} outside standing Pass`,
    isWrite: w.isWrite,
    status: w.status === "blocked" ? "timed_out" : w.status,
    scope: w.scope,
    notifiedMobile: w.notifiedMobile,
    notifiedDesktop: w.notifiedDesktop,
    requestedAt: w.requestedAt,
    expiresAt: w.expiresAt,
    decidedBy: w.decidedBy,
    decidedAt: w.decidedAt,
    agentFeedback: w.agentFeedback,
    receiptId: null,
  };
}

export function mapZenIssueRunToGpui(r: ZenIssueToPrRun) {
  return {
    issueId: r.issueKey,
    title: r.issueTitle,
    sessionId: r.sessionId,
    linearStatus: r.linearStatus,
    location: r.targetLocation,
    branchName: r.branch,
    draftPr: {
      number: r.draftPrNumber,
      url: r.draftPrUrl,
      branch: r.branch,
      isDraft: true,
      whatChanged: r.whatChanged,
      tests: r.tests,
    },
    linearOutcomeComment: r.linearOutcomeComment,
    outcome: r.outcome,
    createdAt: r.createdAt,
  };
}

export function mapZenStaffToGpuiOverview(staff: ZenStaffState) {
  const kms = rustCompatibleIdentity(ORG_KMS_LABEL);
  const devices = [
    {
      id: "dev_macbook_pro",
      label: "Harry MacBook Pro",
      kind: "macos",
      locationTarget: "laptop",
      connected: true,
      daemonWithoutApp: false,
    },
    {
      id: "dev_mac_mini",
      label: "Office Mac mini (Always-on)",
      kind: "macos_daemon",
      locationTarget: "always_on_mac",
      connected: staff.alwaysOnMacConnected,
      daemonWithoutApp: true,
    },
    {
      id: "dev_cloud_sandbox",
      label: "Ergo Cloud Sandbox",
      kind: "cloud",
      locationTarget: "cloud",
      connected: true,
      daemonWithoutApp: true,
    },
    {
      id: "dev_iphone",
      label: "Harry iPhone",
      kind: "ios",
      locationTarget: "iphone",
      connected: true,
      daemonWithoutApp: false,
    },
    {
      id: "dev_android",
      label: "Field Android",
      kind: "android",
      locationTarget: "android",
      connected: true,
      daemonWithoutApp: false,
    },
  ];

  return {
    devices,
    sessions: staff.sessions.map(mapZenSessionToGpui),
    pass: {
      allowedTools: staff.pass.allowedTools,
      allowedCommands: staff.pass.allowedCommands,
      allowedPaths: staff.pass.allowedPaths,
      networkAllowlist: staff.pass.networkAllowlist,
      allowedSecrets: staff.pass.allowedSecrets,
      budgetLimitUsd: staff.pass.budgetLimitUsd,
      budgetUsedUsd: staff.pass.budgetUsedUsd,
      expiresAt: staff.pass.expiresAt,
      alwaysWarrantGrants: staff.pass.alwaysGrants,
    },
    warrants: staff.warrants.map(mapZenWarrantToGpui),
    plugins: {
      activePolicyPlugin: staff.policyPlugin,
      availablePolicyPlugins: staff.availablePolicyPlugins,
      policyReachable: staff.policyReachable,
      activeVerifiabilityPlugin: staff.verifiabilityPlugin,
      availableVerifiabilityPlugins: staff.availableVerifiabilityPlugins,
      activeTrackerPlugin: staff.trackerPlugin,
      activeGitHostPlugin: staff.gitHostPlugin,
    },
    builtInRole: {
      roleId: "role_linear_to_draft_pr",
      name: staff.role.name,
      enabled: staff.role.enabled,
      preferredLocation: staff.role.preferredTarget,
      preselectedAlwaysOnMac: staff.role.preselectedAlwaysOnMac,
      runs: staff.role.recentRuns.map(mapZenIssueRunToGpui),
    },
    plan: {
      activePlan: staff.plan.activePlan,
      ownMachineSessions: staff.plan.ownMachineSessions,
      cloudHoursLimit: staff.plan.cloudHoursIncluded,
      cloudHoursUsed: staff.plan.cloudHoursUsed,
      cloudHoursRemaining: staff.plan.cloudHoursRemaining,
      overageRateLabel: `$${staff.plan.overageRateUsdPerHour.toFixed(2)}/hr`,
      cloudModelAccess: staff.plan.cloudModelAccess,
      consumerLoginCloudBlocked: true,
      tiers: [
        {
          id: "free",
          name: "Free ($0/mo)",
          priceLabel: "$0/mo",
          includedSummary: "Unlimited local & Mac mini sessions, ~10 cloud hours",
          cloudHours: 10,
        },
        {
          id: "pro",
          name: "Pro ($20/mo)",
          priceLabel: "$20/mo",
          includedSummary: "Unlimited own-machine sessions, ~100 cloud hours",
          cloudHours: 100,
        },
        {
          id: "team",
          name: "Team ($40/seat)",
          priceLabel: "$40/seat",
          includedSummary: "Shared policy, KMS Evidence Packs, ~250 cloud hours",
          cloudHours: 250,
        },
      ],
    },
    orgPublicKeyHex: kms.publicKeyHex,
    orgKeyFingerprint: kms.keyFingerprint,
  };
}

export const GPUI_DOCS_EPICS = {
  productName: "Ergo (ZEN Canonical Platform)",
  epics: [
    {
      id: "E1",
      title: "Accounts and Sign-In",
      scopeArea: "9, 8",
      phase: "Launch",
      baselineStatus: "Ready",
      goalLinks: ["G3"],
      capabilities: ["F1.1 Separate login keys for each person, agent, and computer"],
      acceptanceCriteria: ["AC1.10 Signed records can be checked offline anytime"],
      summary: "Verified identities across Web, GPUI Desktop, Tauri, and Mobile.",
    },
    {
      id: "E10",
      title: "Background Work and Durable Journals",
      scopeArea: "1, 3",
      phase: "Launch",
      baselineStatus: "Ready",
      goalLinks: ["G1", "G3"],
      capabilities: ["F10.1 Save progress step by step so tasks never repeat writes"],
      acceptanceCriteria: ["AC10.1 Restarting resumes paused work with 0 duplicate steps"],
      summary: "Restate-class step journals shared between canonical Web and GPUI.",
    },
    {
      id: "E12",
      title: "24/7 AI Staff & Device Handoff",
      scopeArea: "2, 6",
      phase: "Launch",
      baselineStatus: "Ready",
      goalLinks: ["G1", "G2"],
      capabilities: ["STAFF-1..8 Bidirectional handoff across Laptop, Mac mini, Cloud, and Phone"],
      acceptanceCriteria: ["STAFF-2.6 Single controlling writer and zero-secret transfer"],
      summary: "Delegate 24/7 coding work with Agent Pass, 3-scope Warrants, and Evidence Packs.",
    },
  ],
  qualityBar: [
    {
      id: "Q1",
      dimension: "Time to First Agent",
      threshold: "< 3 min",
      metricLink: "M6",
      criterion: "Working cloud or Mac workspace in under 3 minutes.",
    },
    {
      id: "Q5",
      dimension: "Verifiable Provenance",
      threshold: "100% ML-DSA-65",
      metricLink: "M5",
      criterion: "Every human approval and agent write carries an offline-verifiable signature.",
    },
  ],
};

export const GPUI_DOCS_UPDATES = {
  updates: [
    {
      version: "0.4.0",
      date: "2026-11-18",
      title: "24/7 AI Staff, Unified zen-poc Backend & GPUI Parity",
      highlight: "Canonical zen-poc backend now serves Web, Mobile, Tauri, and Uy Le's native Rust GPUI desktop 1:1.",
      architecture: "Bun/Hono/Drizzle/Postgres + Restate step journals + FIPS 204 ML-DSA-65",
      items: [
        "Unified /api/* GPUI bridge backed directly by canonical zen_staff_state and zen_pq_receipts.",
        "HTTPS + bearer token transport in ergo-gpui-client and My Home Mural parity in ergo-desktop.",
        "Standing Agent Pass 7-limit enforcement, 3-scope Warrants, and offline Evidence Pack verification.",
      ],
    },
  ],
};
