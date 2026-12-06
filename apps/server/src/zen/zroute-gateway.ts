import type { KeyWrapper } from "@agenteschat/adapters";
import { type Database, rowsOf, sql } from "@agenteschat/db";
import type { ModelRequest, ModelResult, StreamOptions } from "@agenteschat/providers";
import {
  allowPrivateGatewayHosts,
  assembleGatewayPublicView,
  clearPoolRuntimeCaches,
  decryptedAccountKeyCache,
  deletePoolAccount,
  discoveredModelCache,
  ensureZenGatewayTables,
  type GatewayAccountPublic,
  type GatewayPublicView,
  type GatewayRoutingTiers,
  getOrgRoutingTiers,
  getOrgStats,
  isAccountEligible,
  listPoolAccounts,
  mintGeminiFreeAccount,
  normalizeStyle,
  parseJsonArray,
  type ResolvedPoolAccount,
  type RoutingTierName,
  recordAccountFailure,
  recordAccountSuccess,
  saveOrgRoutingTiers,
  sealGatewayKey,
  syncPoolAccountModels,
  updatePoolAccountState,
  upsertPoolAccount,
} from "./zroute-gateway-pool";
import {
  buildCandidateModels,
  type DiscoveredGatewayModel,
  extractCleanJson,
  type GatewayHttpError,
  type GatewayStyle,
  maskApiKey,
  normalizeGatewayBaseUrl,
  performGatewayAttempt,
  probeLiveGatewayModels,
} from "./zroute-gateway-protocol";

export {
  clearPoolRuntimeCaches,
  deletePoolAccount,
  type GatewayAccountPublic,
  type GatewayPublicView,
  type GatewayRoutingTiers,
  getOrgRoutingTiers,
  mintGeminiFreeAccount,
  type RoutingTierName,
  saveOrgRoutingTiers,
  syncPoolAccountModels,
  updatePoolAccountState,
  upsertPoolAccount,
};

export interface ResolvedLiveGateway {
  orgId: string;
  source: "org_credential" | "env";
  preset: string;
  style: GatewayStyle;
  baseURL: string;
  apiKey: string;
  keyMask: string;
  defaultModel: string;
  fastModel: string;
  fallbackModels: string[];
  discoveredModels: DiscoveredGatewayModel[];
  primaryAccount: ResolvedPoolAccount;
  pool: ResolvedPoolAccount[];
  routing: GatewayRoutingTiers;
}

export interface PlaygroundColumnRequest {
  label?: string;
  accountId?: string;
  model?: string;
}

export interface PlaygroundColumnResult {
  label: string;
  accountId: string;
  preset: string;
  model: string;
  ok: boolean;
  live: boolean;
  reply: string;
  ttftMs: number;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  failoverCount: number;
  error?: string;
}

const RETRYABLE_STATUSES = new Set([400, 404, 408, 429, 500, 502, 503, 504]);

