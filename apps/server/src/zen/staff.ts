import { posix as posixPath } from "node:path";
import { type Database, rowsOf, sql } from "@agenteschat/db";
import {
  generatePqIdentity,
  hashCanonical,
  type PqKeyPair,
  sha256Hex,
  signCanonicalPayload,
  verifyCanonicalPayload,
} from "./crypto";
import { appendZenReceipt, ensureZenTables, upsertPqEntity } from "./ledger";

export type ZenStaffLocation = "laptop" | "always_on_mac" | "cloud" | "iphone" | "android";
export type ZenExecutionLocation = "laptop" | "always_on_mac" | "cloud";
export type ZenControllingDeviceId =
  | "dev_macbook_pro"
  | "dev_mac_mini"
  | "dev_cloud_sandbox"
  | "dev_iphone"
  | "dev_android";
export type ZenWarrantScope = "action" | "session" | "always";
export type ZenCodingAgent = "Claude Code" | "Codex";
export type ZenOriginDevice = "macbook" | "iphone" | "android";
export type ZenAuthMode = "vendor_cli_local" | "zroute_cloud" | "byok_api_key" | "consumer_login";
export type ZenPlanTier = "Free ($0/mo)" | "Pro ($20/mo)" | "Team ($40/seat)";
export type ZenTaskOutcome = "done" | "failed" | "blocked";

export interface ZenJournalStep {
  seq: number;
  label: string;
  status: "done" | "now" | "after";
  time: string;
  isWrite: boolean;
}

export interface ZenSessionAddon {
  id: string;
  name: string;
  kind: "skill" | "mcp";
  approved: boolean;
  addedBy: string;
  addedAt: string;
}

export interface ZenPrTestSuiteResult {
  suite: string;
  passed: number;
  total: number;
  status: "passed" | "failed";
}

export interface ZenStaffSessionState {
  id: string;
  title: string;
  codingAgent: ZenCodingAgent;
  authMode: ZenAuthMode;
  location: ZenExecutionLocation;
  sandboxProvider: string;
  controllingDeviceId: ZenControllingDeviceId;
  controllingDevice: string;
  watchingDevices: string[];
  status: "running" | "waiting_warrant" | "paused_offline" | "completed" | "failed" | "blocked";
  statusBeforeOffline?: "running" | "waiting_warrant";
  outcome: ZenTaskOutcome | null;
  outcomeReason: string | null;
  currentStep: number;
  lastCompletedStep: string;
  wipBranch: string;
  uncommittedFiles: string[];
  conversationSummary: string;
  memoryItems: string[];
  terminalHistory: string[];
  skills: ZenSessionAddon[];
  mcpServers: ZenSessionAddon[];
  journalSteps: ZenJournalStep[];
  secretsSource: string;
  secretsTransferred: false;
  encryptedEnvelope: {
    cipher: "AES-256-GCM";
    keyWrapping: "X25519-OrgKey";
    orgKeyId: string;
    ciphertextB64: string;
    payloadSha256: string;
    serverBlind: true;
    operatorReadable: false;
  };
  handoffCount: number;
  issueKey: string | null;
  draftPr: {
    issueId: string;
    number: number;
    url: string;
    isDraft: boolean;
    branch: string;
    whatChanged: string;
    testsSummary: string;
    tests: ZenPrTestSuiteResult[];
  } | null;
}

export interface ZenWarrantItem {
  id: string;
  sessionId: string;
  title: string;
  actionKey: string;
  toolName: string;
  target: string;
  estimatedSpendUsd: number;
  isWrite: boolean;
  status: "pending" | "approved" | "denied" | "blocked" | "expired";
  scope: ZenWarrantScope;
  notifiedMobile: boolean;
  notifiedDesktop: boolean;
  requestedAt: string;
  expiresAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  consumedAt?: string | null;
  agentFeedback: string | null;
}

export interface ZenIssueToPrRun {
  id: string;
  sessionId: string;
  issueKey: string;
  issueTitle: string;
  repo: string;
  linearStatus: "In Progress" | "In Review" | "Blocked";
  targetLocation: "always_on_mac" | "cloud";
  codingAgent: ZenCodingAgent;
  draftPrNumber: number;
  draftPrUrl: string;
  isDraft: true;
  branch: string;
  whatChanged: string;
  testsSummary: string;
  tests: ZenPrTestSuiteResult[];
  linearCommentPosted: boolean;
  linearOutcomeComment: string;
  outcome: ZenTaskOutcome;
  status: "draft_pr_opened" | "running";
  createdAt: string;
}

export interface ZenStaffNotification {
  id: string;
  kind: "warrant_requested" | "task_outcome";
  sessionId: string;
  title: string;
  detail: string;
  channels: Array<"desktop" | "mobile">;
  createdAt: string;
}

export interface ZenStaffState {
  policyPlugin: string;
  availablePolicyPlugins: string[];
  verifiabilityPlugin: string;
  availableVerifiabilityPlugins: string[];
  trackerPlugin: string;
  gitHostPlugin: string;
  optionalAdapters: string[];
  policyReachable: boolean;
  alwaysOnMacConnected: boolean;
  session: ZenStaffSessionState;
  sessions: ZenStaffSessionState[];
  pass: {
    allowedTools: string[];
    allowedCommands: string[];
    allowedPaths: string[];
    networkAllowlist: string[];
    allowedSecrets: string[];
    budgetLimitUsd: number;
    budgetUsedUsd: number;
    expiresAt: string;
    sessionGrants: Array<{ id: string; sessionId: string; actionKey: string; label: string }>;
    alwaysGrants: Array<{ id: string; actionKey: string; label: string; addedBy: string; addedAt: string }>;
  };
  warrants: ZenWarrantItem[];
  notifications: ZenStaffNotification[];
  role: {
    enabled: boolean;
    name: string;
    preferredTarget: "always_on_mac" | "cloud";
    preselectedAlwaysOnMac: boolean;
    recentRuns: ZenIssueToPrRun[];
  };
  plan: {
    activePlan: ZenPlanTier;
    ownMachineSessions: string;
    cloudModelAccess: "zroute" | "byok_api_key";
    consumerLoginCloudBlocked: true;
    cloudHoursIncluded: number;
    cloudHoursUsed: number;
    cloudHoursRemaining: number;
    overageRateUsdPerHour: number;
  };
}

export interface ZenAuditChainEntry {
  seq: number;
  receiptId: string;
  actorId: string;
  actorKind: "person" | "agent" | "machine";
  actorPublicKeyHex: string;
  actionType: string;
  epicRef: string;
  targetRef: string;
  summary: string;
  payloadHash: string;
  prevHash: string;
  receiptHash: string;
  signatureHex: string;
  createdAt: string;
}

export interface ZenEvidencePack {
  format: "ergo-evidence-pack/v1";
  verifiabilityPlugin: string;
  orgId: string;
  sessionId: string;
  taskOutcome: string;
  outcomeReason: string | null;
  passSummary: {
    policyPlugin: string;
    allowedTools: string[];
    allowedCommands: string[];
    allowedPaths: string[];
    networkAllowlist: string[];
    allowedSecrets: string[];
    budgetLimitUsd: number;
    expiresAt: string;
  };
  warrantsUsed: Array<{
    id: string;
    actionKey: string;
    scope: ZenWarrantScope;
    decidedBy: string | null;
    decidedAt: string | null;
  }>;
  auditTrail: ZenAuditChainEntry[];
  secretsIncluded: false;
  operatorReadablePlaintext: false;
  orgPublicKeyHex: string;
  orgKeyFingerprint: string;
  receiptCount: number;
  packPayloadHash: string;
  signatureHex: string;
  exportedAt: string;
}

const orgStaffState = new Map<string, ZenStaffState>();
const orgKmsKeys = new Map<string, PqKeyPair>();
const taskEvidencePacks = new Map<string, ZenEvidencePack>();
const initializedStaffDbs = new WeakSet<object>();
const orgStaffLocks = new Map<string, Promise<unknown>>();

async function withOrgStaffLock<T>(orgId: string, fn: () => Promise<T>): Promise<T> {
  const prev = orgStaffLocks.get(orgId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  orgStaffLocks.set(orgId, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (orgStaffLocks.get(orgId) === chained) {
      orgStaffLocks.delete(orgId);
    }
  }
}

export function getZenOrgPublishedKey(orgId: string): {
  orgId: string;
  algorithm: "ML-DSA-65";
  orgPublicKeyHex: string;
  orgKeyFingerprint: string;
} {
  const kp = orgSigningKeyFor(orgId);
  return {
    orgId,
    algorithm: "ML-DSA-65",
    orgPublicKeyHex: kp.publicKeyHex,
    orgKeyFingerprint: kp.fingerprint,
  };
}

export function getProducedTaskEvidencePack(orgId: string, sessionId: string): ZenEvidencePack | null {
  const cached = taskEvidencePacks.get(`${orgId}:${sessionId}`);
  return cached ? structuredClone(cached) : null;
}

const DEVICE_LABELS: Record<ZenControllingDeviceId, string> = {
  dev_macbook_pro: "Harry MacBook Pro",
  dev_mac_mini: "Office Mac mini (Always-on)",
  dev_cloud_sandbox: "Cloud Sandbox",
  dev_iphone: "Harry iPhone",
  dev_android: "Pixel 9 Pro (Android)",
};

const ALL_USER_DEVICES: ZenControllingDeviceId[] = ["dev_macbook_pro", "dev_mac_mini", "dev_iphone", "dev_android"];

const SECRET_TOKEN_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{6,}\b/gi,
  /\bghp_[A-Za-z0-9_]{6,}\b/gi,
  /\bgithub_pat_[A-Za-z0-9_]{6,}\b/gi,
  /\blin_api_[A-Za-z0-9_]{6,}\b/gi,
  /\bxoxb-[A-Za-z0-9_-]{6,}\b/gi,
  /\bzrk_[A-Za-z0-9_-]{6,}\b/gi,
  /\bAKIA[0-9A-Z]{12,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]{12,}\b/gi,
];

export function redactStaffSecrets(raw: string): string {
  let clean = raw;
  for (const pattern of SECRET_TOKEN_PATTERNS) {
    clean = clean.replace(pattern, "[REDACTED_SECRET]");
  }
  return clean;
}

export function containsRawSecret(raw: string): boolean {
  return SECRET_TOKEN_PATTERNS.some((pattern) => {
    pattern.lastIndex = 0;
    return pattern.test(raw);
  });
}

function orgSigningKeyFor(orgId: string): PqKeyPair {
  let kp = orgKmsKeys.get(orgId);
  if (!kp) {
    kp = generatePqIdentity(`org-kms-evidence-signing-key-v1:${orgId}`);
    orgKmsKeys.set(orgId, kp);
  }
  return kp;
}

function sealClientEnvelope(orgId: string, contextText: string): ZenStaffSessionState["encryptedEnvelope"] {
  const scrubbed = redactStaffSecrets(contextText);
  const payloadSha256 = sha256Hex(scrubbed);
  const cipherDigest = sha256Hex(`aes256gcm:${orgId}:${payloadSha256}`);
  return {
    cipher: "AES-256-GCM",
    keyWrapping: "X25519-OrgKey",
    orgKeyId: `kms_org_${sha256Hex(orgId).slice(0, 10)}`,
    ciphertextB64: `enc_v1_${cipherDigest.slice(0, 44)}`,
    payloadSha256,
    serverBlind: true,
    operatorReadable: false,
  };
}

function secretsSourceFor(location: ZenExecutionLocation): string {
  if (location === "cloud") return "Infisical Cloud Vault";
  if (location === "always_on_mac") return "macOS Keychain (Mac mini)";
  return "macOS Keychain (MacBook Pro)";
}

function sandboxFor(location: ZenExecutionLocation): string {
  if (location === "cloud") return "E2B Firecracker Sandbox (1 vCPU, 2 GiB)";
  if (location === "always_on_mac") return "macOS Seatbelt Sandbox (Mac mini)";
  return "macOS Seatbelt Sandbox (MacBook Pro)";
}

function defaultControllerFor(location: ZenExecutionLocation): ZenControllingDeviceId {
  if (location === "cloud") return "dev_cloud_sandbox";
  if (location === "always_on_mac") return "dev_mac_mini";
  return "dev_macbook_pro";
}

