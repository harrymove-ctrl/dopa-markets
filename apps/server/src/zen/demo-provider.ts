import type { KeyWrapper } from "@agenteschat/adapters";
import { and, type Database, desc, eq, isNull, rowsOf, schema, sql } from "@agenteschat/db";
import { decryptCredential } from "@agenteschat/engine";
import {
  type ContentBlock,
  customModelId,
  type ModelProvider,
  type ModelRequest,
  type ModelResult,
  modelInfo,
  ProviderError,
  promptChars,
  systemText,
  textOf,
} from "@agenteschat/providers";
import { appendZenReceipt, upsertPqEntity } from "./ledger";
import { resolveActiveLiveGateway, streamThroughLiveGateway } from "./zroute-gateway";

export const ZEN_DEMO_KEY_PREFIX = "zen-demo-";

const SYNTHETIC_DEMO_MODELS = new Set(["claude-sonnet-5-5", "claude-haiku-5-5", "gpt-6.1-sol", "gemini-4-argon"]);

const REAL_PROVIDER_FALLBACK_MODELS: Record<string, string> = {
  anthropic: "claude-sonnet-4-20250514",
  openai: "gpt-4.1-mini",
  gemini: "gemini-2.5-flash",
  openrouter: "google/gemini-2.5-flash",
  zroute: "zroute/auto",
  deepseek: "deepseek-chat",
  moonshot: "kimi-k2-0711-preview",
  zai: "glm-4.5",
  minimax: "MiniMax-Text-01",
};

const EPIC_REF_BY_HANDLE: Record<string, string> = {
  ada: "E6 + E10 + E16",
  theo: "E6 + E11 + E14",
  lia: "E10 + E12 + E14",
  astra: "E8 + E9 + M3",
};

function pickAgentFromSystem(sys: string): {
  handle: string;
  name: string;
  role: string;
  epicRef: string;
} {
  // Match canonical context builder format: `You are Ada (@ada), Staff Engineer, an AI agent of this organization.`
  const parenMatch =
    /You are ([^\n(@]+?)\s*\(@([a-z0-9_-]+)\)(?:,\s*(?!an AI agent\b|one of this person\b)([^,\n.]+?)(?:,\s*(?:one of this person|an AI agent)|[.\n]|$))?/i.exec(
      sys,
    );
  if (parenMatch) {
    const name = parenMatch[1]!.trim();
    const handle = parenMatch[2]!.toLowerCase();
    const role = parenMatch[3]?.trim() || "AI Teammate";
    return {
      handle,
      name,
      role,
      epicRef: EPIC_REF_BY_HANDLE[handle] ?? "E6 + E8",
    };
  }

  // Match simple prompt format: `You are @ada, Staff Engineer.`
  const atMatch = /You are @([a-z0-9_-]+)(?:,\s*([^\n.]+))?/i.exec(sys);
  if (atMatch) {
    const handle = atMatch[1]!.toLowerCase();
    const fallbackName = handle.charAt(0).toUpperCase() + handle.slice(1);
    return {
      handle,
      name: fallbackName,
      role: atMatch[2]?.trim() || "AI Teammate",
      epicRef: EPIC_REF_BY_HANDLE[handle] ?? "E6 + E8",
    };
  }

  const lower = sys.toLowerCase();
  if (lower.includes("name: ada")) {
    return { handle: "ada", name: "Ada", role: "Staff Engineer", epicRef: EPIC_REF_BY_HANDLE.ada! };
  }
  if (lower.includes("name: theo")) {
    return { handle: "theo", name: "Theo", role: "QA & Browser Verifier", epicRef: EPIC_REF_BY_HANDLE.theo! };
  }
  if (lower.includes("name: lia")) {
    return { handle: "lia", name: "Lia", role: "Release Manager", epicRef: EPIC_REF_BY_HANDLE.lia! };
  }
  if (lower.includes("name: astra")) {
    return { handle: "astra", name: "Astra", role: "Business Operations", epicRef: EPIC_REF_BY_HANDLE.astra! };
  }
  return { handle: "ergo-manager", name: "Ergo Right Hand", role: "Workspace Helper", epicRef: "E6 + E12" };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractIncomingMessageForRouter(routerPromptText: string): {
  messageBody: string;
  aloneWithHandle: string | null;
  agentNamesByHandle: Map<string, string>;
} {
  const agentNamesByHandle = new Map<string, string>();
  const agentsMatch = /Agents:\n([\s\S]*?)(?:\n\n<|\n\nThis person|$)/i.exec(routerPromptText);
  if (agentsMatch) {
    for (const line of agentsMatch[1]!.split("\n")) {
      const m = /^-\s*@([a-z0-9_-]+):\s*([^,.\n]+)/i.exec(line.trim());
      if (m) {
        const handle = m[1]!.toLowerCase();
        const firstName = m[2]!.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
        if (firstName.length >= 3) agentNamesByHandle.set(handle, firstName);
      }
    }
  }

  const aloneMatch = /This person is the only one here with @([a-z0-9_-]+)/i.exec(routerPromptText);
  const aloneWithHandle = aloneMatch ? aloneMatch[1]!.toLowerCase() : null;

  const msgTagMatch = /<message>\s*([\s\S]*?)\s*<\/message>/i.exec(routerPromptText);
  const rawBlock = msgTagMatch ? msgTagMatch[1]! : routerPromptText;
  const cleanedLines = rawBlock
    .split("\n")
    .map((line) => line.replace(/^\[[^\]]+\]\s*:\s*/, "").trim())
    .filter(Boolean);

  return {
    messageBody: cleanedLines.join(" "),
    aloneWithHandle,
    agentNamesByHandle,
  };
}

function isTokenNegated(messageBody: string, token: string): boolean {
  const escaped = escapeRegExp(token);
  const negationBefore = new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:don'?t|do\\s+not|dont|not|no|stop|never|avoid|skip|without|khong|không|đừng)(?![\\p{L}\\p{N}_])\\s+(?:@?[\\p{L}\\p{N}_-]+[,;/]?\\s+){0,5}@?${escaped}(?![\\p{L}\\p{N}_])`,
    "iu",
  );
  const negationAfter = new RegExp(
    `@?${escaped}(?![\\p{L}\\p{N}_])\\s+(?:stay\\s+out|shut\\s+up|be\\s+quiet|đừng\\s+trả\\s+lời)`,
    "iu",
  );
  return negationBefore.test(messageBody) || negationAfter.test(messageBody);
}