export async function saveOrgLiveGateway(
  db: Database,
  keyWrapper: KeyWrapper,
  input: {
    orgId: string;
    preset?: string;
    style: GatewayStyle;
    baseURL: string;
    apiKey?: string;
    defaultModel?: string;
    fastModel?: string;
    fallbackModels?: string[];
    discoveredModels?: DiscoveredGatewayModel[];
    enabled?: boolean;
    updatedBy?: string;
    allowPrivate?: boolean;
    httpFetch?: typeof fetch;
  },
): Promise<GatewayPublicView> {
  await ensureZenGatewayTables(db);
  const baseURL = normalizeGatewayBaseUrl(input.baseURL, Boolean(input.allowPrivate) || allowPrivateGatewayHosts());
  const existing = rowsOf<{
    sealed_key_json: string;
    key_mask: string;
    discovered_models_json: string;
  }>(
    await db.execute(
      sql`SELECT sealed_key_json, key_mask, discovered_models_json FROM zen_live_gateway WHERE org_id = ${input.orgId} LIMIT 1`,
    ),
  )[0];

  const primaryAccountId = `acc_primary_${input.orgId}`;
  const trimmedKey = input.apiKey?.trim() ?? "";
  let effectiveApiKey = trimmedKey;
  let sealedKeyJson = existing?.sealed_key_json ?? "";
  let keyMask = existing?.key_mask ?? "";

  if (trimmedKey) {
    sealedKeyJson = await sealGatewayKey(keyWrapper, `zen-live-gateway:${input.orgId}`, trimmedKey);
    keyMask = maskApiKey(trimmedKey);
  } else if (!sealedKeyJson) {
    const existingPool = (await listPoolAccounts(db, input.orgId, keyWrapper)).filter((a) => a.apiKey.length > 0);
    const firstValid = existingPool[0];
    if (!firstValid) throw new Error("API key is required when no gateway key is saved yet");
    effectiveApiKey = firstValid.apiKey;
    sealedKeyJson = await sealGatewayKey(keyWrapper, `zen-live-gateway:${input.orgId}`, firstValid.apiKey);
    keyMask = firstValid.keyMask;
  }

  let discovered =
    input.discoveredModels ?? parseJsonArray<DiscoveredGatewayModel>(existing?.discovered_models_json, []);
  const keyToProbe = trimmedKey || null;
  if (discovered.length === 0 && keyToProbe) {
    const probed = await probeLiveGatewayModels({
      baseURL,
      style: input.style,
      preset: input.preset,
      apiKey: keyToProbe,
      allowPrivate: Boolean(input.allowPrivate) || allowPrivateGatewayHosts(),
      httpFetch: input.httpFetch,
    });
    if (probed.ok && probed.models.length > 0) {
      discovered = probed.models;
    }
  }

  const defaultModel = input.defaultModel?.trim() || discovered[0]?.id || "";
  const fastModel = input.fastModel?.trim() || "";
  const fallbackModels = (input.fallbackModels ?? []).map((s) => s.trim()).filter(Boolean);
  const enabled = input.enabled ?? true;
  const preset = input.preset?.trim() || "custom-openai";

  await db.execute(sql`
    INSERT INTO zen_live_gateway (
      org_id, preset, style, base_url, sealed_key_json, key_mask,
      default_model, fast_model, fallback_models_json, discovered_models_json,
      enabled, updated_by, updated_at
    ) VALUES (
      ${input.orgId}, ${preset}, ${input.style}, ${baseURL}, ${sealedKeyJson}, ${keyMask},
      ${defaultModel}, ${fastModel}, ${JSON.stringify(fallbackModels)}, ${JSON.stringify(discovered)},
      ${enabled}, ${input.updatedBy ?? ""}, NOW()
    )
    ON CONFLICT (org_id) DO UPDATE SET
      preset = EXCLUDED.preset,
      style = EXCLUDED.style,
      base_url = EXCLUDED.base_url,
      sealed_key_json = EXCLUDED.sealed_key_json,
      key_mask = EXCLUDED.key_mask,
      default_model = EXCLUDED.default_model,
      fast_model = EXCLUDED.fast_model,
      fallback_models_json = EXCLUDED.fallback_models_json,
      discovered_models_json = EXCLUDED.discovered_models_json,
      enabled = EXCLUDED.enabled,
      updated_by = EXCLUDED.updated_by,
      updated_at = NOW()
  `);

  await upsertPoolAccount(db, keyWrapper, {
    orgId: input.orgId,
    accountId: primaryAccountId,
    label: `Primary (${preset})`,
    preset,
    style: input.style,
    baseURL,
    apiKey: effectiveApiKey || undefined,
    defaultModel,
    discoveredModels: discovered,
    priority: 10,
    enabled,
    updatedBy: input.updatedBy,
    allowPrivate: input.allowPrivate,
    httpFetch: input.httpFetch,
  });

  discoveredModelCache.set(`${input.orgId}:${baseURL}`, { fetchedAt: Date.now(), models: discovered });
  return assembleGatewayPublicView(db, input.orgId, keyWrapper);
}