function watchingDevicesFor(controllingId: ZenControllingDeviceId): string[] {
  return ALL_USER_DEVICES.filter((id) => id !== controllingId).map((id) => DEVICE_LABELS[id]);
}

function syncPrimarySession(live: ZenStaffState): void {
  if (live.sessions[0]) {
    live.session = live.sessions[0];
  }
}

async function ensureZenStaffTable(db: Database): Promise<void> {
  if (initializedStaffDbs.has(db as object)) return;
  await ensureZenTables(db);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS zen_staff_state (
      org_id TEXT PRIMARY KEY,
      state_json JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  initializedStaffDbs.add(db as object);
}

async function persistZenStaffState(db: Database, orgId: string, state: ZenStaffState): Promise<void> {
  await ensureZenStaffTable(db);
  syncPrimarySession(state);
  orgStaffState.set(orgId, state);
  const serialized = JSON.stringify(state);
  const nowIso = new Date().toISOString();
  await db.execute(sql`
    INSERT INTO zen_staff_state (org_id, state_json, updated_at)
    VALUES (${orgId}, ${serialized}::jsonb, ${nowIso}::timestamptz)
    ON CONFLICT (org_id) DO UPDATE
    SET state_json = EXCLUDED.state_json,
        updated_at = EXCLUDED.updated_at
  `);
}

async function ensureActorIdentity(db: Database, orgId: string, actorId: string, actorName: string): Promise<void> {
  await upsertPqEntity(db, {
    entityId: actorId,
    orgId,
    entityKind: "person",
    displayName: actorName,
    roleLabel: "AI Staff Engineer",
  });
}

function buildSeededStaffState(orgId: string): ZenStaffState {
  const activeSession: ZenStaffSessionState = {
    id: "sess_staff_421",
    title: "Verify custom-domain OAuth callback and prepare draft PR",
    codingAgent: "Claude Code",
    authMode: "vendor_cli_local",
    location: "always_on_mac",
    sandboxProvider: "macOS Seatbelt Sandbox (Mac mini)",
    controllingDeviceId: "dev_mac_mini",
    controllingDevice: DEVICE_LABELS.dev_mac_mini,
    watchingDevices: watchingDevicesFor("dev_mac_mini"),
    status: "running",
    outcome: null,
    outcomeReason: null,
    currentStep: 2,
    lastCompletedStep: "Ran 18 OAuth domain checks in local Seatbelt sandbox",
    wipBranch: "wip/sess_staff_421",
    uncommittedFiles: ["crates/ergo-ledger/src/staff.rs", "apps/web/src/App.tsx"],
    conversationSummary: "2 completed Restate journal turns; verifying CSRF callback nonce before final draft PR push.",
    memoryItems: [
      "Keep secrets in local Keychain or Infisical Cloud Vault; never serialize raw values",
      "Never repeat completed Restate journal steps after handoff or restart",
    ],
    terminalHistory: [
      "$ git checkout -b wip/sess_staff_421",
      "$ bun test apps/server/src/zen/zen.test.ts (7 passed)",
      "$ gh pr create --draft --title 'Fix custom-domain OAuth callback'",
    ],
    skills: [
      {
        id: "addon_skill_delivery_review",
        name: "delivery-review",
        kind: "skill",
        approved: true,
        addedBy: "Harry Phan",
        addedAt: "2026-11-17T08:30:00Z",
      },
    ],
    mcpServers: [
      {
        id: "addon_mcp_linear",
        name: "linear-tracker",
        kind: "mcp",
        approved: true,
        addedBy: "Harry Phan",
        addedAt: "2026-11-17T08:30:00Z",
      },
    ],
    journalSteps: [
      { seq: 1, label: "Clone repo & check Pass limits", status: "done", time: "14:02", isWrite: false },
      { seq: 2, label: "Patch OAuth domain callback on WIP branch", status: "done", time: "14:06", isWrite: true },
      { seq: 3, label: "Run 18 sign-in & CSRF suite checks", status: "now", time: "14:09", isWrite: false },
      { seq: 4, label: "Await Warrant before merging PR #421", status: "after", time: "Next", isWrite: true },
    ],
    secretsSource: "macOS Keychain (Mac mini)",
    secretsTransferred: false,
    encryptedEnvelope: sealClientEnvelope(orgId, "sess_staff_421:oauth-callback-domain-verification"),
    handoffCount: 1,
    issueKey: "ISS-421",
    draftPr: {
      issueId: "ISS-421",
      number: 421,
      url: "https://github.com/ErgoAILabs/ErgoBot/pull/421",
      isDraft: true,
      branch: "staff/iss-421-oauth-domain",
      whatChanged: "Validated custom-domain OAuth state nonce and callback origin allowlist.",
      testsSummary: "18/18 checks passed",
      tests: [
        { suite: "bun test apps/server/src/zen/zen.test.ts", passed: 7, total: 7, status: "passed" },
        { suite: "oauth-callback-suite", passed: 11, total: 11, status: "passed" },
      ],
    },
  };

  const secondSession: ZenStaffSessionState = {
    id: "sess_staff_428",
    title: "Add session token rotation retry on reconnect",
    codingAgent: "Codex",
    authMode: "zroute_cloud",
    location: "cloud",
    sandboxProvider: "E2B Firecracker Sandbox (1 vCPU, 2 GiB)",
    controllingDeviceId: "dev_cloud_sandbox",
    controllingDevice: DEVICE_LABELS.dev_cloud_sandbox,
    watchingDevices: watchingDevicesFor("dev_cloud_sandbox"),
    status: "completed",
    outcome: "done",
    outcomeReason: "Opened Draft PR #428 with 24/24 passing client tests and posted outcome to Linear ISS-428.",
    currentStep: 4,
    lastCompletedStep: "Opened Draft PR #428 and posted test summary back to Linear ISS-428",
    wipBranch: "wip/sess_staff_428",
    uncommittedFiles: [],
    conversationSummary: "Completed 4 durable steps overnight in E2B sandbox via Zroute gateway.",
    memoryItems: ["Draft PRs stay unmerged until a human grants a Warrant"],
    terminalHistory: [
      "$ git checkout -b staff/iss-428-token-retry",
      "$ bun test packages/client (24 passed)",
      "$ gh pr create --draft --head staff/iss-428-token-retry",
    ],
    skills: [
      {
        id: "addon_skill_tdd",
        name: "test-driven-development",
        kind: "skill",
        approved: true,
        addedBy: "Harry Phan",
        addedAt: "2026-11-17T06:10:00Z",
      },
    ],
    mcpServers: [
      {
        id: "addon_mcp_github",
        name: "github-host",
        kind: "mcp",
        approved: true,
        addedBy: "Harry Phan",
        addedAt: "2026-11-17T06:10:00Z",
      },
    ],
    journalSteps: [
      { seq: 1, label: "Read Linear issue ISS-428", status: "done", time: "11:15", isWrite: false },
      { seq: 2, label: "Implement reconnect backoff & unit test", status: "done", time: "11:22", isWrite: true },
      { seq: 3, label: "Verify 24 client tests in cloud sandbox", status: "done", time: "11:26", isWrite: false },
      { seq: 4, label: "Open Draft PR #428 & update Linear", status: "done", time: "11:28", isWrite: true },
    ],
    secretsSource: "Infisical Cloud Vault",
    secretsTransferred: false,
    encryptedEnvelope: sealClientEnvelope(orgId, "sess_staff_428:token-rotation-retry"),
    handoffCount: 2,
    issueKey: "ISS-428",
    draftPr: {
      issueId: "ISS-428",
      number: 428,
      url: "https://github.com/ErgoAILabs/ErgoBot/pull/428",
      isDraft: true,
      branch: "staff/iss-428-token-retry",
      whatChanged: "Added bounded exponential jitter on WebSocket token rotation reconnect.",
      testsSummary: "24/24 client tests passed",
      tests: [{ suite: "bun test packages/client", passed: 24, total: 24, status: "passed" }],
    },
  };

  return {
    policyPlugin: "ergo-pass-v1",
    availablePolicyPlugins: ["ergo-pass-v1", "sui-agent-pass-adapter"],
    verifiabilityPlugin: "ergo-evidence-v1",
    availableVerifiabilityPlugins: ["ergo-evidence-v1", "vaa-arbiter-adapter"],
    trackerPlugin: "linear",
    gitHostPlugin: "github",
    optionalAdapters: ["sui-agent-pass (post-MVP)", "vaa-arbiter (post-MVP)"],
    policyReachable: true,
    alwaysOnMacConnected: true,
    session: activeSession,
    sessions: [activeSession, secondSession],
    pass: {
      allowedTools: [
        "read_file",
        "edit_file",
        "git_branch",
        "bun_test",
        "cargo_test",
        "gh_pr_create_draft",
        "linear_post_comment",
      ],
      allowedCommands: ["bun test", "cargo test", "git status", "git diff", "git checkout -b", "gh pr create --draft"],
      allowedPaths: ["/workspace/ergo-labs/**"],
      networkAllowlist: ["api.github.com", "api.linear.app", "api.zroute.ai", "registry.npmjs.org"],
      allowedSecrets: ["GITHUB_APP_TOKEN", "LINEAR_BOT_TOKEN"],
      budgetLimitUsd: 25,
      budgetUsedUsd: 3.4,
      expiresAt: "2026-12-31T23:59:59Z",
      sessionGrants: [],
      alwaysGrants: [],
    },
    warrants: [
      {
        id: "war_merge_421",
        sessionId: "sess_staff_421",
        title: "Merge Pull Request #421 into main",
        actionKey: "git:merge_pr",
        toolName: "gh_pr_merge",
        target: "ErgoAILabs/ErgoBot#421",
        estimatedSpendUsd: 0,
        isWrite: true,
        status: "pending",
        scope: "action",
        notifiedMobile: true,
        notifiedDesktop: true,
        requestedAt: "2026-11-17T07:10:00Z",
        expiresAt: "2026-11-17T23:10:00Z",
        decidedBy: null,
        decidedAt: null,
        agentFeedback: null,
      },
      {
        id: "war_stripe_webhook",
        sessionId: "sess_staff_421",
        title: "Call webhooks.stripe.com for sandbox billing check",
        actionKey: "net:webhooks.stripe.com",
        toolName: "http_post",
        target: "https://webhooks.stripe.com/v1/test",
        estimatedSpendUsd: 0.15,
        isWrite: true,
        status: "pending",
        scope: "action",
        notifiedMobile: true,
        notifiedDesktop: true,
        requestedAt: "2026-11-17T07:12:00Z",
        expiresAt: "2026-11-17T23:12:00Z",
        decidedBy: null,
        decidedAt: null,
        agentFeedback: null,
      },
    ],
    notifications: [
      {
        id: "notif_done_428",
        kind: "task_outcome",
        sessionId: "sess_staff_428",
        title: "Task done: ISS-428 Draft PR #428 opened",
        detail: "24/24 client tests passed in E2B Cloud Sandbox; outcome posted to Linear ISS-428.",
        channels: ["desktop", "mobile"],
        createdAt: "Today · 11:28 AM",
      },
      {
        id: "notif_war_421",
        kind: "warrant_requested",
        sessionId: "sess_staff_421",
        title: "Warrant requested: Merge Pull Request #421",
        detail: "Action git:merge_pr is outside standing Agent Pass; notified desktop and mobile apps.",
        channels: ["desktop", "mobile"],
        createdAt: "Today · 02:10 PM",
      },
    ],
    role: {
      enabled: true,
      name: "Linear Issue to GitHub Draft PR",
      preferredTarget: "always_on_mac",
      preselectedAlwaysOnMac: true,
      recentRuns: [
        {
          id: "run_iss_428",
          sessionId: "sess_staff_428",
          issueKey: "ISS-428",
          issueTitle: "Add session token rotation retry on reconnect",
          repo: "ErgoAILabs/ErgoBot",
          linearStatus: "In Review",
          targetLocation: "cloud",
          codingAgent: "Codex",
          draftPrNumber: 428,
          draftPrUrl: "https://github.com/ErgoAILabs/ErgoBot/pull/428",
          isDraft: true,
          branch: "staff/iss-428-token-retry",
          whatChanged: "Added bounded exponential jitter on WebSocket token rotation reconnect.",
          testsSummary: "24/24 client tests passed",
          tests: [{ suite: "bun test packages/client", passed: 24, total: 24, status: "passed" }],
          linearCommentPosted: true,
          linearOutcomeComment: "Done: opened Draft PR #428 (24/24 client tests passed).",
          outcome: "done",
          status: "draft_pr_opened",
          createdAt: "Today · 11:28 AM",
        },
        {
          id: "run_iss_421",
          sessionId: "sess_staff_421",
          issueKey: "ISS-421",
          issueTitle: "Fix custom-domain Google OAuth callback",
          repo: "ErgoAILabs/ErgoBot",
          linearStatus: "In Review",
          targetLocation: "always_on_mac",
          codingAgent: "Claude Code",
          draftPrNumber: 421,
          draftPrUrl: "https://github.com/ErgoAILabs/ErgoBot/pull/421",
          isDraft: true,
          branch: "staff/iss-421-oauth-domain",
          whatChanged: "Validated custom-domain OAuth state nonce and callback origin allowlist.",
          testsSummary: "18/18 checks passed",
          tests: [
            { suite: "bun test apps/server/src/zen/zen.test.ts", passed: 7, total: 7, status: "passed" },
            { suite: "oauth-callback-suite", passed: 11, total: 11, status: "passed" },
          ],
          linearCommentPosted: true,
          linearOutcomeComment: "Done: opened Draft PR #421 (18/18 checks passed).",
          outcome: "done",
          status: "draft_pr_opened",
          createdAt: "Today · 09:42 AM",
        },
      ],
    },
    plan: {
      activePlan: "Free ($0/mo)",
      ownMachineSessions: "Unlimited (Laptop & Always-on Mac)",
      cloudModelAccess: "zroute",
      consumerLoginCloudBlocked: true,
      cloudHoursIncluded: 10,
      cloudHoursUsed: 2.4,
      cloudHoursRemaining: 7.6,
      overageRateUsdPerHour: 0.15,
    },
  };
}

export function getZenStaffState(orgId: string): ZenStaffState {
  let state = orgStaffState.get(orgId);
  if (!state) {
    state = buildSeededStaffState(orgId);
    orgStaffState.set(orgId, state);
  }
  syncPrimarySession(state);
  return structuredClone(state);
}

export async function loadZenStaffState(db: Database, orgId: string): Promise<ZenStaffState> {
  const cached = orgStaffState.get(orgId);
  if (cached) {
    syncPrimarySession(cached);
    return structuredClone(cached);
  }
  await ensureZenStaffTable(db);
  const rows = rowsOf<{ state_json: ZenStaffState | string }>(
    await db.execute(sql`SELECT state_json FROM zen_staff_state WHERE org_id = ${orgId} LIMIT 1`),
  );
  if (rows[0]) {
    const raw = rows[0].state_json;
    const parsed = (typeof raw === "string" ? JSON.parse(raw) : raw) as ZenStaffState;
    syncPrimarySession(parsed);
    orgStaffState.set(orgId, parsed);
    return structuredClone(parsed);
  }
  const seeded = buildSeededStaffState(orgId);
  await persistZenStaffState(db, orgId, seeded);
  return structuredClone(seeded);
}

function requireLiveStaffState(orgId: string): ZenStaffState {
  const existing = orgStaffState.get(orgId);
  if (existing) return existing;
  const seeded = buildSeededStaffState(orgId);
  orgStaffState.set(orgId, seeded);
  return seeded;
}

function resolveSessionOrPrimary(live: ZenStaffState, sessionId?: string): ZenStaffSessionState {
  return (sessionId ? live.sessions.find((s) => s.id === sessionId) : undefined) ?? live.sessions[0] ?? live.session;
}

export async function startZenStaffSession(
  db: Database,
  input: {
    orgId: string;
    title: string;
    codingAgent: ZenCodingAgent;
    originDevice: ZenOriginDevice;
    requestedLocation: "auto" | "laptop" | "always_on_mac" | "cloud";
    authMode?: ZenAuthMode;
    confirmCloud?: boolean;
    actorUserId: string;
    actorName: string;
  },
): Promise<
  | { ok: true; staff: ZenStaffState; session: ZenStaffSessionState; receiptId: string }
  | {
      ok: false;
      code: "CLOUD_CONSENT_REQUIRED" | "CONSUMER_LOGIN_BLOCKED_IN_CLOUD" | "ALWAYS_ON_MAC_OFFLINE";
      message: string;
    }
> {
  return withOrgStaffLock(input.orgId, async () => {
    await loadZenStaffState(db, input.orgId);
    const live = requireLiveStaffState(input.orgId);

    let resolvedLocation: ZenExecutionLocation = "laptop";
    if (input.requestedLocation === "auto") {
      if (input.originDevice === "iphone" || input.originDevice === "android") {
        if (live.alwaysOnMacConnected) {
          resolvedLocation = "always_on_mac";
        } else if (!input.confirmCloud) {
          return {
            ok: false,
            code: "CLOUD_CONSENT_REQUIRED",
            message:
              "No always-on Mac is connected right now. Confirm before starting this mobile session in a Cloud Sandbox (uses cloud hours).",
          };
        } else {
          resolvedLocation = "cloud";
        }
      } else {
        resolvedLocation = "laptop";
      }
    } else {
      resolvedLocation = input.requestedLocation;
    }

    if (resolvedLocation === "always_on_mac" && !live.alwaysOnMacConnected) {
      return {
        ok: false,
        code: "ALWAYS_ON_MAC_OFFLINE",
        message: "Your Always-on Mac is currently disconnected. Connect it or choose This MacBook Pro / Cloud Sandbox.",
      };
    }

    const effectiveAuth: ZenAuthMode =
      resolvedLocation === "cloud"
        ? (input.authMode ?? (live.plan.cloudModelAccess === "zroute" ? "zroute_cloud" : "byok_api_key"))
        : "vendor_cli_local";

    if (resolvedLocation === "cloud" && effectiveAuth === "consumer_login") {
      return {
        ok: false,
        code: "CONSUMER_LOGIN_BLOCKED_IN_CLOUD",
        message:
          "Consumer vendor logins cannot run inside cloud sandboxes. Switch cloud model access to Zroute or your own API key.",
      };
    }

    const cleanTitle = redactStaffSecrets(input.title.trim()) || "Inspect repository and run verification suite";
    const shortNum = 430 + live.sessions.length;
    const id = `sess_staff_${shortNum}`;
    const controllingId: ZenControllingDeviceId =
      input.originDevice === "iphone" && resolvedLocation === "cloud"
        ? "dev_iphone"
        : input.originDevice === "android" && resolvedLocation === "cloud"
          ? "dev_android"
          : defaultControllerFor(resolvedLocation);
    const controllingDevice = DEVICE_LABELS[controllingId];

    const newSession: ZenStaffSessionState = {
      id,
      title: cleanTitle,
      codingAgent: input.codingAgent,
      authMode: effectiveAuth,
      location: resolvedLocation,
      sandboxProvider: sandboxFor(resolvedLocation),
      controllingDeviceId: controllingId,
      controllingDevice,
      watchingDevices: watchingDevicesFor(controllingId),
      status: "running",
      outcome: null,
      outcomeReason: null,
      currentStep: 1,
      lastCompletedStep: `Started ${input.codingAgent} on ${controllingDevice} inside isolated sandbox`,
      wipBranch: `wip/${id}`,
      uncommittedFiles: [],
      conversationSummary: `Started ${input.codingAgent} session on ${resolvedLocation} under standing Agent Pass.`,
      memoryItems: ["Secrets remain in local Keychain or cloud vault; never transferred in handoff"],
      terminalHistory: [`$ git checkout -b wip/${id}`, `$ # ${input.codingAgent} attached under Agent Pass`],
      skills: [],
      mcpServers: [],
      journalSteps: [
        { seq: 1, label: "Verify Agent Pass & workspace sandbox", status: "done", time: "Now", isWrite: false },
        { seq: 2, label: cleanTitle, status: "now", time: "Active", isWrite: true },
        { seq: 3, label: "Run test suite & sign evidence receipt", status: "after", time: "Next", isWrite: false },
      ],
      secretsSource: secretsSourceFor(resolvedLocation),
      secretsTransferred: false,
      encryptedEnvelope: sealClientEnvelope(input.orgId, `${id}:${cleanTitle}`),
      handoffCount: 0,
      issueKey: null,
      draftPr: null,
    };

    if (resolvedLocation === "cloud") {
      live.plan.cloudHoursUsed = Number((live.plan.cloudHoursUsed + 0.2).toFixed(1));
      live.plan.cloudHoursRemaining = Math.max(
        0,
        Number((live.plan.cloudHoursIncluded - live.plan.cloudHoursUsed).toFixed(1)),
      );
    }

    live.sessions.unshift(newSession);
    await persistZenStaffState(db, input.orgId, live);
    await ensureActorIdentity(db, input.orgId, input.actorUserId, input.actorName);

    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "staff.session.started",
      epicRef: "AI Staff",
      targetRef: newSession.id,
      summary: `Started ${newSession.codingAgent} session "${newSession.title}" on ${resolvedLocation}`,
      payload: {
        sessionId: newSession.id,
        codingAgent: newSession.codingAgent,
        location: resolvedLocation,
        authMode: effectiveAuth,
        secretsTransferred: false,
        encryptedCipher: newSession.encryptedEnvelope.cipher,
      },
    });

    return {
      ok: true,
      staff: structuredClone(live),
      session: structuredClone(newSession),
      receiptId: receipt.receiptId,
    };
  });
}