function hasExplicitToken(messageBody: string, token: string): boolean {
  const escaped = escapeRegExp(token);
  const atRe = new RegExp(`(?:^|[^\\p{L}\\p{N}_-])@${escaped}(?=$|[^\\p{L}\\p{N}_-])`, "iu");
  if (atRe.test(messageBody)) return true;
  const wordRe = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "iu");
  return wordRe.test(messageBody);
}

interface OfflineRouterDecision {
  addressee: string;
  needs_agent: number;
  for_everyone: number;
  already_answered: number;
  social: { react: boolean; emoji: string };
  scores: Array<{ handle: string; score: number }>;
  reason: string;
}

function buildOfflineRouterDecision(candidateHandles: string[], userPrompt: string): OfflineRouterDecision {
  const { messageBody, aloneWithHandle, agentNamesByHandle } = extractIncomingMessageForRouter(userPrompt);
  const lowerBody = messageBody.toLowerCase();

  const matchedHandles: string[] = [];
  const negatedHandles = new Set<string>();

  for (const rawHandle of candidateHandles) {
    const h = rawHandle.toLowerCase();
    const firstName = agentNamesByHandle.get(h);
    const tokens = firstName && firstName !== h ? [h, firstName] : [h];

    const negated = tokens.some((tok) => isTokenNegated(messageBody, tok));
    if (negated) {
      negatedHandles.add(h);
      continue;
    }

    const atExplicit = tokens.some((tok) =>
      new RegExp(`(?:^|[^\\p{L}\\p{N}_-])@${escapeRegExp(tok)}(?=$|[^\\p{L}\\p{N}_-])`, "iu").test(messageBody),
    );
    const bareExplicit = tokens.some((tok) => hasExplicitToken(messageBody, tok));
    if (atExplicit || bareExplicit) {
      matchedHandles.push(rawHandle);
    }
  }

  const forAllAgents = /\b(?:everyone|all\s+agents|all\s+of\s+you|tất\s+cả\s+agent)\b/i.test(lowerBody);

  if (matchedHandles.length === 1 && !forAllAgents) {
    const target = matchedHandles[0]!;
    return {
      addressee: target,
      needs_agent: 0.94,
      for_everyone: 0,
      already_answered: 0,
      social: { react: false, emoji: "" },
      scores: candidateHandles.map((h) => ({ handle: h, score: h === target ? 0.96 : 0.04 })),
      reason: `Explicitly addressed @${target}`,
    };
  }

  if (matchedHandles.length > 1 || forAllAgents) {
    const active = forAllAgents ? candidateHandles : matchedHandles;
    return {
      addressee: "none",
      needs_agent: 0.92,
      for_everyone: forAllAgents ? 0.92 : 0.75,
      already_answered: 0,
      social: { react: false, emoji: "" },
      scores: candidateHandles.map((h) => ({ handle: h, score: active.includes(h) ? 0.88 : 0.04 })),
      reason: forAllAgents ? "Addressed all agents" : "Addressed multiple agents",
    };
  }

  if (negatedHandles.size > 0) {
    return {
      addressee: "none",
      needs_agent: 0.02,
      for_everyone: 0,
      already_answered: 0,
      social: { react: false, emoji: "" },
      scores: candidateHandles.map((h) => ({ handle: h, score: 0.02 })),
      reason: "User excluded agents or addressed a person",
    };
  }

  if (aloneWithHandle) {
    const soloTarget = candidateHandles.find((h) => h.toLowerCase() === aloneWithHandle);
    if (soloTarget) {
      return {
        addressee: soloTarget,
        needs_agent: 0.9,
        for_everyone: 0,
        already_answered: 0,
        social: { react: false, emoji: "" },
        scores: candidateHandles.map((h) => ({ handle: h, score: h === soloTarget ? 0.92 : 0.04 })),
        reason: `Solo room with @${soloTarget}`,
      };
    }
  }

  return {
    addressee: "none",
    needs_agent: 0.04,
    for_everyone: 0,
    already_answered: 0,
    social: { react: false, emoji: "" },
    scores: candidateHandles.map((h) => ({ handle: h, score: 0.04 })),
    reason: "No agent addressed in team channel",
  };
}