export async function clearOrgLiveGateway(db: Database, orgId: string): Promise<GatewayPublicView> {
  await ensureZenGatewayTables(db);
  await db.execute(sql`DELETE FROM zen_live_gateway WHERE org_id = ${orgId}`);
  await db.execute(sql`DELETE FROM zen_gateway_accounts WHERE org_id = ${orgId}`);
  await db.execute(sql`DELETE FROM zen_gateway_routing WHERE org_id = ${orgId}`);
  decryptedAccountKeyCache.delete(`${orgId}:acc_primary_${orgId}`);
  clearPoolRuntimeCaches(orgId);
  return assembleGatewayPublicView(db, orgId);
}

export async function getOrgLiveGatewayPublicView(
  db: Database,
  orgId: string,
  keyWrapper?: KeyWrapper,
): Promise<GatewayPublicView> {
  return assembleGatewayPublicView(db, orgId, keyWrapper);
}

export async function resolveActiveLiveGateway(
  db: Database,
  orgId: string,
  keyWrapper?: KeyWrapper,
): Promise<ResolvedLiveGateway | null> {
  const [pool, routing] = await Promise.all([listPoolAccounts(db, orgId, keyWrapper), getOrgRoutingTiers(db, orgId)]);
  const legacyRows = rowsOf<{
    preset: string;
    style: string;
    base_url: string;
    fast_model: string;
    fallback_models_json: string;
    enabled: boolean;
  }>(
    await db.execute(sql`
      SELECT preset, style, base_url, fast_model, fallback_models_json, enabled
      FROM zen_live_gateway WHERE org_id = ${orgId} LIMIT 1
    `),
  );

  const nowMs = Date.now();
  const eligible = pool.filter((a) => isAccountEligible(a, nowMs) && a.apiKey.length > 0);
  if (eligible.length === 0) return null;

  const primary = eligible[0]!;
  const legacy = legacyRows[0];
  return {
    orgId,
    source: primary.source === "env" ? "env" : "org_credential",
    preset: legacy?.preset || primary.preset,
    style: legacy ? normalizeStyle(legacy.style) : primary.style,
    baseURL: legacy?.base_url || primary.baseURL,
    apiKey: primary.apiKey,
    keyMask: primary.keyMask,
    defaultModel: primary.defaultModel,
    fastModel: legacy?.fast_model || "",
    fallbackModels: legacy ? parseJsonArray<string>(legacy.fallback_models_json, []) : [],
    discoveredModels: primary.discoveredModels,
    primaryAccount: primary,
    pool: eligible,
    routing,
  };
}