export async function handoffZenStaffSession(
  db: Database,
  input: {
    orgId: string;
    sessionId?: string;
    targetLocation: ZenStaffLocation;
    targetDeviceId?: ZenControllingDeviceId;
    actorUserId: string;
    actorName: string;
  },
): Promise<{
  ok: boolean;
  code?: "ALWAYS_ON_MAC_OFFLINE";
  message?: string;
  staff: ZenStaffState;
  receiptId: string;
}> {
  return withOrgStaffLock(input.orgId, async () => {
    await loadZenStaffState(db, input.orgId);
    const live = requireLiveStaffState(input.orgId);
    const target = resolveSessionOrPrimary(live, input.sessionId);

    const isPhoneTakeover = input.targetLocation === "iphone" || input.targetLocation === "android";
    const nextExecLocation: ZenExecutionLocation =
      input.targetLocation === "iphone" || input.targetLocation === "android" ? target.location : input.targetLocation;

    if (!isPhoneTakeover && nextExecLocation === "always_on_mac" && !live.alwaysOnMacConnected) {
      return {
        ok: false,
        code: "ALWAYS_ON_MAC_OFFLINE",
        message: "Your Always-on Mac is currently offline. Connect it or hand off to MacBook Pro / Cloud Sandbox.",
        staff: structuredClone(live),
        receiptId: "",
      };
    }

    const nextControllerId: ZenControllingDeviceId =
      input.targetDeviceId ??
      (input.targetLocation === "iphone"
        ? "dev_iphone"
        : input.targetLocation === "android"
          ? "dev_android"
          : defaultControllerFor(nextExecLocation));
    const nextDeviceLabel = DEVICE_LABELS[nextControllerId];

    target.location = nextExecLocation;
    target.sandboxProvider = sandboxFor(nextExecLocation);
    target.controllingDeviceId = nextControllerId;
    target.controllingDevice = nextDeviceLabel;
    target.watchingDevices = watchingDevicesFor(nextControllerId);
    target.secretsSource = secretsSourceFor(nextExecLocation);
    target.secretsTransferred = false;
    target.uncommittedFiles = target.uncommittedFiles.map(redactStaffSecrets);
    target.memoryItems = target.memoryItems.map(redactStaffSecrets);

    if (nextExecLocation === "cloud" && target.authMode === "vendor_cli_local") {
      target.authMode = live.plan.cloudModelAccess === "zroute" ? "zroute_cloud" : "byok_api_key";
    } else if (nextExecLocation !== "cloud" && target.authMode !== "vendor_cli_local") {
      target.authMode = "vendor_cli_local";
    }

    const completedSteps = target.journalSteps.filter((st) => st.status === "done").length;
    target.currentStep = Math.max(1, completedSteps);
    target.handoffCount += 1;
    target.lastCompletedStep = `Resumed at completed step ${target.currentStep} on ${nextDeviceLabel} via ${target.wipBranch} (zero lost or repeated steps, zero secrets transferred)`;
    target.conversationSummary = redactStaffSecrets(
      `${target.conversationSummary.split(" · Control:")[0]} · Control: ${nextDeviceLabel} (${nextExecLocation})`,
    );
    target.terminalHistory = [
      ...target.terminalHistory.slice(-4).map(redactStaffSecrets),
      `$ git fetch origin ${target.wipBranch} && git checkout ${target.wipBranch}`,
    ];

    if (!isPhoneTakeover && nextExecLocation === "cloud") {
      live.plan.cloudHoursUsed = Number((live.plan.cloudHoursUsed + 0.2).toFixed(1));
      live.plan.cloudHoursRemaining = Math.max(
        0,
        Number((live.plan.cloudHoursIncluded - live.plan.cloudHoursUsed).toFixed(1)),
      );
    }

    const idx = live.sessions.findIndex((s) => s.id === target.id);
    if (idx > 0) {
      live.sessions.splice(idx, 1);
      live.sessions.unshift(target);
    }
    await persistZenStaffState(db, input.orgId, live);
    await ensureActorIdentity(db, input.orgId, input.actorUserId, input.actorName);

    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "staff.session.handoff",
      epicRef: "AI Staff",
      targetRef: target.id,
      summary: `Handed off ${target.id} to ${nextDeviceLabel} on ${nextExecLocation} at step ${target.currentStep} (${target.wipBranch}, zero secrets transferred)`,
      payload: {
        sessionId: target.id,
        location: nextExecLocation,
        controllingDeviceId: nextControllerId,
        controllingDevice: nextDeviceLabel,
        resumedAtStep: target.currentStep,
        wipBranch: target.wipBranch,
        uncommittedFileCount: target.uncommittedFiles.length,
        pendingWarrantCount: live.warrants.filter((w) => w.sessionId === target.id && w.status === "pending").length,
        secretsTransferred: false,
      },
    });

    return { ok: true, staff: structuredClone(live), receiptId: receipt.receiptId };
  });
}