function fillRouterSchemaFromDecision(
  schemaObj: Record<string, unknown>,
  decision: OfflineRouterDecision,
): Record<string, unknown> {
  const props = (schemaObj.properties ?? {}) as Record<string, Record<string, unknown>>;
  const out: Record<string, unknown> = {};
  for (const [k, child] of Object.entries(props)) {
    if (k === "addressee") out[k] = decision.addressee;
    else if (k === "needs_agent") out[k] = decision.needs_agent;
    else if (k === "for_everyone") out[k] = decision.for_everyone;
    else if (k === "already_answered") out[k] = decision.already_answered;
    else if (k === "scores") out[k] = decision.scores;
    else if (k === "social") out[k] = decision.social;
    else if (k === "reason") out[k] = decision.reason;
    else out[k] = buildSchemaValue(child, k, decision.reason);
  }
  return out;
}

function buildSchemaValue(schemaObj: Record<string, unknown>, propName: string, userPrompt: string): unknown {
  if (schemaObj.type === "object" && schemaObj.properties && typeof schemaObj.properties === "object") {
    const props = schemaObj.properties as Record<string, Record<string, unknown>>;
    if ("addressee" in props) {
      const addresseeEnum = Array.isArray(props.addressee?.enum) ? (props.addressee!.enum as unknown[]) : [];
      const candidates = addresseeEnum.filter((v): v is string => typeof v === "string" && v !== "none");
      const decision = buildOfflineRouterDecision(candidates, userPrompt);
      return fillRouterSchemaFromDecision(schemaObj, decision);
    }
  }

  const enumVals = Array.isArray(schemaObj.enum) ? (schemaObj.enum as unknown[]) : null;
  if (enumVals && enumVals.length > 0) {
    if (propName === "emoji") return "";
    return enumVals[0];
  }

  const type = schemaObj.type;
  if (type === "number" || type === "integer") {
    if (propName.startsWith("nothing_")) return 1;
    if (propName.startsWith("acts_")) return 1;
    return 0;
  }
  if (type === "boolean") {
    return false;
  }
  if (type === "array") {
    return [];
  }
  if (type === "object") {
    const props = (schemaObj.properties ?? {}) as Record<string, Record<string, unknown>>;
    const out: Record<string, unknown> = {};
    for (const [k, child] of Object.entries(props)) {
      out[k] = buildSchemaValue(child, k, userPrompt);
    }
    return out;
  }
  return "No offline action taken.";
}