function buildOrderedPoolAttempts(
  gateway: ResolvedLiveGateway,
  request: ModelRequest,
  ctx?: { personaHandle?: string },
): Array<{ account: ResolvedPoolAccount; model: string }> {
  const nowMs = Date.now();
  const tierName: RoutingTierName = request.outputSchema ? "fast" : ctx?.personaHandle === "ada" ? "coding" : "default";
  const tierSpec = gateway.routing[tierName] ?? gateway.routing.default;

  const eligiblePool = [...gateway.pool]
    .filter((a) => isAccountEligible(a, nowMs) && a.apiKey.length > 0)
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      const latA = a.lastLatencyMs ?? 999_999;
      const latB = b.lastLatencyMs ?? 999_999;
      return latA - latB;
    });

  const byId = new Map(eligiblePool.map((a) => [a.id, a]));
  const attempts: Array<{ account: ResolvedPoolAccount; model: string }> = [];
  const seen = new Set<string>();
  const pushAttempt = (account: ResolvedPoolAccount | undefined, model: string | undefined) => {
    if (!account || !model) return;
    const cleanModel = model.trim();
    if (!cleanModel) return;
    const key = `${account.id}::${cleanModel}`;
    if (seen.has(key)) return;
    seen.add(key);
    attempts.push({ account, model: cleanModel });
  };

  if (tierSpec?.primary) {
    const targetAcct = byId.get(tierSpec.primary.accountId);
    if (targetAcct) {
      pushAttempt(targetAcct, tierSpec.primary.model || targetAcct.defaultModel || targetAcct.discoveredModels[0]?.id);
    }
  }
  for (const fb of tierSpec?.fallbacks ?? []) {
    const targetAcct = byId.get(fb.accountId);
    if (targetAcct) {
      pushAttempt(targetAcct, fb.model || targetAcct.defaultModel || targetAcct.discoveredModels[0]?.id);
    }
  }

  for (const acct of eligiblePool) {
    const modelsForAcct = buildCandidateModels({
      requestedModel: request.model,
      defaultModel: acct.defaultModel,
      fastModel: gateway.fastModel,
      fallbackModels: gateway.fallbackModels,
      discoveredModels: acct.discoveredModels,
      isStructuredOutput: Boolean(request.outputSchema),
      personaHandle: ctx?.personaHandle,
    });
    for (const m of modelsForAcct) {
      pushAttempt(acct, m);
    }
  }

  return attempts;
}