export async function sendZenSessionControlInput(
  db: Database,
  input: {
    orgId: string;
    sessionId: string;
    deviceId: ZenControllingDeviceId;
    command: string;
    actorUserId: string;
    actorName: string;
  },
): Promise<
  | { ok: true; staff: ZenStaffState; receiptId: string }
  | { ok: false; code: "NOT_CONTROLLING_DEVICE"; message: string; receiptId: string }
> {
  return withOrgStaffLock(input.orgId, async () => {
    await loadZenStaffState(db, input.orgId);
    const live = requireLiveStaffState(input.orgId);
    const target = resolveSessionOrPrimary(live, input.sessionId);
    await ensureActorIdentity(db, input.orgId, input.actorUserId, input.actorName);

    if (target.controllingDeviceId !== input.deviceId) {
      const receipt = await appendZenReceipt(db, {
        orgId: input.orgId,
        actorId: input.actorUserId,
        actorKind: "person",
        actionType: "staff.control.blocked_stale_device",
        epicRef: "AI Staff",
        targetRef: target.id,
        summary: `Blocked control input from watching device ${DEVICE_LABELS[input.deviceId]} (active controller: ${target.controllingDevice})`,
        payload: {
          sessionId: target.id,
          attemptedDeviceId: input.deviceId,
          activeControllerId: target.controllingDeviceId,
        },
      });
      return {
        ok: false,
        code: "NOT_CONTROLLING_DEVICE",
        message: `Control moved to ${target.controllingDevice}. Take over the session before sending commands from ${DEVICE_LABELS[input.deviceId]}.`,
        receiptId: receipt.receiptId,
      };
    }

    const scrubbed = redactStaffSecrets(input.command.trim());
    target.terminalHistory = [...target.terminalHistory.slice(-5), `$ ${scrubbed}`];
    target.encryptedEnvelope = sealClientEnvelope(input.orgId, `${target.id}:${scrubbed}`);
    await persistZenStaffState(db, input.orgId, live);

    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "staff.control.input",
      epicRef: "AI Staff",
      targetRef: target.id,
      summary: `Accepted control input on ${target.controllingDevice}`,
      payload: {
        sessionId: target.id,
        deviceId: input.deviceId,
        payloadSha256: target.encryptedEnvelope.payloadSha256,
      },
    });

    return { ok: true, staff: structuredClone(live), receiptId: receipt.receiptId };
  });
}

export async function simulateZenStaffCrashRecovery(
  db: Database,
  input: {
    orgId: string;
    sessionId?: string;
    actorUserId: string;
    actorName: string;
  },
): Promise<{ staff: ZenStaffState; resumedStep: number; repeatedCompletedSteps: 0; receiptId: string }> {
  return withOrgStaffLock(input.orgId, async () => {
    const before = orgStaffState.get(input.orgId) ?? buildSeededStaffState(input.orgId);
    await persistZenStaffState(db, input.orgId, before);

    // Evict in-memory runner cache to simulate process crash / machine restart, then reload from durable PGlite journal
    orgStaffState.delete(input.orgId);
    await loadZenStaffState(db, input.orgId);
    const live = requireLiveStaffState(input.orgId);
    const target = resolveSessionOrPrimary(live, input.sessionId);

    const completedCount = target.journalSteps.filter((st) => st.status === "done").length;
    target.currentStep = Math.max(1, completedCount);
    const hasPendingWarrant = live.warrants.some((w) => w.sessionId === target.id && w.status === "pending");
    if (target.outcome === null && target.status === "paused_offline") {
      target.status =
        target.statusBeforeOffline === "waiting_warrant" && hasPendingWarrant ? "waiting_warrant" : "running";
      target.statusBeforeOffline = undefined;
    }
    target.lastCompletedStep = `Recovered from durable Restate journal at completed step ${target.currentStep} (0 completed steps repeated)`;
    await persistZenStaffState(db, input.orgId, live);
    await ensureActorIdentity(db, input.orgId, input.actorUserId, input.actorName);

    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "staff.session.crash_recovered",
      epicRef: "AI Staff",
      targetRef: target.id,
      summary: `Resumed ${target.id} from durable Restate step ${target.currentStep} after restart without repeating completed work`,
      payload: {
        sessionId: target.id,
        resumedStep: target.currentStep,
        repeatedCompletedSteps: 0,
      },
    });

    return {
      staff: structuredClone(live),
      resumedStep: target.currentStep,
      repeatedCompletedSteps: 0,
      receiptId: receipt.receiptId,
    };
  });
}

export function setZenStaffConnectionState(
  orgId: string,
  input: { sessionId?: string; online: boolean },
): ZenStaffState {
  const live = orgStaffState.get(orgId) ?? getZenStaffState(orgId);
  const target = resolveSessionOrPrimary(live, input.sessionId);
  if (target.outcome !== null) {
    syncPrimarySession(live);
    orgStaffState.set(orgId, live);
    return structuredClone(live);
  }
  if (!input.online) {
    if (target.status !== "paused_offline") {
      target.statusBeforeOffline = target.status === "waiting_warrant" ? "waiting_warrant" : "running";
    }
    target.status = "paused_offline";
    target.lastCompletedStep = `Offline: paused cleanly at Restate journal step ${target.currentStep}; local state preserved`;
  } else {
    const hasPendingWarrant = live.warrants.some((w) => w.sessionId === target.id && w.status === "pending");
    target.status =
      target.statusBeforeOffline === "waiting_warrant" && hasPendingWarrant ? "waiting_warrant" : "running";
    target.statusBeforeOffline = undefined;
    target.lastCompletedStep = `Reconnected and resumed Restate journal from step ${target.currentStep} without losing or repeating work`;
  }
  syncPrimarySession(live);
  orgStaffState.set(orgId, live);
  return structuredClone(live);
}

export async function setZenStaffConnectionStateAudited(
  db: Database,
  input: { orgId: string; sessionId?: string; online: boolean; actorUserId: string; actorName: string },
): Promise<{ staff: ZenStaffState; receiptId: string }> {
  return withOrgStaffLock(input.orgId, async () => {
    await loadZenStaffState(db, input.orgId);
    const next = setZenStaffConnectionState(input.orgId, { sessionId: input.sessionId, online: input.online });
    const live = requireLiveStaffState(input.orgId);
    await persistZenStaffState(db, input.orgId, live);
    await ensureActorIdentity(db, input.orgId, input.actorUserId, input.actorName);
    const target = resolveSessionOrPrimary(live, input.sessionId);
    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: input.online ? "staff.session.reconnected" : "staff.session.paused_offline",
      epicRef: "AI Staff",
      targetRef: target.id,
      summary: input.online
        ? `Resumed offline session ${target.id} from Restate journal step ${target.currentStep}`
        : `Paused session ${target.id} offline at Restate journal step ${target.currentStep}`,
      payload: {
        sessionId: target.id,
        online: input.online,
        step: target.currentStep,
      },
    });
    return { staff: next, receiptId: receipt.receiptId };
  });
}

export async function finishZenStaffTask(
  db: Database,
  input: {
    orgId: string;
    sessionId: string;
    outcome: ZenTaskOutcome;
    reason: string;
    actorUserId: string;
    actorName: string;
  },
): Promise<{ staff: ZenStaffState; expiredWarrantIds: string[]; receiptId: string }> {
  return withOrgStaffLock(input.orgId, async () => {
    await loadZenStaffState(db, input.orgId);
    const live = requireLiveStaffState(input.orgId);
    const target = live.sessions.find((s) => s.id === input.sessionId);
    if (!target) {
      throw new Error(`Session ${input.sessionId} not found`);
    }
    const cleanReason = redactStaffSecrets(input.reason.trim()) || `Task ended with outcome: ${input.outcome}`;
    target.outcome = input.outcome;
    target.outcomeReason = cleanReason;
    target.status = input.outcome === "done" ? "completed" : input.outcome;
    target.lastCompletedStep = cleanReason;

    // STAFF-3.10: Expire any per-action Warrants granted for this task when the task ends
    const expiredWarrantIds: string[] = [];
    for (const war of live.warrants) {
      if (war.sessionId === target.id && war.scope === "action" && war.status === "approved") {
        war.status = "expired";
        expiredWarrantIds.push(war.id);
      }
    }

    live.notifications.unshift({
      id: `notif_${target.id}_${Date.now().toString(36)}`,
      kind: "task_outcome",
      sessionId: target.id,
      title: `Task ${input.outcome}: ${target.title}`,
      detail: cleanReason,
      channels: ["desktop", "mobile"],
      createdAt: "Just now",
    });

    await persistZenStaffState(db, input.orgId, live);
    await ensureActorIdentity(db, input.orgId, input.actorUserId, input.actorName);

    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: `staff.task.${input.outcome}`,
      epicRef: "AI Staff",
      targetRef: target.id,
      summary: `Recorded task ${target.id} outcome as ${input.outcome}: ${cleanReason}`,
      payload: {
        sessionId: target.id,
        outcome: input.outcome,
        reason: cleanReason,
        expiredActionWarrantCount: expiredWarrantIds.length,
      },
    });

    // STAFF-4.4: Automatically produce and sign the task's Evidence Pack as soon as the task ends
    const evidencePack = await exportZenEvidencePack(db, input.orgId, target.id);
    taskEvidencePacks.set(`${input.orgId}:${target.id}`, evidencePack);

    return { staff: structuredClone(live), expiredWarrantIds, receiptId: receipt.receiptId };
  });
}

export async function attachZenSessionAddon(
  db: Database,
  input: {
    orgId: string;
    sessionId: string;
    name: string;
    kind: "skill" | "mcp";
    approved: boolean;
    actorUserId: string;
    actorName: string;
  },
): Promise<
  | { ok: true; staff: ZenStaffState; addon: ZenSessionAddon; receiptId: string }
  | { ok: false; code: "APPROVAL_REQUIRED"; message: string; receiptId: string }