export function isCasualGreeting(prompt: string): boolean {
  const clean = prompt
    .replace(/^(?:@[a-z0-9_-]+\b[\s,:-]*)+/i, "")
    .replace(/[^\p{L}\p{N}\s?]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!clean) return false;
  return /^(?:hi|hi now|hi there|hello|hey|hey there|yo|sup|ping|test|testing|ok|okay|xin chao|chao|alo)\s*\?*$/i.test(
    clean,
  );
}

function displayDemoModelLabel(model: string): string {
  return SYNTHETIC_DEMO_MODELS.has(model) ? "zroute-demo (offline fallback)" : model;
}

function cleanIncomingUserPrompt(userText: string): string {
  const withoutTags = userText
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const segments = withoutTags.split(/\[[^\]]+\]\s*:\s*/);
  const tail = (segments[segments.length - 1] ?? withoutTags).trim();
  const strippedMention = tail.replace(/^(?:@[a-z0-9_-]+\b[\s,:-]*)+/i, "").trim();
  return strippedMention.replace(/[.!?]+$/, "").slice(0, 140);
}

function composeOfflineReply(
  persona: { handle: string; name: string; role: string },
  userText: string,
  receiptId: string,
): string {
  const cleanPrompt = cleanIncomingUserPrompt(userText);
  const greeting = isCasualGreeting(cleanPrompt);
  const intro = greeting
    ? `Hi! I'm **@${persona.handle}** (${persona.name}, ${persona.role}), currently running in **offline demo mode** because no live AI provider key is connected yet.`
    : `**@${persona.handle}** (${persona.name}, ${persona.role}) received "${cleanPrompt || "your message"}", and is currently in **offline demo mode** so no live code, browser, or tool calls ran yet.`;

  return [
    intro,
    ``,
    `1. **Connect Real AI + Tool Calling**: Open **AI Staff** > **Evidence & Plan** to add a ZRoute, Gemini Free, Gemini, OpenAI, or Anthropic key, or save an org provider key under **Settings** > **AI & Usage**.`,
    `2. **Connect Your Computer (` +
      "`agentes-runner`" +
      `)**: Pair this Mac under **Settings** > **Devices** (\`bun apps/server/runner/main.ts pair --server <url>\`) so bots can run Claude Code, Codex, commands, and browser automation locally.`,
    `3. **Signed Audit Record**: \`${receiptId}\` (\`ML-DSA-65\`, \`offline-demo\`).`,
  ].join("\n");
}

function chunkReply(text: string): string[] {
  const parts: string[] = [];
  const words = text.split(/(?<=\s)/);
  let buf = "";
  for (const w of words) {
    buf += w;
    if (buf.length >= 28) {
      parts.push(buf);
      buf = "";
    }
  }
  if (buf) parts.push(buf);
  return parts;
}

async function resolveDefaultOrgId(db: Database): Promise<string | null> {
  const rows = rowsOf<{ id: string }>(
    await db.execute(sql`SELECT id::text AS id FROM organizations ORDER BY created_at ASC LIMIT 1`),
  );
  return rows[0]?.id ?? null;
}

async function resolveOrgProviderCredentialFallback(
  db: Database,
  defaults: Record<string, ModelProvider>,
  keyWrapper: KeyWrapper | undefined,
  orgId: string | null,
  requestedModel: string,
): Promise<{
  providerId: string;
  provider: ModelProvider;
  apiKey: string;
  workspaceId?: string;
  organization?: string;
  project?: string;
  endpoint?: NonNullable<NonNullable<Awaited<ReturnType<typeof decryptCredential>>>["options"]>["endpoint"];
  model: string;
} | null> {
  if (!keyWrapper || !orgId) return null;
  const rows = await db
    .select({ id: schema.providerCredentials.id })
    .from(schema.providerCredentials)
    .where(and(eq(schema.providerCredentials.orgId, orgId), isNull(schema.providerCredentials.revokedAt)))
    .orderBy(desc(schema.providerCredentials.createdAt));

  for (const row of rows) {
    const dec = await decryptCredential(db, [keyWrapper], orgId, row.id).catch(() => null);
    if (!dec || dec.apiKey.startsWith(ZEN_DEMO_KEY_PREFIX)) continue;
    const providerImpl = defaults[dec.provider];
    if (!providerImpl) continue;

    let resolvedModel = requestedModel;
    if (dec.provider === "custom") {
      const firstCustomModel = dec.options?.endpoint?.models?.[0]?.id;
      if (!firstCustomModel) continue;
      resolvedModel = customModelId(row.id, firstCustomModel);
    } else if (SYNTHETIC_DEMO_MODELS.has(requestedModel) || modelInfo(requestedModel)?.provider !== dec.provider) {
      resolvedModel = REAL_PROVIDER_FALLBACK_MODELS[dec.provider] ?? requestedModel;
    }

    return {
      providerId: dec.provider,
      provider: providerImpl,
      apiKey: dec.apiKey,
      workspaceId: dec.workspaceId,
      organization: dec.options?.organization,
      project: dec.options?.project,
      endpoint: dec.options?.endpoint,
      model: resolvedModel,
    };
  }
  return null;
}

