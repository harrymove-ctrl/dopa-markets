import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { KeyWrapper } from "@agenteschat/adapters";
import { type Database, rowsOf, sql } from "@agenteschat/db";
import {
  buildClientSetupSnippets,
  type ClientSetupSnippet,
  type DiscoveredGatewayModel,
  type GatewayPreset,
  type GatewayStyle,
  maskApiKey,
  normalizeGatewayBaseUrl,
  probeLiveGatewayModels,
  ZROUTE_GATEWAY_PRESETS,
} from "./zroute-gateway-protocol";

export interface SealedEnvelope {
  wrappedDek: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

export type AccountHealthStatus = "healthy" | "auth_error";
export type AccountCapacityState = "ready" | "paused_rate_limit" | "manual_paused";
export type RoutingTierName = "default" | "fast" | "coding";

export interface RoutingSlotTarget {
  accountId: string;
  model: string;
}

export interface RoutingTierSpec {
  primary: RoutingSlotTarget | null;
  fallbacks: RoutingSlotTarget[];
}

export type GatewayRoutingTiers = Record<RoutingTierName, RoutingTierSpec>;

export interface GatewayAccountPublic {
  id: string;
  label: string;
  preset: string;
  style: GatewayStyle;
  baseURL: string;
  keyMask: string;
  defaultModel: string;
  discoveredModels: DiscoveredGatewayModel[];
  priority: number;
  enabled: boolean;
  source: "db" | "env";
  status: AccountHealthStatus;
  statusDetail: string | null;
  capacity: AccountCapacityState;
  cooldownRemainingSec: number;
  totalTurns: number;
  totalFailovers: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  lastLatencyMs: number | null;
  lastModel: string | null;
  lastError: string | null;
}

export interface ResolvedPoolAccount {
  id: string;
  orgId: string;
  source: "db" | "env";
  label: string;
  preset: string;
  style: GatewayStyle;
  baseURL: string;
  apiKey: string;
  keyMask: string;
  defaultModel: string;
  discoveredModels: DiscoveredGatewayModel[];
  priority: number;
  enabled: boolean;
  lastAuthError: string | null;
  proxyPausedUntilMs: number | null;
  lastLatencyMs: number | null;
  lastModel: string | null;
  totalTurns: number;
  totalFailovers: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  lastError: string | null;
}

export interface GatewayStats {
  totalLiveTurns: number;
  totalFailovers: number;
  lastModel: string | null;
  lastLatencyMs: number | null;
  lastTurnAt: string | null;
  lastError: string | null;
}

export interface GatewayPublicView {
  live: boolean;
  source: "org_credential" | "env" | "demo";
  preset: string;
  style: GatewayStyle;
  baseURL: string;
  hasKey: boolean;
  keyMask: string;
  defaultModel: string;
  fastModel: string;
  fallbackModels: string[];
  discoveredModels: DiscoveredGatewayModel[];
  enabled: boolean;
  updatedAt: string | null;
  stats: GatewayStats;
  presets: readonly GatewayPreset[];
  accounts: GatewayAccountPublic[];
  routing: GatewayRoutingTiers;
  setupSnippets: ClientSetupSnippet[];
  canMintGeminiFree: boolean;
}

const MAX_FALLBACKS = 5;
const gatewayTablesReady = new WeakSet<object>();
export const decryptedAccountKeyCache = new Map<string, { apiKey: string; stamp: string }>();
export const discoveredModelCache = new Map<string, { fetchedAt: number; models: DiscoveredGatewayModel[] }>();

const envAccountRuntime = new Map<
  string,
  {
    lastAuthError: string | null;
    proxyPausedUntilMs: number | null;
    totalTurns: number;
    totalFailovers: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    lastLatencyMs: number | null;
    lastModel: string | null;
    lastError: string | null;
    discoveredModels: DiscoveredGatewayModel[];
  }
>();

const orgGatewayStats = new Map<string, GatewayStats>();

export function allowPrivateGatewayHosts(): boolean {
  return process.env.MODEL_ENDPOINTS_PRIVATE === "true" || process.env.NODE_ENV === "test";
}

export function getOrgStats(orgId: string): GatewayStats {
  let entry = orgGatewayStats.get(orgId);
  if (!entry) {
    entry = {
      totalLiveTurns: 0,
      totalFailovers: 0,
      lastModel: null,
      lastLatencyMs: null,
      lastTurnAt: null,
      lastError: null,
    };
    orgGatewayStats.set(orgId, entry);
  }
  return entry;
}

export function clearPoolRuntimeCaches(orgId: string): void {
  for (const k of decryptedAccountKeyCache.keys()) {
    if (k.startsWith(`${orgId}:`)) decryptedAccountKeyCache.delete(k);
  }
  for (const k of envAccountRuntime.keys()) {
    if (k.startsWith(`${orgId}:`)) envAccountRuntime.delete(k);
  }
}

export function parseJsonArray<T>(raw: string | null | undefined, fallback: T[]): T[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function normalizeStyle(raw: string | undefined): GatewayStyle {
  if (raw === "anthropic" || raw === "gemini") return raw;
  return "openai";
}

export function emptyRoutingTiers(): GatewayRoutingTiers {
  return {
    default: { primary: null, fallbacks: [] },
    fast: { primary: null, fallbacks: [] },
    coding: { primary: null, fallbacks: [] },
  };
}

export function normalizeRoutingTiers(raw: unknown): GatewayRoutingTiers {
  const empty = emptyRoutingTiers();
  if (!raw || typeof raw !== "object") return empty;
  const obj = raw as Record<string, unknown>;
  for (const tierName of ["default", "fast", "coding"] as const) {
    const entry = obj[tierName];
    if (!entry || typeof entry !== "object") continue;
    const tObj = entry as Record<string, unknown>;
    const p = tObj.primary as Record<string, unknown> | null | undefined;
    const primary =
      p && typeof p.accountId === "string" && p.accountId.trim()
        ? { accountId: p.accountId.trim(), model: typeof p.model === "string" ? p.model.trim() : "" }
        : null;
    const fbsRaw = Array.isArray(tObj.fallbacks) ? tObj.fallbacks : [];
    const fallbacks: RoutingSlotTarget[] = [];
    for (const item of fbsRaw) {
      if (!item || typeof item !== "object") continue;
      const fObj = item as Record<string, unknown>;
      if (typeof fObj.accountId === "string" && fObj.accountId.trim()) {
        fallbacks.push({
          accountId: fObj.accountId.trim(),
          model: typeof fObj.model === "string" ? fObj.model.trim() : "",
        });
      }
      if (fallbacks.length >= MAX_FALLBACKS) break;
    }
    empty[tierName] = { primary, fallbacks };
  }
  return empty;
}

export async function ensureZenGatewayTables(db: Database): Promise<void> {
  if (gatewayTablesReady.has(db)) return;
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS zen_live_gateway (
      org_id TEXT PRIMARY KEY,
      preset TEXT NOT NULL DEFAULT 'zroute-prod',
      style TEXT NOT NULL DEFAULT 'openai',
      base_url TEXT NOT NULL,
      sealed_key_json TEXT NOT NULL,
      key_mask TEXT NOT NULL,
      default_model TEXT NOT NULL DEFAULT '',
      fast_model TEXT NOT NULL DEFAULT '',
      fallback_models_json TEXT NOT NULL DEFAULT '[]',
      discovered_models_json TEXT NOT NULL DEFAULT '[]',
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS zen_gateway_accounts (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      label TEXT NOT NULL,
      preset TEXT NOT NULL DEFAULT 'zroute-prod',
      style TEXT NOT NULL DEFAULT 'openai',
      base_url TEXT NOT NULL,
      sealed_key_json TEXT NOT NULL,
      key_mask TEXT NOT NULL,
      default_model TEXT NOT NULL DEFAULT '',
      discovered_models_json TEXT NOT NULL DEFAULT '[]',
      priority INT NOT NULL DEFAULT 100,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      last_auth_error TEXT,
      proxy_paused_until TIMESTAMPTZ,
      total_turns INT NOT NULL DEFAULT 0,
      total_failovers INT NOT NULL DEFAULT 0,
      total_input_tokens INT NOT NULL DEFAULT 0,
      total_output_tokens INT NOT NULL DEFAULT 0,
      last_latency_ms INT,
      last_model TEXT,
      last_error TEXT,
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS zen_gateway_routing (
      org_id TEXT PRIMARY KEY,
      tiers_json TEXT NOT NULL DEFAULT '{}',
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  gatewayTablesReady.add(db);
}

export async function sealGatewayKey(wrapper: KeyWrapper, aadContext: string, apiKey: string): Promise<string> {
  const dek = randomBytes(32);
  try {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", dek, iv);
    cipher.setAAD(Buffer.from(aadContext, "utf8"));
    const encrypted = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    const wrappedDek = await wrapper.wrap(dek, aadContext);
    const envelope: SealedEnvelope = {
      wrappedDek,
      iv: iv.toString("base64"),
      tag: tag.toString("base64"),
      ciphertext: encrypted.toString("base64"),
    };
    return JSON.stringify(envelope);
  } finally {
    dek.fill(0);
  }
}

export async function openGatewayKey(
  wrapper: KeyWrapper,
  aadContext: string,
  sealedJson: string,
): Promise<string | null> {
  try {
    const env = JSON.parse(sealedJson) as SealedEnvelope;
    const dek = Buffer.from(await wrapper.unwrap(env.wrappedDek, aadContext));
    try {
      const decipher = createDecipheriv("aes-256-gcm", dek, Buffer.from(env.iv, "base64"));
      decipher.setAAD(Buffer.from(aadContext, "utf8"));
      decipher.setAuthTag(Buffer.from(env.tag, "base64"));
      return Buffer.concat([decipher.update(Buffer.from(env.ciphertext, "base64")), decipher.final()]).toString("utf8");
    } finally {
      dek.fill(0);
    }
  } catch {
    return null;
  }
}

export function resolveEnvPoolAccounts(orgId: string): ResolvedPoolAccount[] {
  const envSpecs: Array<{
    key: string | undefined;
    preset: string;
    label: string;
    style: GatewayStyle;
    baseURL: string;
    defaultModel: string;
    priority: number;
  }> = [
    {
      key: process.env.ZROUTE_API_KEY,
      preset: "zroute-prod",
      label: "ZRoute Env",
      style: process.env.ZROUTE_STYLE === "anthropic" ? "anthropic" : "openai",
      baseURL: process.env.ZROUTE_API_BASE_URL || "https://api.zroute.ai/openai",
      defaultModel: process.env.ZROUTE_MODEL || "",
      priority: 500,
    },
    {
      key: process.env.OPENROUTER_API_KEY,
      preset: "openrouter",
      label: "OpenRouter Env",
      style: "openai",
      baseURL: "https://openrouter.ai/api/v1",
      defaultModel: process.env.OPENROUTER_MODEL || "anthropic/claude-sonnet-4",
      priority: 510,
    },
    {
      key: process.env.OPENAI_API_KEY,
      preset: "openai",
      label: "OpenAI Env",
      style: "openai",
      baseURL: "https://api.openai.com/v1",
      defaultModel: process.env.OPENAI_MODEL || "gpt-4o-mini",
      priority: 520,
    },
    {
      key: process.env.ANTHROPIC_API_KEY,
      preset: "anthropic",
      label: "Anthropic Env",
      style: "anthropic",
      baseURL: "https://api.anthropic.com",
      defaultModel: process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5",
      priority: 530,
    },
    {
      key: process.env.GEMINI_API_KEY,
      preset: "gemini",
      label: "Gemini Env",
      style: "gemini",
      baseURL: "https://generativelanguage.googleapis.com",
      defaultModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
      priority: 540,
    },
    {
      key: process.env.DEEPSEEK_API_KEY,
      preset: "deepseek",
      label: "DeepSeek Env",
      style: "openai",
      baseURL: "https://api.deepseek.com",
      defaultModel: process.env.DEEPSEEK_MODEL || "deepseek-chat",
      priority: 550,
    },
    {
      key: process.env.GROQ_API_KEY,
      preset: "groq",
      label: "Groq Env",
      style: "openai",
      baseURL: "https://api.groq.com/openai/v1",
      defaultModel: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      priority: 560,
    },
    {
      key: process.env.CEREBRAS_API_KEY,
      preset: "cerebras",
      label: "Cerebras Env",
      style: "openai",
      baseURL: "https://api.cerebras.ai/v1",
      defaultModel: process.env.CEREBRAS_MODEL || "llama-3.3-70b",
      priority: 570,
    },
    {
      key: process.env.XAI_API_KEY,
      preset: "xai",
      label: "xAI Grok Env",
      style: "openai",
      baseURL: "https://api.x.ai/v1",
      defaultModel: process.env.XAI_MODEL || "grok-3-mini",
      priority: 580,
    },
  ];

  const out: ResolvedPoolAccount[] = [];
  for (const spec of envSpecs) {
    const raw = spec.key?.trim();
    if (!raw) continue;
    const baseURL = normalizeGatewayBaseUrl(spec.baseURL, allowPrivateGatewayHosts());
    const id = `env_${spec.preset}`;
    const rt = envAccountRuntime.get(`${orgId}:${id}`);
    const cachedModels = discoveredModelCache.get(`${orgId}:${baseURL}`)?.models ?? [];
    out.push({
      id,
      orgId,
      source: "env",
      label: spec.label,
      preset: spec.preset,
      style: spec.style,
      baseURL,
      apiKey: raw,
      keyMask: maskApiKey(raw),
      defaultModel: spec.defaultModel,
      discoveredModels: rt?.discoveredModels.length ? rt.discoveredModels : cachedModels,
      priority: spec.priority,
      enabled: true,
      lastAuthError: rt?.lastAuthError ?? null,
      proxyPausedUntilMs: rt?.proxyPausedUntilMs ?? null,
      lastLatencyMs: rt?.lastLatencyMs ?? null,
      lastModel: rt?.lastModel ?? null,
      totalTurns: rt?.totalTurns ?? 0,
      totalFailovers: rt?.totalFailovers ?? 0,
      totalInputTokens: rt?.totalInputTokens ?? 0,
      totalOutputTokens: rt?.totalOutputTokens ?? 0,
      lastError: rt?.lastError ?? null,
    });
  }
  return out;
}

export function toPublicAccountView(acct: ResolvedPoolAccount, nowMs = Date.now()): GatewayAccountPublic {
  const status: AccountHealthStatus = acct.lastAuthError ? "auth_error" : "healthy";
  let capacity: AccountCapacityState = "ready";
  let cooldownRemainingSec = 0;
  if (!acct.enabled) {
    capacity = "manual_paused";
  } else if (acct.proxyPausedUntilMs && acct.proxyPausedUntilMs > nowMs) {
    capacity = "paused_rate_limit";
    cooldownRemainingSec = Math.max(1, Math.ceil((acct.proxyPausedUntilMs - nowMs) / 1000));
  }
  return {
    id: acct.id,
    label: acct.label,
    preset: acct.preset,
    style: acct.style,
    baseURL: acct.baseURL,
    keyMask: acct.keyMask,
    defaultModel: acct.defaultModel,
    discoveredModels: acct.discoveredModels,
    priority: acct.priority,
    enabled: acct.enabled,
    source: acct.source,
    status,
    statusDetail: acct.lastAuthError,
    capacity,
    cooldownRemainingSec,
    totalTurns: acct.totalTurns,
    totalFailovers: acct.totalFailovers,
    totalInputTokens: acct.totalInputTokens,
    totalOutputTokens: acct.totalOutputTokens,
    lastLatencyMs: acct.lastLatencyMs,
    lastModel: acct.lastModel,
    lastError: acct.lastError,
  };
}

export function isAccountEligible(acct: ResolvedPoolAccount, nowMs = Date.now()): boolean {
  if (!acct.enabled) return false;
  if (acct.lastAuthError) return false;
  if (acct.proxyPausedUntilMs && acct.proxyPausedUntilMs > nowMs) return false;
  return true;
}

interface AccountRow {
  id: string;
  org_id: string;
  label: string;
  preset: string;
  style: string;
  base_url: string;
  sealed_key_json: string;
  key_mask: string;
  default_model: string;
  discovered_models_json: string;
  priority: number;
  enabled: boolean;
  last_auth_error: string | null;
  proxy_paused_until: string | Date | null;
  total_turns: number;
  total_failovers: number;
  total_input_tokens: number;
  total_output_tokens: number;
  last_latency_ms: number | null;
  last_model: string | null;
  last_error: string | null;
  updated_at: string | Date;
}

async function resolveKeyForRow(row: AccountRow, keyWrapper: KeyWrapper | undefined): Promise<string | null> {
  const stamp = row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at);
  const cacheKey = `${row.org_id}:${row.id}`;
  const cached = decryptedAccountKeyCache.get(cacheKey);
  if (cached && cached.stamp === stamp) return cached.apiKey;
  if (!keyWrapper) return null;

  const aadAccount = `zen-gateway-account:${row.org_id}:${row.id}`;
  const aadOrg = `zen-live-gateway:${row.org_id}`;
  const opened =
    (await openGatewayKey(keyWrapper, aadAccount, row.sealed_key_json)) ??
    (await openGatewayKey(keyWrapper, aadOrg, row.sealed_key_json));
  if (opened) decryptedAccountKeyCache.set(cacheKey, { apiKey: opened, stamp });
  return opened;
}

export async function listPoolAccounts(
  db: Database,
  orgId: string,
  keyWrapper?: KeyWrapper,
): Promise<ResolvedPoolAccount[]> {
  await ensureZenGatewayTables(db);
  const rows = rowsOf<AccountRow>(
    await db.execute(sql`
      SELECT id, org_id, label, preset, style, base_url, sealed_key_json, key_mask,
             default_model, discovered_models_json, priority, enabled, last_auth_error,
             proxy_paused_until, total_turns, total_failovers, total_input_tokens,
             total_output_tokens, last_latency_ms, last_model, last_error, updated_at
      FROM zen_gateway_accounts
      WHERE org_id = ${orgId}
      ORDER BY priority ASC, created_at ASC
    `),
  );

  const dbAccounts: ResolvedPoolAccount[] = [];
  for (const r of rows) {
    const apiKey = (await resolveKeyForRow(r, keyWrapper)) ?? "";
    const pausedAt = r.proxy_paused_until ? new Date(r.proxy_paused_until).getTime() : null;
    dbAccounts.push({
      id: r.id,
      orgId: r.org_id,
      source: "db",
      label: r.label,
      preset: r.preset,
      style: normalizeStyle(r.style),
      baseURL: r.base_url,
      apiKey,
      keyMask: r.key_mask,
      defaultModel: r.default_model,
      discoveredModels: parseJsonArray<DiscoveredGatewayModel>(r.discovered_models_json, []),
      priority: Number(r.priority) || 100,
      enabled: Boolean(r.enabled),
      lastAuthError: r.last_auth_error || null,
      proxyPausedUntilMs: pausedAt && Number.isFinite(pausedAt) ? pausedAt : null,
      lastLatencyMs: r.last_latency_ms !== null && r.last_latency_ms !== undefined ? Number(r.last_latency_ms) : null,
      lastModel: r.last_model || null,
      totalTurns: Number(r.total_turns) || 0,
      totalFailovers: Number(r.total_failovers) || 0,
      totalInputTokens: Number(r.total_input_tokens) || 0,
      totalOutputTokens: Number(r.total_output_tokens) || 0,
      lastError: r.last_error || null,
    });
  }

  return [...dbAccounts, ...resolveEnvPoolAccounts(orgId)];
}

export async function getOrgRoutingTiers(db: Database, orgId: string): Promise<GatewayRoutingTiers> {
  await ensureZenGatewayTables(db);
  const rows = rowsOf<{ tiers_json: string }>(
    await db.execute(sql`SELECT tiers_json FROM zen_gateway_routing WHERE org_id = ${orgId} LIMIT 1`),
  );
  if (!rows[0]) return emptyRoutingTiers();
  try {
    return normalizeRoutingTiers(JSON.parse(rows[0].tiers_json));
  } catch {
    return emptyRoutingTiers();
  }
}

export async function saveOrgRoutingTiers(
  db: Database,
  orgId: string,
  tiersInput: unknown,
  updatedBy = "",
): Promise<GatewayRoutingTiers> {
  await ensureZenGatewayTables(db);
  const normalized = normalizeRoutingTiers(tiersInput);
  await db.execute(sql`
    INSERT INTO zen_gateway_routing (org_id, tiers_json, updated_by, updated_at)
    VALUES (${orgId}, ${JSON.stringify(normalized)}, ${updatedBy}, NOW())
    ON CONFLICT (org_id) DO UPDATE SET
      tiers_json = EXCLUDED.tiers_json,
      updated_by = EXCLUDED.updated_by,
      updated_at = NOW()
  `);
  return normalized;
}

export async function upsertPoolAccount(
  db: Database,
  keyWrapper: KeyWrapper,
  input: {
    orgId: string;
    accountId?: string;
    label?: string;
    preset?: string;
    style: GatewayStyle;
    baseURL: string;
    apiKey?: string;
    defaultModel?: string;
    discoveredModels?: DiscoveredGatewayModel[];
    priority?: number;
    enabled?: boolean;
    updatedBy?: string;
    allowPrivate?: boolean;
    httpFetch?: typeof fetch;
  },
): Promise<ResolvedPoolAccount[]> {
  await ensureZenGatewayTables(db);
  const baseURL = normalizeGatewayBaseUrl(input.baseURL, Boolean(input.allowPrivate) || allowPrivateGatewayHosts());
  const accountId = input.accountId?.trim() || `acc_${Date.now().toString(36)}_${randomBytes(3).toString("hex")}`;
  const preset = input.preset?.trim() || "custom-openai";
  const presetMeta = ZROUTE_GATEWAY_PRESETS.find((p) => p.id === preset);
  const label = input.label?.trim() || presetMeta?.label || preset;

  const existing = rowsOf<AccountRow>(
    await db.execute(sql`
      SELECT id, org_id, label, preset, style, base_url, sealed_key_json, key_mask,
             default_model, discovered_models_json, priority, enabled, last_auth_error,
             proxy_paused_until, total_turns, total_failovers, total_input_tokens,
             total_output_tokens, last_latency_ms, last_model, last_error, updated_at
      FROM zen_gateway_accounts WHERE id = ${accountId} AND org_id = ${input.orgId} LIMIT 1
    `),
  )[0];

  const trimmedKey = input.apiKey?.trim() ?? "";
  let sealedKeyJson = existing?.sealed_key_json ?? "";
  let keyMask = existing?.key_mask ?? "";

  if (trimmedKey) {
    sealedKeyJson = await sealGatewayKey(keyWrapper, `zen-gateway-account:${input.orgId}:${accountId}`, trimmedKey);
    keyMask = maskApiKey(trimmedKey);
  } else if (!sealedKeyJson) {
    throw new Error("API key is required when creating a pool account");
  }

  let discovered =
    input.discoveredModels ?? parseJsonArray<DiscoveredGatewayModel>(existing?.discovered_models_json, []);
  const keyToProbe = trimmedKey || (existing ? await resolveKeyForRow(existing, keyWrapper) : null);
  if (discovered.length === 0 && keyToProbe) {
    const probed = await probeLiveGatewayModels({
      baseURL,
      style: input.style,
      preset,
      apiKey: keyToProbe,
      allowPrivate: Boolean(input.allowPrivate) || allowPrivateGatewayHosts(),
      httpFetch: input.httpFetch,
    });
    if (probed.ok && probed.models.length > 0) {
      discovered = probed.models;
    }
  }

  const defaultModel = input.defaultModel?.trim() || discovered[0]?.id || existing?.default_model || "";
  const priority = input.priority ?? (existing ? Number(existing.priority) : 100);
  const enabled = input.enabled ?? true;

  await db.execute(sql`
    INSERT INTO zen_gateway_accounts (
      id, org_id, label, preset, style, base_url, sealed_key_json, key_mask,
      default_model, discovered_models_json, priority, enabled,
      last_auth_error, proxy_paused_until, updated_by, updated_at
    ) VALUES (
      ${accountId}, ${input.orgId}, ${label}, ${preset}, ${input.style}, ${baseURL},
      ${sealedKeyJson}, ${keyMask}, ${defaultModel}, ${JSON.stringify(discovered)},
      ${priority}, ${enabled}, NULL, NULL, ${input.updatedBy ?? ""}, NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
      label = EXCLUDED.label,
      preset = EXCLUDED.preset,
      style = EXCLUDED.style,
      base_url = EXCLUDED.base_url,
      sealed_key_json = EXCLUDED.sealed_key_json,
      key_mask = EXCLUDED.key_mask,
      default_model = EXCLUDED.default_model,
      discovered_models_json = EXCLUDED.discovered_models_json,
      priority = EXCLUDED.priority,
      enabled = EXCLUDED.enabled,
      last_auth_error = NULL,
      proxy_paused_until = NULL,
      updated_by = EXCLUDED.updated_by,
      updated_at = NOW()
  `);

  decryptedAccountKeyCache.delete(`${input.orgId}:${accountId}`);
  discoveredModelCache.set(`${input.orgId}:${baseURL}`, { fetchedAt: Date.now(), models: discovered });
  return listPoolAccounts(db, input.orgId, keyWrapper);
}

export async function updatePoolAccountState(
  db: Database,
  orgId: string,
  accountId: string,
  patch: { enabled?: boolean; clearAuthError?: boolean; clearCooldown?: boolean },
): Promise<void> {
  await ensureZenGatewayTables(db);
  if (typeof patch.enabled === "boolean") {
    await db.execute(sql`
      UPDATE zen_gateway_accounts
      SET enabled = ${patch.enabled}, updated_at = NOW()
      WHERE id = ${accountId} AND org_id = ${orgId}
    `);
  }
  if (patch.clearAuthError) {
    await db.execute(sql`
      UPDATE zen_gateway_accounts
      SET last_auth_error = NULL, last_error = NULL, updated_at = NOW()
      WHERE id = ${accountId} AND org_id = ${orgId}
    `);
  }
  if (patch.clearCooldown) {
    await db.execute(sql`
      UPDATE zen_gateway_accounts
      SET proxy_paused_until = NULL, updated_at = NOW()
      WHERE id = ${accountId} AND org_id = ${orgId}
    `);
  }
}

export async function deletePoolAccount(db: Database, orgId: string, accountId: string): Promise<void> {
  await ensureZenGatewayTables(db);
  await db.execute(sql`DELETE FROM zen_gateway_accounts WHERE id = ${accountId} AND org_id = ${orgId}`);
  decryptedAccountKeyCache.delete(`${orgId}:${accountId}`);
}

export async function syncPoolAccountModels(
  db: Database,
  orgId: string,
  accountId: string,
  keyWrapper?: KeyWrapper,
  httpFetch?: typeof fetch,
): Promise<{ ok: boolean; models: DiscoveredGatewayModel[]; error?: string }> {
  const accounts = await listPoolAccounts(db, orgId, keyWrapper);
  const target = accounts.find((a) => a.id === accountId);
  if (!target || !target.apiKey) {
    return { ok: false, models: [], error: "Account not found or key unavailable" };
  }
  const probed = await probeLiveGatewayModels({
    baseURL: target.baseURL,
    style: target.style,
    preset: target.preset,
    apiKey: target.apiKey,
    allowPrivate: allowPrivateGatewayHosts(),
    httpFetch,
  });
  if (!probed.ok) {
    if (probed.status === 401 || probed.status === 403) {
      await recordAccountFailure(db, target, `HTTP ${probed.status}: ${probed.error ?? "Auth error"}`, "auth");
    } else {
      await recordAccountFailure(db, target, probed.error ?? `HTTP ${probed.status}`, "transient");
    }
    return { ok: false, models: [], error: probed.error };
  }

  if (target.source === "db") {
    const nextDefault = target.defaultModel || probed.models[0]?.id || "";
    await db.execute(sql`
      UPDATE zen_gateway_accounts
      SET discovered_models_json = ${JSON.stringify(probed.models)},
          default_model = ${nextDefault},
          last_auth_error = NULL,
          last_error = NULL,
          updated_at = NOW()
      WHERE id = ${target.id} AND org_id = ${orgId}
    `);
    if (target.id === `acc_primary_${orgId}`) {
      await db.execute(sql`
        UPDATE zen_live_gateway
        SET discovered_models_json = ${JSON.stringify(probed.models)},
            default_model = COALESCE(NULLIF(default_model, ''), ${nextDefault}),
            updated_at = NOW()
        WHERE org_id = ${orgId}
      `);
    }
  } else {
    const prev = envAccountRuntime.get(`${orgId}:${target.id}`) ?? {
      lastAuthError: null,
      proxyPausedUntilMs: null,
      totalTurns: 0,
      totalFailovers: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      lastLatencyMs: null,
      lastModel: null,
      lastError: null,
      discoveredModels: [],
    };
    prev.discoveredModels = probed.models;
    prev.lastAuthError = null;
    prev.lastError = null;
    envAccountRuntime.set(`${orgId}:${target.id}`, prev);
  }
  discoveredModelCache.set(`${orgId}:${target.baseURL}`, { fetchedAt: Date.now(), models: probed.models });
  return { ok: true, models: probed.models };
}

export async function recordAccountFailure(
  db: Database,
  acct: ResolvedPoolAccount,
  message: string,
  kind: "auth" | "rate_limit" | "transient",
  retryAfterSec = 60,
): Promise<void> {
  const pausedUntil = kind === "rate_limit" ? new Date(Date.now() + Math.max(retryAfterSec, 5) * 1000) : null;
  if (acct.source === "db") {
    if (kind === "auth") {
      await db.execute(sql`
        UPDATE zen_gateway_accounts
        SET last_auth_error = ${message.slice(0, 240)}, last_error = ${message.slice(0, 240)}, updated_at = NOW()
        WHERE id = ${acct.id} AND org_id = ${acct.orgId}
      `);
    } else if (kind === "rate_limit" && pausedUntil) {
      await db.execute(sql`
        UPDATE zen_gateway_accounts
        SET proxy_paused_until = ${pausedUntil.toISOString()}, last_error = ${message.slice(0, 240)}, updated_at = NOW()
        WHERE id = ${acct.id} AND org_id = ${acct.orgId}
      `);
    } else {
      await db.execute(sql`
        UPDATE zen_gateway_accounts
        SET last_error = ${message.slice(0, 240)}, updated_at = NOW()
        WHERE id = ${acct.id} AND org_id = ${acct.orgId}
      `);
    }
    return;
  }

  const key = `${acct.orgId}:${acct.id}`;
  const rt = envAccountRuntime.get(key) ?? {
    lastAuthError: null,
    proxyPausedUntilMs: null,
    totalTurns: 0,
    totalFailovers: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    lastLatencyMs: null,
    lastModel: null,
    lastError: null,
    discoveredModels: acct.discoveredModels,
  };
  if (kind === "auth") rt.lastAuthError = message.slice(0, 240);
  if (kind === "rate_limit" && pausedUntil) rt.proxyPausedUntilMs = pausedUntil.getTime();
  rt.lastError = message.slice(0, 240);
  envAccountRuntime.set(key, rt);
}

export async function recordAccountSuccess(
  db: Database,
  acct: ResolvedPoolAccount,
  metrics: { model: string; latencyMs: number; failovers: number; inputTokens: number; outputTokens: number },
): Promise<void> {
  if (acct.source === "db") {
    await db.execute(sql`
      UPDATE zen_gateway_accounts
      SET total_turns = total_turns + 1,
          total_failovers = total_failovers + ${metrics.failovers},
          total_input_tokens = total_input_tokens + ${metrics.inputTokens},
          total_output_tokens = total_output_tokens + ${metrics.outputTokens},
          last_latency_ms = ${metrics.latencyMs},
          last_model = ${metrics.model},
          last_error = NULL,
          last_auth_error = NULL,
          proxy_paused_until = NULL,
          updated_at = NOW()
      WHERE id = ${acct.id} AND org_id = ${acct.orgId}
    `);
    return;
  }
  const key = `${acct.orgId}:${acct.id}`;
  const rt = envAccountRuntime.get(key) ?? {
    lastAuthError: null,
    proxyPausedUntilMs: null,
    totalTurns: 0,
    totalFailovers: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    lastLatencyMs: null,
    lastModel: null,
    lastError: null,
    discoveredModels: acct.discoveredModels,
  };
  rt.totalTurns += 1;
  rt.totalFailovers += metrics.failovers;
  rt.totalInputTokens += metrics.inputTokens;
  rt.totalOutputTokens += metrics.outputTokens;
  rt.lastLatencyMs = metrics.latencyMs;
  rt.lastModel = metrics.model;
  rt.lastError = null;
  rt.lastAuthError = null;
  rt.proxyPausedUntilMs = null;
  envAccountRuntime.set(key, rt);
}

export async function mintGeminiFreeAccount(
  db: Database,
  keyWrapper: KeyWrapper,
  orgId: string,
  updatedBy = "",
  httpFetch?: typeof fetch,
): Promise<{ ok: true; accountId: string; publicView: GatewayPublicView } | { ok: false; error: string }> {
  const masterKey = process.env.CREDITS_MASTER_KEY?.trim();
  if (!masterKey) {
    return { ok: false, error: "CREDITS_MASTER_KEY is not configured on this server." };
  }
  const baseURL = normalizeGatewayBaseUrl(
    process.env.CREDITS_BASE_URL?.trim() || "https://credits.manifest.build",
    allowPrivateGatewayHosts(),
  );
  const fetcher = httpFetch ?? fetch;
  const maxBudget = Number(process.env.CREDITS_GEMINI_FREE_MAX_BUDGET || "10") || 10;

  try {
    const res = await fetcher(`${baseURL}/key/generate`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${masterKey}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        models: ["gemini/*"],
        max_budget: maxBudget,
        key_alias: `gemini-free:${orgId}`,
        metadata: { source: "ergo-zen", orgId, updatedBy },
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const payload = (await res.json().catch(() => null)) as { key?: string; error?: unknown } | null;
    if (!res.ok || !payload?.key?.trim()) {
      return {
        ok: false,
        error: `Gemini Free key mint failed (HTTP ${res.status}): ${JSON.stringify(payload?.error ?? "no key returned")}`,
      };
    }
    const mintedKey = payload.key.trim();
    const accountId = `acc_gemini_free_${orgId.slice(0, 12)}`;
    await upsertPoolAccount(db, keyWrapper, {
      orgId,
      accountId,
      label: "Gemini Free (Auto-Minted)",
      preset: "gemini-free",
      style: "openai",
      baseURL,
      apiKey: mintedKey,
      priority: 90,
      enabled: true,
      updatedBy,
      allowPrivate: allowPrivateGatewayHosts(),
      httpFetch,
    });
    const publicView = await assembleGatewayPublicView(db, orgId, keyWrapper);
    return { ok: true, accountId, publicView };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function assembleGatewayPublicView(
  db: Database,
  orgId: string,
  keyWrapper?: KeyWrapper,
): Promise<GatewayPublicView> {
  await ensureZenGatewayTables(db);
  const [legacyRows, accounts, routing] = await Promise.all([
    rowsOf<{
      preset: string;
      style: string;
      base_url: string;
      key_mask: string;
      default_model: string;
      fast_model: string;
      fallback_models_json: string;
      discovered_models_json: string;
      enabled: boolean;
      updated_at: string | Date;
    }>(
      await db.execute(sql`
        SELECT preset, style, base_url, key_mask, default_model, fast_model,
               fallback_models_json, discovered_models_json, enabled, updated_at
        FROM zen_live_gateway
        WHERE org_id = ${orgId}
        LIMIT 1
      `),
    ),
    listPoolAccounts(db, orgId, keyWrapper),
    getOrgRoutingTiers(db, orgId),
  ]);

  const nowMs = Date.now();
  const publicAccounts = accounts.map((a) => toPublicAccountView(a, nowMs));
  const stats = { ...getOrgStats(orgId) };
  const row = legacyRows[0];
  const hasEligibleAccount = accounts.some((a) => isAccountEligible(a, nowMs) && a.apiKey.length > 0);
  const eligible = accounts.find((a) => isAccountEligible(a, nowMs) && a.apiKey.length > 0) ?? accounts[0];
  const canMintGeminiFree = Boolean(process.env.CREDITS_MASTER_KEY?.trim());

  if (row) {
    const baseURL = row.base_url;
    const style = normalizeStyle(row.style);
    const defaultModel = row.default_model;
    return {
      live: hasEligibleAccount,
      source: "org_credential",
      preset: row.preset,
      style,
      baseURL,
      hasKey: Boolean(row.key_mask),
      keyMask: row.key_mask,
      defaultModel,
      fastModel: row.fast_model,
      fallbackModels: parseJsonArray<string>(row.fallback_models_json, []),
      discoveredModels: parseJsonArray<DiscoveredGatewayModel>(row.discovered_models_json, []),
      enabled: Boolean(row.enabled),
      updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
      stats,
      presets: ZROUTE_GATEWAY_PRESETS,
      accounts: publicAccounts,
      routing,
      setupSnippets: buildClientSetupSnippets({
        baseURL,
        style,
        keyMask: row.key_mask,
        defaultModel,
        preset: row.preset,
      }),
      canMintGeminiFree,
    };
  }

  if (eligible) {
    return {
      live: isAccountEligible(eligible, nowMs) && eligible.apiKey.length > 0,
      source: eligible.source === "env" ? "env" : "org_credential",
      preset: eligible.preset,
      style: eligible.style,
      baseURL: eligible.baseURL,
      hasKey: Boolean(eligible.keyMask),
      keyMask: eligible.keyMask,
      defaultModel: eligible.defaultModel,
      fastModel: "",
      fallbackModels: [],
      discoveredModels: eligible.discoveredModels,
      enabled: eligible.enabled,
      updatedAt: null,
      stats,
      presets: ZROUTE_GATEWAY_PRESETS,
      accounts: publicAccounts,
      routing,
      setupSnippets: buildClientSetupSnippets({
        baseURL: eligible.baseURL,
        style: eligible.style,
        keyMask: eligible.keyMask,
        defaultModel: eligible.defaultModel,
        preset: eligible.preset,
      }),
      canMintGeminiFree,
    };
  }

  return {
    live: false,
    source: "demo",
    preset: "zroute-prod",
    style: "openai",
    baseURL: "https://api.zroute.ai/openai",
    hasKey: false,
    keyMask: "",
    defaultModel: "",
    fastModel: "",
    fallbackModels: [],
    discoveredModels: [],
    enabled: false,
    updatedAt: null,
    stats,
    presets: ZROUTE_GATEWAY_PRESETS,
    accounts: publicAccounts,
    routing,
    setupSnippets: buildClientSetupSnippets({
      baseURL: "https://api.zroute.ai/openai",
      style: "openai",
      defaultModel: "zroute/auto",
      preset: "zroute-prod",
    }),
    canMintGeminiFree,
  };
}