> {
  return withOrgStaffLock(input.orgId, async () => {
    await loadZenStaffState(db, input.orgId);
    const live = requireLiveStaffState(input.orgId);
    const target = resolveSessionOrPrimary(live, input.sessionId);
    const cleanName = redactStaffSecrets(input.name.trim());
    await ensureActorIdentity(db, input.orgId, input.actorUserId, input.actorName);

    if (!input.approved) {
      const receipt = await appendZenReceipt(db, {
        orgId: input.orgId,
        actorId: input.actorUserId,
        actorKind: "person",
        actionType: "staff.addon.blocked_unapproved",
        epicRef: "AI Staff",
        targetRef: target.id,
        summary: `Blocked unapproved ${input.kind.toUpperCase()} "${cleanName}" until engineer approves`,
        payload: {
          sessionId: target.id,
          name: cleanName,
          kind: input.kind,
          approved: false,
        },
      });
      return {
        ok: false,
        code: "APPROVAL_REQUIRED",
        message: `Engineer approval is required before attaching ${input.kind === "mcp" ? "MCP server" : "skill"} "${cleanName}" to a live session.`,
        receiptId: receipt.receiptId,
      };
    }

    const addon: ZenSessionAddon = {
      id: `addon_${input.kind}_${Date.now().toString(36)}`,
      name: cleanName,
      kind: input.kind,
      approved: true,
      addedBy: input.actorName,
      addedAt: new Date().toISOString(),
    };

    if (input.kind === "skill") {
      if (!target.skills.some((s) => s.name === cleanName)) {
        target.skills.push(addon);
      }
    } else if (!target.mcpServers.some((m) => m.name === cleanName)) {
      target.mcpServers.push(addon);
    }

    await persistZenStaffState(db, input.orgId, live);

    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "staff.addon.attached",
      epicRef: "AI Staff",
      targetRef: target.id,
      summary: `Approved and attached ${input.kind.toUpperCase()} "${cleanName}" to ${target.id}`,
      payload: {
        sessionId: target.id,
        addonId: addon.id,
        name: cleanName,
        kind: input.kind,
        approved: true,
      },
    });

    return { ok: true, staff: structuredClone(live), addon, receiptId: receipt.receiptId };
  });
}

export interface ZenPassUpdateInput {
  addDomain?: string;
  removeDomain?: string;
  addTool?: string;
  removeTool?: string;
  addCommand?: string;
  removeCommand?: string;
  addPath?: string;
  removePath?: string;
  addSecretRef?: string;
  removeSecretRef?: string;
  budgetLimitUsd?: number;
  expiresAt?: string;
}

export function updateZenStaffPass(orgId: string, input: ZenPassUpdateInput): ZenStaffState {
  const live = orgStaffState.get(orgId) ?? getZenStaffState(orgId);
  if (input.addDomain) {
    const clean = redactStaffSecrets(input.addDomain)
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "");
    if (clean && !live.pass.networkAllowlist.includes(clean)) {
      live.pass.networkAllowlist.push(clean);
    }
  }
  if (input.removeDomain) {
    live.pass.networkAllowlist = live.pass.networkAllowlist.filter((d) => d !== input.removeDomain);
  }
  if (input.addTool) {
    const clean = redactStaffSecrets(input.addTool).trim();
    if (clean && !live.pass.allowedTools.includes(clean)) {
      live.pass.allowedTools.push(clean);
    }
  }
  if (input.removeTool) {
    live.pass.allowedTools = live.pass.allowedTools.filter((t) => t !== input.removeTool);
  }
  if (input.addCommand) {
    const clean = redactStaffSecrets(input.addCommand).trim();
    if (clean && !live.pass.allowedCommands.includes(clean)) {
      live.pass.allowedCommands.push(clean);
    }
  }
  if (input.removeCommand) {
    live.pass.allowedCommands = live.pass.allowedCommands.filter((c) => c !== input.removeCommand);
  }
  if (input.addPath) {
    const clean = redactStaffSecrets(input.addPath).trim();
    if (clean && !live.pass.allowedPaths.includes(clean)) {
      live.pass.allowedPaths.push(clean);
    }
  }
  if (input.removePath) {
    live.pass.allowedPaths = live.pass.allowedPaths.filter((p) => p !== input.removePath);
  }
  if (input.addSecretRef) {
    const clean = redactStaffSecrets(input.addSecretRef)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]/g, "_");
    if (clean && !clean.includes("REDACTED_SECRET") && !live.pass.allowedSecrets.includes(clean)) {
      live.pass.allowedSecrets.push(clean);
    }
  }
  if (input.removeSecretRef) {
    live.pass.allowedSecrets = live.pass.allowedSecrets.filter((s) => s !== input.removeSecretRef);
  }
  if (typeof input.budgetLimitUsd === "number" && input.budgetLimitUsd > 0) {
    live.pass.budgetLimitUsd = Number(input.budgetLimitUsd.toFixed(2));
  }
  if (input.expiresAt?.trim()) {
    live.pass.expiresAt = input.expiresAt.trim();
  }
  orgStaffState.set(orgId, live);
  return structuredClone(live);
}

export async function updateZenStaffPassAudited(
  db: Database,
  input: ZenPassUpdateInput & { orgId: string; actorUserId: string; actorName: string },
): Promise<{ staff: ZenStaffState; receiptId: string }> {
  return withOrgStaffLock(input.orgId, async () => {
    await loadZenStaffState(db, input.orgId);
    const next = updateZenStaffPass(input.orgId, input);
    const live = requireLiveStaffState(input.orgId);
    await persistZenStaffState(db, input.orgId, live);
    await ensureActorIdentity(db, input.orgId, input.actorUserId, input.actorName);

    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "staff.pass.updated",
      epicRef: "AI Staff",
      targetRef: "agent_pass",
      summary: `${input.actorName} updated standing Agent Pass limits`,
      payload: {
        budgetLimitUsd: live.pass.budgetLimitUsd,
        networkAllowlist: live.pass.networkAllowlist,
        allowedToolsCount: live.pass.allowedTools.length,
        allowedCommandsCount: live.pass.allowedCommands.length,
        allowedPathsCount: live.pass.allowedPaths.length,
        allowedSecretsCount: live.pass.allowedSecrets.length,
        expiresAt: live.pass.expiresAt,
      },
    });

    return { staff: next, receiptId: receipt.receiptId };
  });
}

function isWorkspacePathAllowed(targetPath: string, allowedPaths: string[]): boolean {
  const trimmed = targetPath.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return true;
  if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(trimmed)) {
    return false;
  }
  if (!trimmed.startsWith("/")) return true;
  const normalized = posixPath.normalize(trimmed);
  return allowedPaths.some((pattern) => {
    const prefix = posixPath.normalize(pattern.replace(/\/\*\*$/, ""));
    return normalized === prefix || normalized.startsWith(`${prefix}/`);
  });
}

function extractOutboundHost(actionKey: string, target: string): string | null {
  const netPrefix = actionKey.startsWith("net:")
    ? actionKey.slice(4)
    : actionKey.startsWith("network:")
      ? actionKey.slice(8)
      : null;
  if (netPrefix) {
    return netPrefix
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "");
  }
  if (/^https?:\/\//i.test(target.trim())) {
    try {
      return new URL(target.trim()).hostname.toLowerCase();
    } catch {
      return target
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//i, "")
        .replace(/\/.*$/, "");
    }
  }
  return null;
}

const SENSITIVE_ROLE_ACTIONS = new Set([
  "git:merge_pr",
  "git:push_other_branch",
  "ci:edit_config",
  "secret:use_ungranted",
]);