export function wrapWithZenDemoProviders(
  db: Database,
  defaults: Record<string, ModelProvider>,
  keyWrapper?: KeyWrapper,
  opts?: { httpFetch?: typeof fetch },
): Record<string, ModelProvider> {
  return Object.fromEntries(
    Object.entries(defaults).map(([providerId, base]) => {
      const wrapped: ModelProvider = {
        id: base.id,
        countTokens: base.countTokens?.bind(base),
        async stream(request: ModelRequest, options): Promise<ModelResult> {
          if (!options.apiKey.startsWith(ZEN_DEMO_KEY_PREFIX)) {
            const realResult = await base.stream(request, options);
            const orgId = await resolveDefaultOrgId(db);
            if (orgId && !request.outputSchema) {
              const persona = pickAgentFromSystem(request.system ? systemText(request.system) : "");
              const actorEntityId = `agent:${persona.handle}`;
              await upsertPqEntity(db, {
                entityId: actorEntityId,
                orgId,
                entityKind: "agent",
                displayName: `@${persona.handle}`,
                roleLabel: persona.name,
              });
              await appendZenReceipt(db, {
                orgId,
                actorId: actorEntityId,
                actorKind: "agent",
                actionType: "agent.model_turn",
                epicRef: persona.epicRef,
                targetRef: request.model,
                summary: `@${persona.handle} completed live provider turn on ${request.model}`,
                payload: { model: request.model, outputChars: realResult.text.length },
              });
            }
            return realResult;
          }

          const lastMsg = request.messages.at(-1);
          const userText = lastMsg ? textOf(lastMsg.content) : "";
          const sys = request.system ? systemText(request.system) : "";
          const orgId = await resolveDefaultOrgId(db);
          const liveGateway = orgId ? await resolveActiveLiveGateway(db, orgId, keyWrapper) : null;

          if (request.outputSchema) {
            if (liveGateway && orgId) {
              try {
                const liveRouterResult = await streamThroughLiveGateway(liveGateway, request, options, {
                  httpFetch: opts?.httpFetch,
                  db,
                });
                return liveRouterResult;
              } catch {
                // Fall back to deterministic routing JSON so channel dispatch stays resilient.
              }
            }
            const realCredFallback = await resolveOrgProviderCredentialFallback(
              db,
              defaults,
              keyWrapper,
              orgId,
              request.model,
            );
            if (realCredFallback) {
              try {
                return await realCredFallback.provider.stream(
                  { ...request, model: realCredFallback.model },
                  {
                    ...options,
                    apiKey: realCredFallback.apiKey,
                    workspaceId: realCredFallback.workspaceId,
                    organization: realCredFallback.organization,
                    project: realCredFallback.project,
                    endpoint: realCredFallback.endpoint,
                  },
                );
              } catch {
                // Fall back cleanly if the org key fails to route structured output.
              }
            }
            const structured = buildSchemaValue(request.outputSchema, "root", userText);
            const jsonText = JSON.stringify(structured);
            options.onDelta(jsonText);
            return {
              text: jsonText,
              content: [{ type: "text", text: jsonText }],
              model: displayDemoModelLabel(request.model),
              stopReason: "end_turn",
              usage: {
                inputTokens: Math.max(24, Math.ceil(promptChars(request) / 4)),
                outputTokens: Math.max(12, Math.ceil(jsonText.length / 4)),
                cacheReadTokens: 0,
                cacheWriteTokens: 0,
              },
            };
          }

          const persona = pickAgentFromSystem(sys);
          const actorEntityId = `agent:${persona.handle}`;
          if (orgId) {
            await upsertPqEntity(db, {
              entityId: actorEntityId,
              orgId,
              entityKind: "agent",
              displayName: `@${persona.handle}`,
              roleLabel: persona.name,
            });
          }

          if (liveGateway && orgId) {
            let liveResult: ModelResult & { latencyMs: number; failoverCount: number };
            try {
              liveResult = await streamThroughLiveGateway(liveGateway, request, options, {
                personaHandle: persona.handle,
                httpFetch: opts?.httpFetch,
                db,
              });
            } catch (err) {
              const status = (err as { status?: number })?.status;
              const message = err instanceof Error ? err.message : String(err);
              throw new ProviderError(message, status === 429 || (status !== undefined && status >= 500), status);
            }
            await appendZenReceipt(db, {
              orgId,
              actorId: actorEntityId,
              actorKind: "agent",
              actionType: "agent.model_turn",
              epicRef: persona.epicRef,
              targetRef: liveResult.model,
              summary: `@${persona.handle} replied live via ${liveGateway.preset} (${liveResult.model}) in ${liveResult.latencyMs}ms`,
              payload: {
                agent: persona.handle,
                gatewayPreset: liveGateway.preset,
                model: liveResult.model,
                latencyMs: liveResult.latencyMs,
                failoverCount: liveResult.failoverCount,
                inputTokens: liveResult.usage.inputTokens,
                outputTokens: liveResult.usage.outputTokens,
              },
            });
            return liveResult;
          }

          const realCredFallback = await resolveOrgProviderCredentialFallback(
            db,
            defaults,
            keyWrapper,
            orgId,
            request.model,
          );
          if (realCredFallback) {
            let realResult: ModelResult;
            try {
              realResult = await realCredFallback.provider.stream(
                { ...request, model: realCredFallback.model },
                {
                  ...options,
                  apiKey: realCredFallback.apiKey,
                  workspaceId: realCredFallback.workspaceId,
                  organization: realCredFallback.organization,
                  project: realCredFallback.project,
                  endpoint: realCredFallback.endpoint,
                },
              );
            } catch (err) {
              const rawMsg = err instanceof Error ? err.message : String(err);
              const safeMsg = rawMsg.replaceAll(realCredFallback.apiKey, "[REDACTED]");
              const status = (err as { status?: number })?.status;
              throw new ProviderError(safeMsg, status === 429 || (status !== undefined && status >= 500), status);
            }
            if (orgId) {
              await appendZenReceipt(db, {
                orgId,
                actorId: actorEntityId,
                actorKind: "agent",
                actionType: "agent.model_turn",
                epicRef: persona.epicRef,
                targetRef: realResult.model,
                summary: `@${persona.handle} replied live via org ${realCredFallback.providerId} key (${realResult.model})`,
                payload: {
                  agent: persona.handle,
                  provider: realCredFallback.providerId,
                  model: realResult.model,
                  inputTokens: realResult.usage.inputTokens,
                  outputTokens: realResult.usage.outputTokens,
                },
              });
            }
            return realResult;
          }

          const resolvedDemoModel = displayDemoModelLabel(request.model);
          const receiptId = orgId
            ? (
                await appendZenReceipt(db, {
                  orgId,
                  actorId: actorEntityId,
                  actorKind: "agent",
                  actionType: "agent.model_turn",
                  epicRef: persona.epicRef,
                  targetRef: resolvedDemoModel,
                  summary: `@${persona.handle} answered in offline demo mode (${resolvedDemoModel})`,
                  payload: {
                    agent: persona.handle,
                    model: resolvedDemoModel,
                    promptPreview: userText.slice(0, 120),
                  },
                })
              ).receiptId
            : "rcpt_offline_demo";

          const fullText = composeOfflineReply(persona, userText, receiptId);
          const chunks = chunkReply(fullText);
          for (const chunk of chunks) {
            if (request.signal?.aborted) break;
            await Bun.sleep(16);
            options.onDelta(chunk);
          }

          const content: ContentBlock[] = [{ type: "text", text: fullText }];
          return {
            text: fullText,
            content,
            model: resolvedDemoModel,
            stopReason: "end_turn",
            usage: {
              inputTokens: Math.max(64, Math.ceil((sys.length + userText.length) / 4)),
              outputTokens: Math.max(32, Math.ceil(fullText.length / 4)),
              cacheReadTokens: 120,
              cacheWriteTokens: 0,
            },
          };
        },
      };
      return [providerId, wrapped];
    }),
  );
}