export async function streamThroughLiveGateway(
  gateway: ResolvedLiveGateway,
  request: ModelRequest,
  options: StreamOptions,
  ctx?: { personaHandle?: string; httpFetch?: typeof fetch; db?: Database },
): Promise<ModelResult & { latencyMs: number; ttftMs: number; failoverCount: number }> {
  const started = Date.now();
  const stats = getOrgStats(gateway.orgId);

  for (const acct of gateway.pool) {
    if (!acct.defaultModel && acct.discoveredModels.length === 0) {
      const cacheKey = `${gateway.orgId}:${acct.baseURL}`;
      const cached = discoveredModelCache.get(cacheKey);
      if (cached && Date.now() - cached.fetchedAt < 60_000) {
        acct.discoveredModels = cached.models;
      } else {
        const probed = await probeLiveGatewayModels({
          baseURL: acct.baseURL,
          style: acct.style,
          preset: acct.preset,
          apiKey: acct.apiKey,
          allowPrivate: allowPrivateGatewayHosts(),
          httpFetch: ctx?.httpFetch,
        });
        if (probed.ok) {
          acct.discoveredModels = probed.models;
          discoveredModelCache.set(cacheKey, { fetchedAt: Date.now(), models: probed.models });
        }
      }
    }
  }

  const attempts = buildOrderedPoolAttempts(gateway, request, ctx);
  if (attempts.length === 0) {
    const msg = "No eligible account or discovered model available in gateway pool";
    stats.lastError = msg;
    throw new Error(msg);
  }

  let failovers = 0;
  let lastErr: unknown;
  const excludedAccountIds = new Set<string>();

  for (let i = 0; i < attempts.length; i += 1) {
    const { account, model } = attempts[i]!;
    if (excludedAccountIds.has(account.id)) continue;
    let emittedInAttempt = false;

    try {
      const attemptResult = await performGatewayAttempt({
        baseURL: account.baseURL,
        style: account.style,
        preset: account.preset,
        apiKey: account.apiKey,
        model,
        request,
        allowPrivate: allowPrivateGatewayHosts(),
        httpFetch: ctx?.httpFetch,
        onDelta: (chunk) => {
          emittedInAttempt = true;
          options.onDelta(chunk);
        },
      });

      if (request.outputSchema && !attemptResult.content.some((b) => b.type === "tool_use")) {
        const cleanJson = extractCleanJson(attemptResult.text);
        if (!cleanJson) throw new Error(`Model ${model} returned non-JSON structured output`);
        attemptResult.text = cleanJson;
        attemptResult.content = [{ type: "text", text: cleanJson }];
      }

      const latencyMs = Date.now() - started;
      stats.totalLiveTurns += 1;
      stats.totalFailovers += failovers;
      stats.lastModel = attemptResult.model;
      stats.lastLatencyMs = latencyMs;
      stats.lastTurnAt = new Date().toISOString();
      stats.lastError = null;

      if (ctx?.db) {
        await recordAccountSuccess(ctx.db, account, {
          model: attemptResult.model,
          latencyMs,
          failovers,
          inputTokens: attemptResult.usage.inputTokens,
          outputTokens: attemptResult.usage.outputTokens,
        });
      }

      return {
        text: attemptResult.text,
        content: attemptResult.content,
        model: attemptResult.model,
        stopReason: attemptResult.stopReason,
        usage: attemptResult.usage,
        latencyMs,
        ttftMs: attemptResult.ttftMs,
        failoverCount: failovers,
      };
    } catch (err) {
      lastErr = err;
      const gErr = err as GatewayHttpError;
      const status = gErr?.status;
      const msg = err instanceof Error ? err.message : String(err);

      if (status === 401 || status === 403) {
        excludedAccountIds.add(account.id);
        if (ctx?.db) await recordAccountFailure(ctx.db, account, msg, "auth");
        if (!emittedInAttempt) {
          failovers += 1;
          continue;
        }
      } else if (status === 429) {
        const hasAnotherAccountRemaining = attempts.some(
          (cand, idx) => idx > i && cand.account.id !== account.id && !excludedAccountIds.has(cand.account.id),
        );
        const hasSameAccountRemaining = attempts.some((cand, idx) => idx > i && cand.account.id === account.id);
        if (hasAnotherAccountRemaining) {
          excludedAccountIds.add(account.id);
        }
        if (ctx?.db && (hasAnotherAccountRemaining || !hasSameAccountRemaining)) {
          await recordAccountFailure(ctx.db, account, msg, "rate_limit", gErr.retryAfterSec ?? 60);
        }
        if (!emittedInAttempt) {
          failovers += 1;
          continue;
        }
      } else if (!emittedInAttempt && (status === undefined || RETRYABLE_STATUSES.has(status))) {
        if (ctx?.db) await recordAccountFailure(ctx.db, account, msg, "transient");
        failovers += 1;
        continue;
      }
      break;
    }
  }

  stats.lastError = lastErr instanceof Error ? lastErr.message : String(lastErr);
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export async function runGatewayPlayground(
  db: Database,
  orgId: string,
  keyWrapper: KeyWrapper | undefined,
  input: {
    prompt: string;
    system?: string;
    columns?: PlaygroundColumnRequest[];
    httpFetch?: typeof fetch;
  },
): Promise<{ live: boolean; columns: PlaygroundColumnResult[] }> {
  const pool = await listPoolAccounts(db, orgId, keyWrapper);
  const nowMs = Date.now();
  const eligible = pool.filter((a) => isAccountEligible(a, nowMs) && a.apiKey.length > 0);
  const systemPrompt =
    input.system?.trim() || "You are comparing model speed and concise clarity inside CommandOSS Ergo ZEN.";

  if (eligible.length === 0) {
    const cols = (input.columns?.length ? input.columns : [{ label: "Column A" }, { label: "Column B" }]).slice(0, 3);
    return {
      live: false,
      columns: cols.map((col, idx) => ({
        label: col.label?.trim() || `Column ${idx + 1}`,
        accountId: col.accountId || "demo",
        preset: "demo-fallback",
        model: col.model?.trim() || "zroute-demo (offline fallback)",
        ok: true,
        live: false,
        reply: `Connect a ZRoute, OpenAI, Anthropic, or Gemini account in the pool above to benchmark live TTFT and token usage for "${input.prompt.slice(0, 60)}".`,
        ttftMs: 18 + idx * 9,
        latencyMs: 32 + idx * 14,
        inputTokens: 48,
        outputTokens: 28,
        failoverCount: 0,
      })),
    };
  }

  const targets: PlaygroundColumnRequest[] =
    input.columns && input.columns.length > 0
      ? input.columns.slice(0, 3)
      : eligible.slice(0, Math.min(3, Math.max(2, eligible.length))).map((a, idx) => ({
          label: a.label || `Column ${idx + 1}`,
          accountId: a.id,
          model: a.defaultModel || a.discoveredModels[0]?.id || "",
        }));

  const columns = await Promise.all(
    targets.map(async (col, idx): Promise<PlaygroundColumnResult> => {
      const acct =
        (col.accountId ? pool.find((a) => a.id === col.accountId) : undefined) ?? eligible[idx % eligible.length]!;
      const model = col.model?.trim() || acct.defaultModel || acct.discoveredModels[0]?.id || "gpt-4o-mini";
      const label = col.label?.trim() || acct.label;
      const started = Date.now();
      try {
        const res = await performGatewayAttempt({
          baseURL: acct.baseURL,
          style: acct.style,
          preset: acct.preset,
          apiKey: acct.apiKey,
          model,
          request: {
            model,
            system: systemPrompt,
            messages: [{ role: "user", content: input.prompt }],
            maxTokens: 512,
          },
          allowPrivate: allowPrivateGatewayHosts(),
          httpFetch: input.httpFetch,
          onDelta: () => {},
        });
        const latencyMs = Date.now() - started;
        await recordAccountSuccess(db, acct, {
          model: res.model,
          latencyMs,
          failovers: 0,
          inputTokens: res.usage.inputTokens,
          outputTokens: res.usage.outputTokens,
        });
        return {
          label,
          accountId: acct.id,
          preset: acct.preset,
          model: res.model,
          ok: true,
          live: true,
          reply: res.text.trim(),
          ttftMs: res.ttftMs,
          latencyMs,
          inputTokens: res.usage.inputTokens,
          outputTokens: res.usage.outputTokens,
          failoverCount: 0,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          label,
          accountId: acct.id,
          preset: acct.preset,
          model,
          ok: false,
          live: true,
          reply: "",
          ttftMs: 0,
          latencyMs: Date.now() - started,
          inputTokens: 0,
          outputTokens: 0,
          failoverCount: 0,
          error: msg,
        };
      }
    }),
  );

  return { live: true, columns };
}

export async function generateLiveChatReply(
  db: Database,
  orgId: string,
  keyWrapper: KeyWrapper | undefined,
  opts: {
    system: string;
    messages: Array<{ role: "user" | "assistant"; content: string }>;
    personaHandle?: string;
    onDelta?: (chunk: string) => void;
    httpFetch?: typeof fetch;
  },
): Promise<
  | {
      ok: true;
      reply: string;
      model: string;
      latencyMs: number;
      failoverCount: number;
      usage: ModelResult["usage"];
      preset: string;
    }
  | { ok: false; error: string }
> {
  const gateway = await resolveActiveLiveGateway(db, orgId, keyWrapper);
  if (!gateway) {
    return { ok: false, error: "No live ZRoute or BYOK gateway is active for this organization" };
  }
  try {
    const res = await streamThroughLiveGateway(
      gateway,
      {
        model: gateway.defaultModel,
        system: opts.system,
        messages: opts.messages,
        maxTokens: 1024,
      },
      {
        apiKey: gateway.apiKey,
        onDelta: opts.onDelta ?? (() => {}),
      },
      { personaHandle: opts.personaHandle, httpFetch: opts.httpFetch, db },
    );
    return {
      ok: true,
      reply: res.text.trim(),
      model: res.model,
      latencyMs: res.latencyMs,
      failoverCount: res.failoverCount,
      usage: res.usage,
      preset: gateway.preset,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