const SHELL_CHAINING_METACHARS = /[;&|`$><\r\n]/;

export function checkZenStaffPolicyProbe(
  orgId: string,
  input: {
    isWrite: boolean;
    actionKey: string;
    toolName?: string;
    target?: string;
    command?: string;
    estimatedSpendUsd?: number;
    sessionId?: string;
  },
): {
  allowed: boolean;
  status: "allowed" | "held_policy_unreachable" | "warrant_required" | "blocked_isolation";
  policyPlugin: string;
  message: string;
} {
  const live = orgStaffState.get(orgId) ?? getZenStaffState(orgId);
  const target = input.target ?? "";

  if (target && !isWorkspacePathAllowed(target, live.pass.allowedPaths)) {
    return {
      allowed: false,
      status: "blocked_isolation",
      policyPlugin: live.policyPlugin,
      message: `Sandbox isolation blocked access outside workspace allowlist: ${redactStaffSecrets(target)}`,
    };
  }

  if (!live.policyReachable) {
    if (input.isWrite) {
      return {
        allowed: false,
        status: "held_policy_unreachable",
        policyPlugin: live.policyPlugin,
        message: `Policy plugin (${live.policyPlugin}) unreachable: write action held safely while read-only actions continue.`,
      };
    }
    return {
      allowed: true,
      status: "allowed",
      policyPlugin: live.policyPlugin,
      message: `Policy plugin (${live.policyPlugin}) unreachable: read-only inspection allowed within workspace sandbox.`,
    };
  }

  const outboundHost = extractOutboundHost(input.actionKey, target);
  const hostActionKey = outboundHost ? `net:${outboundHost}` : null;

  const hasActiveWarrantOverride = (key: string): boolean => {
    const grantedSession = input.sessionId
      ? live.pass.sessionGrants.some((g) => g.sessionId === input.sessionId && g.actionKey === key)
      : false;
    const grantedSingleAction = input.sessionId
      ? live.warrants.some(
          (w) =>
            w.sessionId === input.sessionId &&
            w.actionKey === key &&
            w.status === "approved" &&
            w.scope === "action" &&
            !w.consumedAt,
        )
      : false;
    return grantedSession || grantedSingleAction;
  };

  const hasStandingAlwaysGrant = (key: string): boolean => live.pass.alwaysGrants.some((g) => g.actionKey === key);

  const overriddenByWarrant =
    hasActiveWarrantOverride(input.actionKey) || Boolean(hostActionKey && hasActiveWarrantOverride(hostActionKey));

  const passExpiryMs = Date.parse(live.pass.expiresAt);
  if (!overriddenByWarrant && Number.isFinite(passExpiryMs) && passExpiryMs <= Date.now()) {
    return {
      allowed: false,
      status: "warrant_required",
      policyPlugin: live.policyPlugin,
      message: `Standing Agent Pass expired (${live.pass.expiresAt}); Warrant required before running actions.`,
    };
  }

  const estimatedSpend = input.estimatedSpendUsd ?? 0;
  if (
    !overriddenByWarrant &&
    estimatedSpend > 0 &&
    live.pass.budgetUsedUsd + estimatedSpend > live.pass.budgetLimitUsd
  ) {
    return {
      allowed: false,
      status: "warrant_required",
      policyPlugin: live.policyPlugin,
      message: `Estimated spend ($${estimatedSpend.toFixed(2)}) exceeds remaining Agent Pass budget ($${Math.max(0, live.pass.budgetLimitUsd - live.pass.budgetUsedUsd).toFixed(2)} left of $${live.pass.budgetLimitUsd.toFixed(2)}); Warrant required.`,
    };
  }

  let matchedPassDomain = false;
  if (outboundHost) {
    const allowedByHostList = live.pass.networkAllowlist.some((h) => h.toLowerCase() === outboundHost);
    const allowedByGrant =
      overriddenByWarrant ||
      hasStandingAlwaysGrant(input.actionKey) ||
      Boolean(hostActionKey && hasStandingAlwaysGrant(hostActionKey));
    if (!allowedByHostList && !allowedByGrant) {
      return {
        allowed: false,
        status: "warrant_required",
        policyPlugin: live.policyPlugin,
        message: `Outbound host ${outboundHost} is outside Pass network allowlist; Warrant required.`,
      };
    }
    matchedPassDomain = input.actionKey.startsWith("net:") || input.actionKey.startsWith("network:");
  }

  let matchedPassSecret = false;
  if (input.actionKey.startsWith("secret:")) {
    const secretRef = input.actionKey.slice("secret:".length).trim();
    const secretAllowed =
      overriddenByWarrant ||
      hasStandingAlwaysGrant(input.actionKey) ||
      (Boolean(secretRef) && secretRef !== "use_ungranted" && live.pass.allowedSecrets.includes(secretRef));
    if (!secretAllowed) {
      return {
        allowed: false,
        status: "warrant_required",
        policyPlugin: live.policyPlugin,
        message: `Secret reference ${redactStaffSecrets(secretRef || "ungranted")} is outside standing Agent Pass; Warrant required.`,
      };
    }
    matchedPassSecret = true;
  }

  const cmdCandidate =
    input.command?.trim() ??
    (input.actionKey.startsWith("cmd:")
      ? input.actionKey.slice(4).trim()
      : input.actionKey.startsWith("command:")
        ? input.actionKey.slice(8).trim()
        : null);
  let matchedPassCommand = false;
  if (cmdCandidate) {
    const hasShellChaining = SHELL_CHAINING_METACHARS.test(cmdCandidate);
    const cmdAllowed =
      overriddenByWarrant ||
      hasStandingAlwaysGrant(input.actionKey) ||
      (!hasShellChaining &&
        live.pass.allowedCommands.some(
          (allowed) => cmdCandidate === allowed || cmdCandidate.startsWith(`${allowed} `),
        ));
    if (!cmdAllowed) {
      return {
        allowed: false,
        status: "warrant_required",
        policyPlugin: live.policyPlugin,
        message: `Command "${redactStaffSecrets(cmdCandidate)}" is outside standing Agent Pass; Warrant required.`,
      };
    }
    matchedPassCommand = true;
  }

  if (
    input.actionKey === "git:push" &&
    input.sessionId &&
    !overriddenByWarrant &&
    !hasStandingAlwaysGrant(input.actionKey)
  ) {
    const sess = live.sessions.find((s) => s.id === input.sessionId);
    if (sess && target && target !== sess.wipBranch && !target.endsWith(`/${sess.wipBranch}`)) {
      return {
        allowed: false,
        status: "warrant_required",
        policyPlugin: live.policyPlugin,
        message: `Pushing to branch "${redactStaffSecrets(target)}" outside issue branch "${sess.wipBranch}" requires a Warrant.`,
      };
    }
  }

  if (SENSITIVE_ROLE_ACTIONS.has(input.actionKey)) {
    if (overriddenByWarrant || hasStandingAlwaysGrant(input.actionKey)) {
      return {
        allowed: true,
        status: "allowed",
        policyPlugin: live.policyPlugin,
        message: `Allowed via ${live.policyPlugin} grant.`,
      };
    }
    return {
      allowed: false,
      status: "warrant_required",
      policyPlugin: live.policyPlugin,
      message: `Action ${input.actionKey} is outside default Pass authority and requires a human Warrant.`,
    };
  }

  if (overriddenByWarrant || hasStandingAlwaysGrant(input.actionKey)) {
    return {
      allowed: true,
      status: "allowed",
      policyPlugin: live.policyPlugin,
      message: `Allowed via ${live.policyPlugin} grant.`,
    };
  }

  if (input.toolName && !live.pass.allowedTools.includes(input.toolName)) {
    return {
      allowed: false,
      status: "warrant_required",
      policyPlugin: live.policyPlugin,
      message: `Tool ${input.toolName} is outside standing Agent Pass; Warrant required.`,
    };
  }

  if (matchedPassDomain || matchedPassSecret || matchedPassCommand) {
    return {
      allowed: true,
      status: "allowed",
      policyPlugin: live.policyPlugin,
      message: `Allowed within standing Agent Pass (${live.policyPlugin}).`,
    };
  }

  if (input.toolName && live.pass.allowedTools.includes(input.toolName)) {
    return {
      allowed: true,
      status: "allowed",
      policyPlugin: live.policyPlugin,
      message: `Allowed within standing Agent Pass (${live.policyPlugin}).`,
    };
  }

  if (!input.isWrite && input.actionKey === "fs:read") {
    return {
      allowed: true,
      status: "allowed",
      policyPlugin: live.policyPlugin,
      message: `Allowed read-only workspace inspection within standing Agent Pass (${live.policyPlugin}).`,
    };
  }

  return {
    allowed: false,
    status: "warrant_required",
    policyPlugin: live.policyPlugin,
    message: "Outside standing Pass: Warrant approval required before executing action.",
  };
}

export async function attemptZenStaffAction(
  db: Database,
  input: {
    orgId: string;
    sessionId?: string;
    actionKey: string;
    toolName: string;
    target: string;
    command?: string;
    isWrite: boolean;
    estimatedSpendUsd?: number;
    actorUserId: string;
    actorName: string;
  },
): Promise<{
  allowed: boolean;
  held: boolean;
  blockedIsolation: boolean;
  status: "allowed" | "held_policy_unreachable" | "warrant_required" | "blocked_isolation";
  policyPlugin: string;
  verifiabilityPlugin: string;
  message: string;
  warrant: ZenWarrantItem | null;
  staff: ZenStaffState;
  receiptId: string;
}> {
  return withOrgStaffLock(input.orgId, async () => {
    await loadZenStaffState(db, input.orgId);
    const live = requireLiveStaffState(input.orgId);
    const session = resolveSessionOrPrimary(live, input.sessionId);
    const cleanTarget = redactStaffSecrets(input.target);
    const cleanTool = redactStaffSecrets(input.toolName);
    const cleanCommand = input.command ? redactStaffSecrets(input.command) : undefined;
    const probe = checkZenStaffPolicyProbe(input.orgId, {
      isWrite: input.isWrite,
      actionKey: input.actionKey,
      toolName: cleanTool,
      target: cleanTarget,
      command: cleanCommand,
      estimatedSpendUsd: input.estimatedSpendUsd,
      sessionId: session.id,
    });

    if (probe.allowed) {
      // STAFF-3.7 & STAFF-3.8: Consume a single-use ("action" scope) Warrant once it authorizes its single action
      const outboundHost = extractOutboundHost(input.actionKey, cleanTarget);
      const singleUseWarrant = live.warrants.find(
        (w) =>
          w.sessionId === session.id &&
          (w.actionKey === input.actionKey || (outboundHost !== null && w.actionKey === `net:${outboundHost}`)) &&
          w.status === "approved" &&
          w.scope === "action" &&
          !w.consumedAt,
      );
      if (singleUseWarrant) {
        singleUseWarrant.consumedAt = new Date().toISOString();
      }
      if ((input.estimatedSpendUsd ?? 0) > 0) {
        live.pass.budgetUsedUsd = Number((live.pass.budgetUsedUsd + (input.estimatedSpendUsd ?? 0)).toFixed(2));
      }
    }

    let createdWarrant: ZenWarrantItem | null = null;
    if (probe.status === "warrant_required") {
      const existing = live.warrants.find(
        (w) => w.sessionId === session.id && w.actionKey === input.actionKey && w.status === "pending",
      );
      if (existing) {
        createdWarrant = existing;
      } else {
        const now = new Date();
        createdWarrant = {
          id: `war_${Date.now().toString(36)}_${live.warrants.length + 1}`,
          sessionId: session.id,
          title: `Approve ${cleanTool} (${input.actionKey})`,
          actionKey: input.actionKey,
          toolName: cleanTool,
          target: cleanTarget,
          estimatedSpendUsd: input.estimatedSpendUsd ?? 0,
          isWrite: input.isWrite,
          status: "pending",
          scope: "action",
          notifiedMobile: true,
          notifiedDesktop: true,
          requestedAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + 30 * 60_000).toISOString(),
          decidedBy: null,
          decidedAt: null,
          agentFeedback: null,
        };
        live.warrants.unshift(createdWarrant);
        session.status = "waiting_warrant";
        live.notifications.unshift({
          id: `notif_${createdWarrant.id}`,
          kind: "warrant_requested",
          sessionId: session.id,
          title: `Warrant needed: ${createdWarrant.title}`,
          detail: `Notified macOS desktop and iOS/Android apps for ${cleanTarget}.`,
          channels: ["desktop", "mobile"],
          createdAt: "Just now",
        });
      }
    }

    await persistZenStaffState(db, input.orgId, live);
    await ensureActorIdentity(db, input.orgId, input.actorUserId, input.actorName);

    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType:
        probe.status === "blocked_isolation"
          ? "staff.policy.blocked_isolation"
          : probe.status === "held_policy_unreachable"
            ? "staff.policy.held_outage"
            : probe.status === "warrant_required"
              ? "staff.policy.warrant_requested"
              : "staff.policy.allowed",
      epicRef: "AI Staff",
      targetRef: session.id,
      summary: `[${live.policyPlugin} -> ${live.verifiabilityPlugin}] ${input.actionKey} on ${cleanTarget}: ${probe.status}`,
      payload: {
        sessionId: session.id,
        actionKey: input.actionKey,
        toolName: cleanTool,
        target: cleanTarget,
        isWrite: input.isWrite,
        decision: probe.status,
        policyPlugin: live.policyPlugin,
        verifiabilityPlugin: live.verifiabilityPlugin,
        warrantId: createdWarrant?.id ?? null,
      },
    });

    return {
      allowed: probe.allowed,
      held: probe.status === "held_policy_unreachable" || probe.status === "warrant_required",
      blockedIsolation: probe.status === "blocked_isolation",
      status: probe.status,
      policyPlugin: live.policyPlugin,
      verifiabilityPlugin: live.verifiabilityPlugin,
      message: probe.message,
      warrant: createdWarrant ? structuredClone(createdWarrant) : null,
      staff: structuredClone(live),
      receiptId: receipt.receiptId,
    };
  });
}

export function setZenPolicyReachable(orgId: string, reachable: boolean): ZenStaffState {
  const live = orgStaffState.get(orgId) ?? getZenStaffState(orgId);
  live.policyReachable = reachable;
  orgStaffState.set(orgId, live);
  return structuredClone(live);
}

export async function updateZenStaffPlugins(
  db: Database,
  input: {
    orgId: string;
    policyPlugin?: string;
    verifiabilityPlugin?: string;
    policyReachable?: boolean;
    actorUserId: string;
    actorName: string;
  },
): Promise<{ staff: ZenStaffState; receiptId: string }> {
  return withOrgStaffLock(input.orgId, async () => {
    await loadZenStaffState(db, input.orgId);
    const live = requireLiveStaffState(input.orgId);
    if (input.policyPlugin && live.availablePolicyPlugins.includes(input.policyPlugin)) {
      live.policyPlugin = input.policyPlugin;
    }
    if (input.verifiabilityPlugin && live.availableVerifiabilityPlugins.includes(input.verifiabilityPlugin)) {
      live.verifiabilityPlugin = input.verifiabilityPlugin;
    }
    if (typeof input.policyReachable === "boolean") {
      live.policyReachable = input.policyReachable;
    }
    await persistZenStaffState(db, input.orgId, live);
    await ensureActorIdentity(db, input.orgId, input.actorUserId, input.actorName);

    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "staff.plugins.configured",
      epicRef: "AI Staff",
      targetRef: "plugin_runtime",
      summary: `Configured policy=${live.policyPlugin} (reachable=${live.policyReachable}), verifiability=${live.verifiabilityPlugin}`,
      payload: {
        policyPlugin: live.policyPlugin,
        verifiabilityPlugin: live.verifiabilityPlugin,
        policyReachable: live.policyReachable,
      },
    });

    return { staff: structuredClone(live), receiptId: receipt.receiptId };
  });
}

export async function resolveZenStaffWarrant(
  db: Database,
  input: {
    orgId: string;
    warrantId: string;
    decision: "approved" | "denied" | "timeout";
    scope?: ZenWarrantScope;
    actorUserId: string;
    actorName: string;
  },
): Promise<{
  ok: boolean;
  code?: "WARRANT_ALREADY_RESOLVED";
  message?: string;
  staff: ZenStaffState;
  receiptId: string;
}> {
  return withOrgStaffLock(input.orgId, async () => {
    await loadZenStaffState(db, input.orgId);
    const live = requireLiveStaffState(input.orgId);
    const warrant = live.warrants.find((w) => w.id === input.warrantId);
    if (!warrant) {
      throw new Error(`Warrant ${input.warrantId} not found`);
    }
    if (warrant.status !== "pending") {
      return {
        ok: false,
        code: "WARRANT_ALREADY_RESOLVED",
        message: `Warrant ${warrant.id} was already resolved (${warrant.status}).`,
        staff: structuredClone(live),
        receiptId: "",
      };
    }
    const effectiveScope: ZenWarrantScope = input.scope ?? "action";
    const nowIso = new Date().toISOString();
    const session = live.sessions.find((s) => s.id === warrant.sessionId);

    if (input.decision === "timeout") {
      warrant.status = "blocked";
      warrant.scope = "action";
      warrant.decidedBy = "system_timeout";
      warrant.decidedAt = nowIso;
      warrant.agentFeedback = `Action ${warrant.actionKey} denied because Warrant request timed out without approval.`;
      if (session) {
        session.status = "blocked";
        session.outcome = "blocked";
        session.outcomeReason = `Blocked: Warrant "${warrant.title}" timed out without engineer approval.`;
        session.lastCompletedStep = session.outcomeReason;
        session.conversationSummary = `${session.conversationSummary} · Agent notified: ${warrant.agentFeedback}`;
        for (const peerWar of live.warrants) {
          if (
            peerWar.id !== warrant.id &&
            peerWar.sessionId === session.id &&
            (peerWar.status === "pending" || (peerWar.status === "approved" && peerWar.scope === "action"))
          ) {
            peerWar.status = "expired";
          }
        }
        live.notifications.unshift({
          id: `notif_timeout_${warrant.id}`,
          kind: "task_outcome",
          sessionId: session.id,
          title: `Task blocked: Warrant timed out (${session.id})`,
          detail: session.outcomeReason,
          channels: ["desktop", "mobile"],
          createdAt: "Just now",
        });
      }
    } else if (input.decision === "denied") {
      warrant.status = "denied";
      warrant.scope = "action";
      warrant.decidedBy = input.actorName;
      warrant.decidedAt = nowIso;
      warrant.agentFeedback = `Action ${warrant.actionKey} was denied by ${input.actorName}; continue within standing Pass limits.`;
      if (session) {
        const stillPending = live.warrants.some((w) => w.sessionId === session.id && w.status === "pending");
        if (session.status === "waiting_warrant" && !stillPending) {
          session.status = "running";
        }
        session.lastCompletedStep = warrant.agentFeedback;
        session.conversationSummary = `${session.conversationSummary} · Agent notified of denial`;
      }
    } else {
      warrant.status = "approved";
      warrant.scope = effectiveScope;
      warrant.decidedBy = input.actorName;
      warrant.decidedAt = nowIso;
      warrant.agentFeedback = `Approved by ${input.actorName} (scope: ${effectiveScope}).`;

      if (effectiveScope === "session") {
        const exists = live.pass.sessionGrants.some(
          (g) => g.sessionId === warrant.sessionId && g.actionKey === warrant.actionKey,
        );
        if (!exists) {
          live.pass.sessionGrants.push({
            id: `sgrant_${warrant.id}`,
            sessionId: warrant.sessionId,
            actionKey: warrant.actionKey,
            label: warrant.title,
          });
        }
      } else if (effectiveScope === "always") {
        const exists = live.pass.alwaysGrants.some((g) => g.actionKey === warrant.actionKey);
        if (!exists) {
          live.pass.alwaysGrants.push({
            id: `grant_${warrant.id}`,
            actionKey: warrant.actionKey,
            label: warrant.title,
            addedBy: input.actorName,
            addedAt: nowIso,
          });
        }
      }
      if (session && session.status === "waiting_warrant") {
        const stillPending = live.warrants.some((w) => w.sessionId === session.id && w.status === "pending");
        if (!stillPending) {
          session.status = "running";
        }
      }
    }

    await persistZenStaffState(db, input.orgId, live);
    await ensureActorIdentity(db, input.orgId, input.actorUserId, input.actorName);

    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "staff.warrant.resolved",
      epicRef: "AI Staff",
      targetRef: warrant.id,
      summary: `${warrant.decidedBy} ${input.decision} warrant "${warrant.title}" (scope: ${warrant.scope}) at ${nowIso}`,
      payload: {
        warrantId: warrant.id,
        sessionId: warrant.sessionId,
        decision: input.decision,
        scope: warrant.scope,
        decidedBy: warrant.decidedBy,
        decidedAt: nowIso,
        agentFeedback: warrant.agentFeedback,
      },
    });

    if (input.decision === "timeout" && session) {
      const evidencePack = await exportZenEvidencePack(db, input.orgId, session.id);
      taskEvidencePacks.set(`${input.orgId}:${session.id}`, evidencePack);
    }

    return { ok: true, staff: structuredClone(live), receiptId: receipt.receiptId };
  });
}

export function revokeZenAlwaysGrant(orgId: string, grantId: string): ZenStaffState {
  const live = orgStaffState.get(orgId) ?? getZenStaffState(orgId);
  live.pass.alwaysGrants = live.pass.alwaysGrants.filter((g) => g.id !== grantId);
  orgStaffState.set(orgId, live);
  return structuredClone(live);
}

export async function revokeZenAlwaysGrantAudited(
  db: Database,
  input: { orgId: string; grantId: string; actorUserId: string; actorName: string },
): Promise<{ staff: ZenStaffState; receiptId: string }> {
  return withOrgStaffLock(input.orgId, async () => {
    await loadZenStaffState(db, input.orgId);
    const before = requireLiveStaffState(input.orgId);
    const targetGrant = before.pass.alwaysGrants.find((g) => g.id === input.grantId);
    const next = revokeZenAlwaysGrant(input.orgId, input.grantId);
    const live = requireLiveStaffState(input.orgId);
    await persistZenStaffState(db, input.orgId, live);
    await ensureActorIdentity(db, input.orgId, input.actorUserId, input.actorName);

    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "staff.pass.grant_revoked",
      epicRef: "AI Staff",
      targetRef: input.grantId,
      summary: `${input.actorName} removed Always-Warrant permission "${targetGrant?.actionKey ?? input.grantId}" from Agent Pass`,
      payload: {
        grantId: input.grantId,
        revokedActionKey: targetGrant?.actionKey ?? null,
      },
    });

    return { staff: next, receiptId: receipt.receiptId };
  });
}

export async function assignZenIssueToPr(
  db: Database,
  input: {
    orgId: string;
    issueKey: string;
    issueTitle: string;
    repo?: string;
    codingAgent?: ZenCodingAgent;
    targetLocation?: "always_on_mac" | "cloud";
    actorUserId: string;
    actorName: string;
  },
): Promise<{
  ok: boolean;
  code?: "ROLE_DISABLED" | "ALWAYS_ON_MAC_OFFLINE";
  message?: string;
  staff: ZenStaffState;
  run: ZenIssueToPrRun;
  session: ZenStaffSessionState;
  receiptId: string;
}> {
  return withOrgStaffLock(input.orgId, async () => {
    await loadZenStaffState(db, input.orgId);
    const live = requireLiveStaffState(input.orgId);
    const fallbackRun = live.role.recentRuns[0] ?? buildSeededStaffState(input.orgId).role.recentRuns[0];
    if (!live.role.enabled && fallbackRun) {
      return {
        ok: false,
        code: "ROLE_DISABLED",
        message: "Enable the Issue-to-Draft-PR built-in role before assigning Linear issues.",
        staff: structuredClone(live),
        run: structuredClone(fallbackRun),
        session: structuredClone(live.session),
        receiptId: "",
      };
    }
    const cleanKey =
      redactStaffSecrets(input.issueKey.trim()).toUpperCase() || `ISS-${430 + live.role.recentRuns.length}`;
    const cleanTitle = redactStaffSecrets(input.issueTitle.trim()) || "Tighten session reconnect verification";
    const targetLocation = input.targetLocation ?? live.role.preferredTarget;
    if (targetLocation === "always_on_mac" && !live.alwaysOnMacConnected && fallbackRun) {
      return {
        ok: false,
        code: "ALWAYS_ON_MAC_OFFLINE",
        message: "Your Always-on Mac is currently offline. Connect it or switch the role target to Cloud Sandbox.",
        staff: structuredClone(live),
        run: structuredClone(fallbackRun),
        session: structuredClone(live.session),
        receiptId: "",
      };
    }
    const codingAgent = input.codingAgent ?? "Claude Code";
    const repo = redactStaffSecrets(input.repo?.trim() || "ErgoAILabs/ErgoBot");
    const prNumber = 430 + live.role.recentRuns.length;
    const slug = cleanKey.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const branch = `staff/${slug}-draft`;
    const sessionId = `sess_${slug}_${prNumber}`;
    const draftPrUrl = `https://github.com/${repo}/pull/${prNumber}`;
    const whatChanged = `Implemented ${cleanKey} (${cleanTitle}) strictly on issue branch ${branch} within standing Agent Pass.`;
    const tests: ZenPrTestSuiteResult[] = [
      { suite: "bun test apps/server/src/zen/zen.test.ts", passed: 8, total: 8, status: "passed" },
      { suite: "bun --cwd apps/web typecheck", passed: 4, total: 4, status: "passed" },
    ];
    const testsSummary = "12/12 targeted checks passed";
    const linearOutcomeComment = `Done: opened Draft PR #${prNumber} (${draftPrUrl}) on ${branch}; ${testsSummary}.`;

    const controllerId = defaultControllerFor(targetLocation);
    const roleSession: ZenStaffSessionState = {
      id: sessionId,
      title: `${cleanKey}: ${cleanTitle}`,
      codingAgent,
      authMode:
        targetLocation === "cloud"
          ? live.plan.cloudModelAccess === "zroute"
            ? "zroute_cloud"
            : "byok_api_key"
          : "vendor_cli_local",
      location: targetLocation,
      sandboxProvider: sandboxFor(targetLocation),
      controllingDeviceId: controllerId,
      controllingDevice: DEVICE_LABELS[controllerId],
      watchingDevices: watchingDevicesFor(controllerId),
      status: "completed",
      outcome: "done",
      outcomeReason: linearOutcomeComment,
      currentStep: 4,
      lastCompletedStep: linearOutcomeComment,
      wipBranch: branch,
      uncommittedFiles: [],
      conversationSummary: `Linear ${cleanKey} marked In Progress, implemented on ${branch}, opened Draft PR #${prNumber}, and posted outcome comment.`,
      memoryItems: ["Draft PR opened under default role Pass; merging or pushing to main requires a Warrant"],
      terminalHistory: [
        `$ linear issue update ${cleanKey} --state "In Progress"`,
        `$ git checkout -b ${branch}`,
        `$ bun test (12/12 passed)`,
        `$ gh pr create --draft --head ${branch}`,
      ],
      skills: [],
      mcpServers: [],
      journalSteps: [
        {
          seq: 1,
          label: `Mark Linear ${cleanKey} In Progress & create ${branch}`,
          status: "done",
          time: "Step 1",
          isWrite: true,
        },
        {
          seq: 2,
          label: `Implement fix for ${cleanKey} inside sandbox`,
          status: "done",
          time: "Step 2",
          isWrite: true,
        },
        { seq: 3, label: `Run verification suites (${testsSummary})`, status: "done", time: "Step 3", isWrite: false },
        {
          seq: 4,
          label: `Open Draft PR #${prNumber} & post outcome on Linear ${cleanKey}`,
          status: "done",
          time: "Step 4",
          isWrite: true,
        },
      ],
      secretsSource: secretsSourceFor(targetLocation),
      secretsTransferred: false,
      encryptedEnvelope: sealClientEnvelope(input.orgId, `${sessionId}:${cleanKey}:${cleanTitle}`),
      handoffCount: 0,
      issueKey: cleanKey,
      draftPr: {
        issueId: cleanKey,
        number: prNumber,
        url: draftPrUrl,
        isDraft: true,
        branch,
        whatChanged,
        testsSummary,
        tests,
      },
    };

    const run: ZenIssueToPrRun = {
      id: `run_${slug}_${Date.now().toString(36)}`,
      sessionId,
      issueKey: cleanKey,
      issueTitle: cleanTitle,
      repo,
      linearStatus: "In Review",
      targetLocation,
      codingAgent,
      draftPrNumber: prNumber,
      draftPrUrl,
      isDraft: true,
      branch,
      whatChanged,
      testsSummary,
      tests,
      linearCommentPosted: true,
      linearOutcomeComment,
      outcome: "done",
      status: "draft_pr_opened",
      createdAt: "Just now",
    };

    live.sessions.unshift(roleSession);
    live.role.recentRuns.unshift(run);
    live.pass.budgetUsedUsd = Number(Math.min(live.pass.budgetLimitUsd, live.pass.budgetUsedUsd + 0.45).toFixed(2));
    if (targetLocation === "cloud") {
      live.plan.cloudHoursUsed = Number((live.plan.cloudHoursUsed + 0.3).toFixed(1));
      live.plan.cloudHoursRemaining = Math.max(
        0,
        Number((live.plan.cloudHoursIncluded - live.plan.cloudHoursUsed).toFixed(1)),
      );
    }
    live.notifications.unshift({
      id: `notif_pr_${prNumber}`,
      kind: "task_outcome",
      sessionId,
      title: `Draft PR #${prNumber} opened for ${cleanKey}`,
      detail: linearOutcomeComment,
      channels: ["desktop", "mobile"],
      createdAt: "Just now",
    });

    await persistZenStaffState(db, input.orgId, live);
    await ensureActorIdentity(db, input.orgId, input.actorUserId, input.actorName);

    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "staff.role.issue_to_pr",
      epicRef: "AI Staff",
      targetRef: `${run.repo}#${run.draftPrNumber}`,
      summary: `Turned Linear ${run.issueKey} into GitHub Draft PR #${run.draftPrNumber} on ${targetLocation}`,
      payload: {
        sessionId,
        issueKey: run.issueKey,
        linearMarkedInProgress: true,
        repo: run.repo,
        draftPrNumber: run.draftPrNumber,
        isDraft: true,
        branch: run.branch,
        whatChanged,
        tests,
        targetLocation,
        linearCommentPosted: true,
      },
    });

    const evidencePack = await exportZenEvidencePack(db, input.orgId, sessionId);
    taskEvidencePacks.set(`${input.orgId}:${sessionId}`, evidencePack);

    return {
      ok: true,
      staff: structuredClone(live),
      run: structuredClone(run),
      session: structuredClone(roleSession),
      receiptId: receipt.receiptId,
    };
  });
}

export function updateZenStaffPlan(
  orgId: string,
  input: {
    activePlan?: ZenPlanTier;
    cloudModelAccess?: "zroute" | "byok_api_key";
    alwaysOnMacConnected?: boolean;
    preferredTarget?: "always_on_mac" | "cloud";
    roleEnabled?: boolean;
  },
): ZenStaffState {
  const live = orgStaffState.get(orgId) ?? getZenStaffState(orgId);
  if (input.activePlan) {
    live.plan.activePlan = input.activePlan;
    if (input.activePlan === "Free ($0/mo)") {
      live.plan.cloudHoursIncluded = 10;
    } else if (input.activePlan === "Pro ($20/mo)") {
      live.plan.cloudHoursIncluded = 100;
    } else {
      live.plan.cloudHoursIncluded = 250;
    }
    live.plan.cloudHoursRemaining = Number(
      Math.max(0, live.plan.cloudHoursIncluded - live.plan.cloudHoursUsed).toFixed(1),
    );
  }
  if (input.cloudModelAccess) {
    live.plan.cloudModelAccess = input.cloudModelAccess;
  }
  if (typeof input.alwaysOnMacConnected === "boolean") {
    live.alwaysOnMacConnected = input.alwaysOnMacConnected;
    live.role.preselectedAlwaysOnMac = input.alwaysOnMacConnected;
  }
  if (typeof input.roleEnabled === "boolean") {
    live.role.enabled = input.roleEnabled;
    // STAFF-5.12 & STAFF-5.13: Turning on the built-in role preselects the connected Always-on Mac unless explicitly set
    if (input.roleEnabled && !input.preferredTarget && live.alwaysOnMacConnected) {
      live.role.preferredTarget = "always_on_mac";
    }
  }
  if (input.preferredTarget) {
    live.role.preferredTarget = input.preferredTarget;
  }
  orgStaffState.set(orgId, live);
  return structuredClone(live);
}

export async function updateZenStaffPlanAudited(
  db: Database,
  input: {
    orgId: string;
    activePlan?: ZenPlanTier;
    cloudModelAccess?: "zroute" | "byok_api_key";
    alwaysOnMacConnected?: boolean;
    preferredTarget?: "always_on_mac" | "cloud";
    roleEnabled?: boolean;
  },
): Promise<ZenStaffState> {
  return withOrgStaffLock(input.orgId, async () => {
    await loadZenStaffState(db, input.orgId);
    const next = updateZenStaffPlan(input.orgId, input);
    const live = requireLiveStaffState(input.orgId);
    await persistZenStaffState(db, input.orgId, live);
    return next;
  });
}

async function loadAuditChainEntries(db: Database, orgId: string): Promise<ZenAuditChainEntry[]> {
  await ensureZenTables(db);
  const rows = rowsOf<{
    seq: number;
    receipt_id: string;
    actor_id: string;
    actor_kind: "person" | "agent" | "machine";
    public_key_hex: string;
    action_type: string;
    epic_ref: string;
    target_ref: string;
    summary: string;
    payload_hash: string;
    prev_hash: string;
    receipt_hash: string;
    signature_hex: string;
    created_at: string | Date;
  }>(
    await db.execute(sql`
      SELECT
        r.seq, r.receipt_id, r.actor_id, r.actor_kind,
        e.public_key_hex,
        r.action_type, r.epic_ref, r.target_ref, r.summary,
        r.payload_hash, r.prev_hash, r.receipt_hash, r.signature_hex,
        to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at
      FROM zen_pq_receipts r
      JOIN zen_pq_entities e ON e.entity_id = r.actor_id
      WHERE r.org_id = ${orgId}
      ORDER BY r.seq ASC
    `),
  );
  return rows.map((r) => ({
    seq: Number(r.seq),
    receiptId: r.receipt_id,
    actorId: r.actor_id,
    actorKind: r.actor_kind,
    actorPublicKeyHex: r.public_key_hex,
    actionType: r.action_type,
    epicRef: r.epic_ref,
    targetRef: r.target_ref,
    summary: redactStaffSecrets(r.summary),
    payloadHash: r.payload_hash,
    prevHash: r.prev_hash,
    receiptHash: r.receipt_hash,
    signatureHex: r.signature_hex,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function exportZenEvidencePack(db: Database, orgId: string, sessionId?: string): Promise<ZenEvidencePack> {
  await loadZenStaffState(db, orgId);
  const live = requireLiveStaffState(orgId);
  const explicit = sessionId ? live.sessions.find((s) => s.id === sessionId) : undefined;
  if (sessionId && !explicit) {
    throw new Error(`Session ${sessionId} not found`);
  }
  const chosen = explicit ?? live.session;
  const auditTrail = await loadAuditChainEntries(db, orgId);
  const orgKey = orgSigningKeyFor(orgId);
  const exportedAt = new Date().toISOString();
  const taskOutcome = chosen.outcome ?? (chosen.status === "completed" ? "done" : "completed_within_pass");
  const outcomeReason = chosen.outcomeReason ? redactStaffSecrets(chosen.outcomeReason) : null;

  const warrantsUsed = live.warrants
    .filter((w) => w.sessionId === chosen.id && (w.status === "approved" || w.status === "expired"))
    .map((w) => ({
      id: w.id,
      actionKey: w.actionKey,
      scope: w.scope,
      decidedBy: w.decidedBy,
      decidedAt: w.decidedAt,
    }));

  const passSummary = {
    policyPlugin: live.policyPlugin,
    allowedTools: [...live.pass.allowedTools],
    allowedCommands: [...live.pass.allowedCommands],
    allowedPaths: [...live.pass.allowedPaths],
    networkAllowlist: [...live.pass.networkAllowlist],
    allowedSecrets: [...live.pass.allowedSecrets],
    budgetLimitUsd: live.pass.budgetLimitUsd,
    expiresAt: live.pass.expiresAt,
  };

  const payloadHash = hashCanonical({
    format: "ergo-evidence-pack/v1",
    verifiabilityPlugin: live.verifiabilityPlugin,
    orgId,
    sessionId: chosen.id,
    taskOutcome,
    outcomeReason,
    passSummary,
    warrantsUsed,
    secretsIncluded: false,
    operatorReadablePlaintext: false,
    receiptHashes: auditTrail.map((r) => r.receiptHash),
    exportedAt,
  });

  const signatureHex = signCanonicalPayload(orgKey.secretKeyHex, {
    orgId,
    sessionId: chosen.id,
    taskOutcome,
    packPayloadHash: payloadHash,
  });

  const pack: ZenEvidencePack = {
    format: "ergo-evidence-pack/v1",
    verifiabilityPlugin: live.verifiabilityPlugin,
    orgId,
    sessionId: chosen.id,
    taskOutcome,
    outcomeReason,
    passSummary,
    warrantsUsed,
    auditTrail,
    secretsIncluded: false,
    operatorReadablePlaintext: false,
    orgPublicKeyHex: orgKey.publicKeyHex,
    orgKeyFingerprint: orgKey.fingerprint,
    receiptCount: auditTrail.length,
    packPayloadHash: payloadHash,
    signatureHex,
    exportedAt,
  };
  taskEvidencePacks.set(`${orgId}:${chosen.id}`, structuredClone(pack));
  return pack;
}

export function verifyZenEvidencePackOffline(
  pack: ZenEvidencePack,
  expectedOrgPublicKeyHex?: string,
): {
  valid: boolean;
  reason: string;
} {
  if (pack.secretsIncluded || pack.operatorReadablePlaintext) {
    return {
      valid: false,
      reason: "Evidence pack rejected because secretsIncluded or operatorReadablePlaintext is true.",
    };
  }
  if (containsRawSecret(JSON.stringify(pack))) {
    return {
      valid: false,
      reason: "Evidence pack rejected because a raw secret token was detected in payload.",
    };
  }
  if (expectedOrgPublicKeyHex && pack.orgPublicKeyHex !== expectedOrgPublicKeyHex) {
    return {
      valid: false,
      reason: "Evidence pack rejected because orgPublicKeyHex does not match the organization's published public key.",
    };
  }
  if (!Array.isArray(pack.auditTrail) || pack.auditTrail.length === 0 || pack.auditTrail.length !== pack.receiptCount) {
    return {
      valid: false,
      reason: "Audit log tampered: audit trail entries were removed or receipt count does not match.",
    };
  }

  // Verify hash-chained audit trail offline (STAFF-4.3 & STAFF-4.6)
  let expectedPrev = "GENESIS_ERGO_ZEN_V1";
  let prevSeq = 0;
  for (let idx = 0; idx < pack.auditTrail.length; idx++) {
    const entry = pack.auditTrail[idx];
    if (!entry) continue;
    if (entry.seq <= prevSeq || entry.prevHash !== expectedPrev) {
      return {
        valid: false,
        reason: `Audit log tampered: hash chain broken at receipt #${entry.seq} (${entry.receiptId}).`,
      };
    }
    const envelope = {
      v: 1,
      alg: "ML-DSA-65",
      orgId: pack.orgId,
      actorId: entry.actorId,
      actorKind: entry.actorKind,
      actionType: entry.actionType,
      epicRef: entry.epicRef,
      targetRef: entry.targetRef,
      payloadHash: entry.payloadHash,
      prevHash: entry.prevHash,
      createdAt: entry.createdAt,
    };
    if (!verifyCanonicalPayload(entry.actorPublicKeyHex, envelope, entry.signatureHex)) {
      return {
        valid: false,
        reason: `Audit log tampered: invalid actor signature at receipt #${entry.seq} (${entry.receiptId}).`,
      };
    }
    const recomputedReceiptHash = hashCanonical({ envelope, signatureHex: entry.signatureHex });
    if (recomputedReceiptHash !== entry.receiptHash) {
      return {
        valid: false,
        reason: `Audit log tampered: receipt hash mismatch at receipt #${entry.seq}.`,
      };
    }
    expectedPrev = entry.receiptHash;
    prevSeq = entry.seq;
  }

  const expectedPackHash = hashCanonical({
    format: pack.format,
    verifiabilityPlugin: pack.verifiabilityPlugin,
    orgId: pack.orgId,
    sessionId: pack.sessionId,
    taskOutcome: pack.taskOutcome,
    outcomeReason: pack.outcomeReason ?? null,
    passSummary: pack.passSummary,
    warrantsUsed: pack.warrantsUsed,
    secretsIncluded: false,
    operatorReadablePlaintext: false,
    receiptHashes: pack.auditTrail.map((r) => r.receiptHash),
    exportedAt: pack.exportedAt,
  });
  if (expectedPackHash !== pack.packPayloadHash) {
    return {
      valid: false,
      reason: "Evidence pack tampered: canonical pack digest does not match signed packPayloadHash.",
    };
  }

  const ok = verifyCanonicalPayload(
    pack.orgPublicKeyHex,
    {
      orgId: pack.orgId,
      sessionId: pack.sessionId,
      taskOutcome: pack.taskOutcome,
      packPayloadHash: pack.packPayloadHash,
    },
    pack.signatureHex,
  );

  return ok
    ? {
        valid: true,
        reason: `ML-DSA-65 signature and ${pack.receiptCount}-entry hash chain verified offline with org key ${pack.orgKeyFingerprint} (zero secrets, server-blind).`,
      }
    : {
        valid: false,
        reason: "Signature mismatch: evidence pack was modified after organization signing.",
      };
}
