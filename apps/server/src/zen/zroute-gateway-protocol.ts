import { isIP } from "node:net";
import { assertPublicHttpsUrl, isBlockedAddress } from "@agenteschat/engine";
import type { ContentBlock, ModelRequest, ModelUsage, StopReason } from "@agenteschat/providers";
import { systemText, textOf } from "@agenteschat/providers";
import {
  buildClientSetupSnippets,
  type ClientSetupSnippet,
  type DiscoveredGatewayModel,
  formatGatewayDisplayLabel,
  type GatewayPreset,
  type GatewayStyle,
  isAllowedGeminiFreeModel,
  resolvePresetAuthKind,
  sanitizeAnthropicBody,
  sanitizeGeminiBody,
  sanitizeOpenAiBody,
  ZROUTE_GATEWAY_PRESETS,
} from "./zroute-gateway-presets";

export {
  buildClientSetupSnippets,
  type ClientSetupSnippet,
  type DiscoveredGatewayModel,
  type GatewayPreset,
  type GatewayStyle,
  ZROUTE_GATEWAY_PRESETS,
};

const STOCK_CURL_UA = "curl/8.7.1";
const PROBE_TIMEOUT_MS = 10_000;
const STREAM_TIMEOUT_MS = 90_000;

const SYNTHETIC_SEED_MODELS = new Set(["claude-sonnet-5-5", "claude-haiku-5-5", "gpt-6.1-sol", "gemini-4-argon"]);

export interface GatewayHttpError extends Error {
  status?: number;
  retryAfterSec?: number;
}

export function maskApiKey(raw: string): string {
  const key = raw.trim();
  if (!key) return "";
  if (key.length < 10) return "****";
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (isIP(host) !== 0) {
    return isBlockedAddress(host);
  }
  return false;
}

export function normalizeGatewayBaseUrl(raw: string, allowPrivate: boolean): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) throw new Error("Gateway base URL is required");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid gateway base URL");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Gateway URL must start with https:// or http://");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Gateway URL cannot embed credentials");
  }
  if (!allowPrivate) {
    if (parsed.protocol !== "https:") {
      throw new Error("Gateway URL must use https://");
    }
    if (isPrivateOrLocalHost(parsed.hostname)) {
      throw new Error("Private or loopback gateway hosts are blocked");
    }
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

async function assertGatewayUrlSafe(url: string, allowPrivate: boolean): Promise<void> {
  if (allowPrivate) return;
  try {
    await assertPublicHttpsUrl(url);
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : "Blocked private gateway target");
  }
}

export function buildModelsUrl(baseURL: string, style: GatewayStyle): string {
  const clean = baseURL.replace(/\/+$/, "");
  if (style === "gemini") {
    return /\/v1beta$/i.test(clean) ? `${clean}/models` : `${clean}/v1beta/models`;
  }
  if (style === "anthropic") {
    return clean.endsWith("/v1") ? `${clean}/models` : `${clean}/v1/models`;
  }
  if (/\/v1(?:beta\/openai)?$/i.test(clean)) {
    return `${clean}/models`;
  }
  return `${clean}/v1/models`;
}

export function buildChatUrl(baseURL: string, style: GatewayStyle, model = ""): string {
  const clean = baseURL.replace(/\/+$/, "");
  if (style === "gemini") {
    const cleanModel = model.replace(/^gemini\//i, "").replace(/^models\//i, "") || "gemini-2.5-flash";
    const root = /\/v1beta$/i.test(clean) ? clean : `${clean}/v1beta`;
    return `${root}/models/${encodeURIComponent(cleanModel)}:streamGenerateContent?alt=sse`;
  }
  if (style === "anthropic") {
    return clean.endsWith("/v1") ? `${clean}/messages` : `${clean}/v1/messages`;
  }
  if (/\/v1(?:beta\/openai)?$/i.test(clean)) {
    return `${clean}/chat/completions`;
  }
  return `${clean}/v1/chat/completions`;
}

export function parseDiscoveredModels(
  payload: unknown,
  opts?: { style?: GatewayStyle; preset?: string },
): DiscoveredGatewayModel[] {
  if (!payload || typeof payload !== "object") return [];
  const root = payload as Record<string, unknown>;
  const list = Array.isArray(root.data) ? root.data : Array.isArray(root.models) ? root.models : [];
  const seen = new Set<string>();
  const out: DiscoveredGatewayModel[] = [];

  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;

    if (opts?.style === "gemini" && Array.isArray(item.supportedGenerationMethods)) {
      const methods = item.supportedGenerationMethods.filter((m): m is string => typeof m === "string");
      if (!methods.includes("generateContent")) continue;
    }

    const rawId = [item.id, item.slug, item.model, item.name].find(
      (v): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= 200,
    );
    if (!rawId) continue;
    let id = rawId.trim();
    if (opts?.style === "gemini" && id.startsWith("models/")) {
      id = id.slice("models/".length);
    }
    if (opts?.preset === "gemini-free" && !isAllowedGeminiFreeModel(id)) {
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);

    const rawDisplay =
      typeof item.displayName === "string" && item.displayName.trim()
        ? item.displayName.trim()
        : typeof item.display_name === "string" && item.display_name.trim()
          ? item.display_name.trim()
          : typeof item.name === "string" && item.name.trim() && item.name.trim() !== rawId.trim()
            ? item.name.trim()
            : id;
    out.push({ id, label: formatGatewayDisplayLabel(rawDisplay, opts?.preset) });
    if (out.length >= 100) break;
  }
  return out;
}

function buildUpstreamHeaders(opts: {
  baseURL: string;
  style: GatewayStyle;
  preset?: string;
  apiKey: string;
  accept: string;
  includeContentType?: boolean;
}): Record<string, string> {
  const authKind = resolvePresetAuthKind(opts.preset, opts.style);
  const headers: Record<string, string> = {
    accept: opts.accept,
    "user-agent": STOCK_CURL_UA,
  };
  if (opts.includeContentType) {
    headers["content-type"] = "application/json";
  }
  if (authKind === "x-goog-api-key") {
    headers["x-goog-api-key"] = opts.apiKey;
  } else if (authKind === "x-api-key") {
    headers["x-api-key"] = opts.apiKey;
    if (opts.style === "anthropic") {
      headers["anthropic-version"] = "2023-06-01";
    }
  } else {
    headers.authorization = `Bearer ${opts.apiKey}`;
    if (opts.style === "anthropic") {
      headers["anthropic-version"] = "2023-06-01";
    }
  }
  if (/openrouter\.ai/i.test(opts.baseURL)) {
    headers["http-referer"] = process.env.PUBLIC_URL?.trim() || "https://ergo-zen-poc-production.up.railway.app";
    headers["x-title"] = "Ergo ZEN";
  }
  return headers;
}

export async function probeLiveGatewayModels(input: {
  baseURL: string;
  style: GatewayStyle;
  preset?: string;
  apiKey: string;
  allowPrivate?: boolean;
  httpFetch?: typeof fetch;
}): Promise<{
  ok: boolean;
  status: number;
  latencyMs: number;
  models: DiscoveredGatewayModel[];
  error?: string;
}> {
  const started = Date.now();
  try {
    const baseURL = normalizeGatewayBaseUrl(input.baseURL, Boolean(input.allowPrivate));
    const url = buildModelsUrl(baseURL, input.style);
    await assertGatewayUrlSafe(url, Boolean(input.allowPrivate));
    const fetcher = input.httpFetch ?? fetch;
    const headers = buildUpstreamHeaders({
      baseURL,
      style: input.style,
      preset: input.preset,
      apiKey: input.apiKey,
      accept: "application/json",
    });

    const res = await fetcher(url, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    const latencyMs = Date.now() - started;
    if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) {
      return {
        ok: false,
        status: res.status || 302,
        latencyMs,
        models: [],
        error: "Gateway upstream redirects are blocked",
      };
    }
    const bodyText = await res.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const msg =
        parsed && typeof parsed === "object" && "error" in parsed
          ? JSON.stringify((parsed as Record<string, unknown>).error)
          : bodyText.slice(0, 200) || `HTTP ${res.status}`;
      return { ok: false, status: res.status, latencyMs, models: [], error: msg };
    }
    const models = parseDiscoveredModels(parsed, { style: input.style, preset: input.preset });
    return { ok: true, status: res.status, latencyMs, models };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      models: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function buildCandidateModels(opts: {
  requestedModel?: string;
  defaultModel: string;
  fastModel?: string;
  fallbackModels: string[];
  discoveredModels: DiscoveredGatewayModel[];
  isStructuredOutput: boolean;
  personaHandle?: string;
}): string[] {
  const discoveredIds = opts.discoveredModels.map((m) => m.id);
  const ordered: string[] = [];
  const pushUnique = (id?: string) => {
    const clean = id?.trim();
    if (!clean || ordered.includes(clean)) return;
    ordered.push(clean);
  };

  if (opts.isStructuredOutput) {
    pushUnique(opts.fastModel);
  }
  if (
    opts.requestedModel &&
    (!SYNTHETIC_SEED_MODELS.has(opts.requestedModel) || discoveredIds.includes(opts.requestedModel))
  ) {
    pushUnique(opts.requestedModel);
  }
  pushUnique(opts.defaultModel);
  for (const fb of opts.fallbackModels) pushUnique(fb);

  const hint = opts.personaHandle?.toLowerCase();
  if (hint === "ada" || hint === "lia") {
    for (const id of discoveredIds) {
      if (id.toLowerCase().includes("claude") || id.toLowerCase().includes("sonnet")) pushUnique(id);
    }
  } else if (hint === "theo" || hint === "astra") {
    for (const id of discoveredIds) {
      if (id.toLowerCase().includes("gemini") || id.toLowerCase().includes("gpt")) pushUnique(id);
    }
  }
  for (const id of discoveredIds) pushUnique(id);
  return ordered.slice(0, 6);
}

export function extractCleanJson(raw: string): string | null {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  try {
    JSON.parse(candidate);
    return candidate;
  } catch {
    return null;
  }
}

function safeParseJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const GEMINI_UNSUPPORTED_SCHEMA_KEYS = new Set([
  "$schema",
  "additionalProperties",
  "default",
  "$defs",
  "definitions",
  "const",
  "examples",
  "$id",
]);

function cleanGeminiSchema(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => cleanGeminiSchema(item));
  }
  if (!node || typeof node !== "object") {
    return node;
  }
  const src = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (GEMINI_UNSUPPORTED_SCHEMA_KEYS.has(k)) continue;
    if (k === "properties" && v && typeof v === "object" && !Array.isArray(v)) {
      const cleanedProps: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        cleanedProps[pk] = cleanGeminiSchema(pv);
      }
      out[k] = cleanedProps;
    } else if (k === "items") {
      out[k] = cleanGeminiSchema(v);
    } else {
      out[k] = cleanGeminiSchema(v);
    }
  }
  return out;
}

type OpenAiSerializedMessage =
  | { role: "system" | "user"; content: string }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
    }
  | { role: "tool"; tool_call_id: string; content: string };

function serializeOpenAiMessages(request: ModelRequest): OpenAiSerializedMessage[] {
  const out: OpenAiSerializedMessage[] = [];
  const sysParts = [request.system ? systemText(request.system) : ""];
  if (request.outputSchema) {
    sysParts.push("Return ONLY valid JSON matching the requested schema. No prose or code fences.");
  }
  const sysJoined = sysParts.filter(Boolean).join("\n\n");
  if (sysJoined) {
    out.push({ role: "system", content: sysJoined });
  }
  for (const m of request.messages) {
    if (typeof m.content === "string") {
      if (m.content) out.push({ role: m.role, content: m.content });
      continue;
    }
    if (m.role === "assistant") {
      const text = textOf(m.content);
      const toolCalls = m.content
        .filter((b): b is Extract<ContentBlock, { type: "tool_use" }> => b.type === "tool_use")
        .map((b) => ({
          id: b.id,
          type: "function" as const,
          function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) },
        }));
      if (text || toolCalls.length > 0) {
        out.push({
          role: "assistant",
          content: text || (toolCalls.length > 0 ? null : ""),
          ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
        });
      }
    } else {
      const toolResults = m.content.filter(
        (b): b is Extract<ContentBlock, { type: "tool_result" }> => b.type === "tool_result",
      );
      for (const tr of toolResults) {
        out.push({
          role: "tool",
          tool_call_id: tr.toolUseId,
          content: tr.content || "",
        });
      }
      const text = textOf(m.content);
      if (text || toolResults.length === 0) {
        out.push({ role: "user", content: text || "" });
      }
    }
  }
  return out;
}

type AnthropicContentBlockOut =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean };

function serializeAnthropicMessages(
  request: ModelRequest,
): Array<{ role: "user" | "assistant"; content: string | AnthropicContentBlockOut[] }> {
  const out: Array<{ role: "user" | "assistant"; content: string | AnthropicContentBlockOut[] }> = [];
  for (const m of request.messages) {
    if (typeof m.content === "string") {
      if (m.content) out.push({ role: m.role, content: m.content });
      continue;
    }
    const blocks: AnthropicContentBlockOut[] = [];
    for (const b of m.content) {
      if (b.type === "text" && b.text) {
        blocks.push({ type: "text", text: b.text });
      } else if (b.type === "tool_use") {
        blocks.push({ type: "tool_use", id: b.id, name: b.name, input: b.input ?? {} });
      } else if (b.type === "tool_result") {
        blocks.push({
          type: "tool_result",
          tool_use_id: b.toolUseId,
          content: b.content || "",
          ...(b.isError ? { is_error: true } : {}),
        });
      }
    }
    if (blocks.length > 0) {
      out.push({ role: m.role, content: blocks });
    }
  }
  if (out.length === 0) out.push({ role: "user", content: "Hello" });
  return out;
}

function serializeGeminiPayload(request: ModelRequest, maxTokens: number): Record<string, unknown> {
  const sysParts = [request.system ? systemText(request.system) : ""];
  if (request.outputSchema) {
    sysParts.push("Return ONLY valid JSON matching the requested schema. No prose or code fences.");
  }
  const sysText = sysParts.filter(Boolean).join("\n\n");

  const toolNameById = new Map<string, string>();
  for (const m of request.messages) {
    if (Array.isArray(m.content)) {
      for (const b of m.content) {
        if (b.type === "tool_use") toolNameById.set(b.id, b.name);
      }
    }
  }

  const contents = request.messages
    .map((m) => {
      const role = m.role === "assistant" ? "model" : "user";
      if (typeof m.content === "string") {
        return { role, parts: m.content.trim() ? [{ text: m.content }] : [] };
      }
      const parts: Array<Record<string, unknown>> = [];
      for (const b of m.content) {
        if (b.type === "text" && b.text.trim()) {
          parts.push({ text: b.text });
        } else if (b.type === "tool_use") {
          parts.push({ functionCall: { name: b.name, args: b.input ?? {} } });
        } else if (b.type === "tool_result") {
          parts.push({
            functionResponse: {
              name: toolNameById.get(b.toolUseId) ?? "tool",
              response: { result: b.content || "" },
            },
          });
        }
      }
      return { role, parts };
    })
    .filter((m) => m.parts.length > 0);

  if (contents.length === 0) {
    contents.push({ role: "user", parts: [{ text: "Hello" }] });
  }

  const tools =
    !request.outputSchema && request.tools && request.tools.length > 0
      ? [
          {
            functionDeclarations: request.tools.map((t) => ({
              name: t.name,
              description: t.description,
              parameters: cleanGeminiSchema(t.inputSchema),
            })),
          },
        ]
      : undefined;

  return sanitizeGeminiBody({
    ...(sysText ? { systemInstruction: { parts: [{ text: sysText }] } } : {}),
    contents,
    ...(tools ? { tools } : {}),
    generationConfig: {
      maxOutputTokens: maxTokens,
      ...(request.outputSchema ? { responseMimeType: "application/json" } : {}),
    },
  });
}

function extractOpenAiJsonResult(json: Record<string, unknown>): {
  text: string;
  toolUses: Array<Extract<ContentBlock, { type: "tool_use" }>>;
  stopReason: StopReason;
} {
  const choices = Array.isArray(json.choices) ? (json.choices as Array<Record<string, unknown>>) : [];
  const first = choices[0];
  const msg = (first?.message ?? {}) as Record<string, unknown>;
  const text = typeof msg.content === "string" ? msg.content : "";
  const rawCalls = Array.isArray(msg.tool_calls) ? (msg.tool_calls as Array<Record<string, unknown>>) : [];
  const toolUses: Array<Extract<ContentBlock, { type: "tool_use" }>> = [];
  for (let i = 0; i < rawCalls.length; i += 1) {
    const tc = rawCalls[i] as unknown;
    if (!tc || typeof tc !== "object" || Array.isArray(tc)) continue;
    const tcObj = tc as Record<string, unknown>;
    const fn = (tcObj.function && typeof tcObj.function === "object" ? tcObj.function : {}) as Record<string, unknown>;
    const name = typeof fn.name === "string" ? fn.name.trim() : "";
    if (!name) continue;
    const id = typeof tcObj.id === "string" && tcObj.id.trim() ? tcObj.id.trim() : `call_${i}`;
    const argsStr = typeof fn.arguments === "string" ? fn.arguments : JSON.stringify(fn.arguments ?? {});
    toolUses.push({ type: "tool_use", id, name, input: safeParseJsonObject(argsStr) });
  }
  const stopReason: StopReason =
    toolUses.length > 0 || first?.finish_reason === "tool_calls"
      ? "tool_use"
      : first?.finish_reason === "length"
        ? "max_tokens"
        : "end_turn";
  return { text, toolUses, stopReason };
}

function extractAnthropicJsonResult(json: Record<string, unknown>): {
  text: string;
  toolUses: Array<Extract<ContentBlock, { type: "tool_use" }>>;
  stopReason: StopReason;
} {
  const content = Array.isArray(json.content) ? (json.content as Array<Record<string, unknown>>) : [];
  const textParts: string[] = [];
  const toolUses: Array<Extract<ContentBlock, { type: "tool_use" }>> = [];
  for (let i = 0; i < content.length; i += 1) {
    const bRaw = content[i] as unknown;
    if (!bRaw || typeof bRaw !== "object" || Array.isArray(bRaw)) continue;
    const b = bRaw as Record<string, unknown>;
    if (b.type === "text" && typeof b.text === "string") {
      textParts.push(b.text);
    } else if (b.type === "tool_use" && typeof b.name === "string") {
      const id = typeof b.id === "string" && b.id.trim() ? b.id : `toolu_${i}`;
      const input =
        b.input && typeof b.input === "object" && !Array.isArray(b.input) ? (b.input as Record<string, unknown>) : {};
      toolUses.push({ type: "tool_use", id, name: b.name, input });
    }
  }
  const stopReason: StopReason =
    toolUses.length > 0 || json.stop_reason === "tool_use"
      ? "tool_use"
      : json.stop_reason === "max_tokens"
        ? "max_tokens"
        : "end_turn";
  return { text: textParts.join(""), toolUses, stopReason };
}

function extractGeminiPartsResult(
  json: Record<string, unknown>,
  callOffset = 0,
): {
  text: string;
  toolUses: Array<Extract<ContentBlock, { type: "tool_use" }>>;
  stopReason?: StopReason;
  usage?: Partial<ModelUsage>;
} {
  const candidates = Array.isArray(json.candidates) ? (json.candidates as Array<Record<string, unknown>>) : [];
  const first = candidates[0];
  let text = "";
  const toolUses: Array<Extract<ContentBlock, { type: "tool_use" }>> = [];
  let stopReason: StopReason | undefined;
  if (first) {
    const content = (first.content ?? {}) as Record<string, unknown>;
    const parts = Array.isArray(content.parts) ? (content.parts as Array<Record<string, unknown>>) : [];
    for (const pRaw of parts as unknown[]) {
      if (!pRaw || typeof pRaw !== "object" || Array.isArray(pRaw)) continue;
      const p = pRaw as Record<string, unknown>;
      if (typeof p.text === "string") {
        text += p.text;
      } else if (p.functionCall && typeof p.functionCall === "object") {
        const fc = p.functionCall as Record<string, unknown>;
        const name = typeof fc.name === "string" ? fc.name.trim() : "";
        if (name) {
          const args =
            fc.args && typeof fc.args === "object" && !Array.isArray(fc.args)
              ? (fc.args as Record<string, unknown>)
              : {};
          toolUses.push({
            type: "tool_use",
            id: `gemini_call_${callOffset + toolUses.length}`,
            name,
            input: args,
          });
        }
      }
    }
    if (toolUses.length > 0) stopReason = "tool_use";
    else if (first.finishReason === "MAX_TOKENS") stopReason = "max_tokens";
  }
  const u = (json.usageMetadata ?? {}) as Record<string, unknown>;
  const usage: Partial<ModelUsage> = {};
  if (typeof u.promptTokenCount === "number") usage.inputTokens = u.promptTokenCount;
  if (typeof u.candidatesTokenCount === "number") usage.outputTokens = u.candidatesTokenCount;
  return { text, toolUses, stopReason, usage };
}

export async function consumeSseResponse(
  res: Response,
  style: GatewayStyle,
  onDelta: (chunk: string) => void,
): Promise<{ text: string; content: ContentBlock[]; stopReason: StopReason; usage: ModelUsage; model?: string }> {
  const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
  if (!res.body || !contentType.includes("event-stream")) {
    const rawJson: unknown = await res.json();
    if (style === "gemini" && Array.isArray(rawJson)) {
      let text = "";
      const toolUses: Array<Extract<ContentBlock, { type: "tool_use" }>> = [];
      let stopReason: StopReason | undefined;
      let usage: Partial<ModelUsage> | undefined;
      let modelVersion: string | undefined;
      for (const chunk of rawJson) {
        if (!chunk || typeof chunk !== "object" || Array.isArray(chunk)) continue;
        const chunkObj = chunk as Record<string, unknown>;
        if (typeof chunkObj.modelVersion === "string") modelVersion = chunkObj.modelVersion;
        const g = extractGeminiPartsResult(chunkObj, toolUses.length);
        if (g.text) {
          text += g.text;
          onDelta(g.text);
        }
        if (g.toolUses.length > 0) toolUses.push(...g.toolUses);
        if (g.stopReason) stopReason = g.stopReason;
        if (g.usage) usage = { ...usage, ...g.usage };
      }
      const content: ContentBlock[] = [...(text ? [{ type: "text" as const, text }] : []), ...toolUses];
      return {
        text,
        content,
        stopReason: stopReason ?? "end_turn",
        model: modelVersion,
        usage: {
          inputTokens: usage?.inputTokens ?? 32,
          outputTokens: usage?.outputTokens ?? Math.max(8, Math.ceil(text.length / 4)),
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
      };
    }
    if (!rawJson || typeof rawJson !== "object" || Array.isArray(rawJson)) {
      throw new Error("Upstream returned empty or non-object JSON payload");
    }
    const json = rawJson as Record<string, unknown>;
    if (style === "gemini") {
      const g = extractGeminiPartsResult(json);
      if (g.text) onDelta(g.text);
      const content: ContentBlock[] = [...(g.text ? [{ type: "text" as const, text: g.text }] : []), ...g.toolUses];
      return {
        text: g.text,
        content,
        stopReason: g.stopReason ?? "end_turn",
        model: typeof json.modelVersion === "string" ? json.modelVersion : undefined,
        usage: {
          inputTokens: g.usage?.inputTokens ?? 32,
          outputTokens: g.usage?.outputTokens ?? Math.max(8, Math.ceil(g.text.length / 4)),
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
      };
    }
    const parsed = style === "anthropic" ? extractAnthropicJsonResult(json) : extractOpenAiJsonResult(json);
    if (parsed.text) onDelta(parsed.text);
    const content: ContentBlock[] = [
      ...(parsed.text ? [{ type: "text" as const, text: parsed.text }] : []),
      ...parsed.toolUses,
    ];
    const u = (json.usage && typeof json.usage === "object" ? json.usage : {}) as Record<string, unknown>;
    return {
      text: parsed.text,
      content,
      stopReason: parsed.stopReason,
      model: typeof json.model === "string" ? json.model : undefined,
      usage: {
        inputTokens: Number(u.prompt_tokens ?? u.input_tokens ?? 32) || 32,
        outputTokens:
          Number(u.completion_tokens ?? u.output_tokens ?? Math.max(8, Math.ceil(parsed.text.length / 4))) || 8,
        cacheReadTokens: Number(u.cache_read_input_tokens ?? 0) || 0,
        cacheWriteTokens: Number(u.cache_creation_input_tokens ?? 0) || 0,
      },
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";
  let stopReason: StopReason = "end_turn";
  let modelUsed: string | undefined;
  const usage: ModelUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

  const openAiToolBuffers = new Map<number, { id: string; name: string; args: string }>();
  const anthropicToolBuffers = new Map<number, { id: string; name: string; args: string }>();
  const geminiToolUses: Array<Extract<ContentBlock, { type: "tool_use" }>> = [];

  const processSseLine = (rawLine: string) => {
    const line = rawLine.replace(/\r$/, "");
    if (!line.startsWith("data:")) return;
    const dataStr = line.slice(5).trim();
    if (!dataStr || dataStr === "[DONE]") return;
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(dataStr);
    } catch {
      return;
    }
    if (!parsedRaw || typeof parsedRaw !== "object" || Array.isArray(parsedRaw)) return;
    const ev = parsedRaw as Record<string, unknown>;
    if (typeof ev.model === "string") modelUsed = ev.model;
    if (typeof ev.modelVersion === "string") modelUsed = ev.modelVersion;

    if (style === "gemini") {
      const g = extractGeminiPartsResult(ev, geminiToolUses.length);
      if (g.text) {
        fullText += g.text;
        onDelta(g.text);
      }
      if (g.toolUses.length > 0) geminiToolUses.push(...g.toolUses);
      if (g.stopReason) stopReason = g.stopReason;
      if (typeof g.usage?.inputTokens === "number") usage.inputTokens = g.usage.inputTokens;
      if (typeof g.usage?.outputTokens === "number") usage.outputTokens = g.usage.outputTokens;
    } else if (style === "anthropic") {
      if (ev.type === "message_start" && ev.message && typeof ev.message === "object") {
        const msg = ev.message as Record<string, unknown>;
        if (typeof msg.model === "string") modelUsed = msg.model;
        if (msg.usage && typeof msg.usage === "object") {
          const u = msg.usage as Record<string, unknown>;
          usage.inputTokens = Number(u.input_tokens ?? usage.inputTokens) || usage.inputTokens;
          usage.cacheReadTokens = Number(u.cache_read_input_tokens ?? usage.cacheReadTokens) || usage.cacheReadTokens;
        }
      } else if (ev.type === "content_block_start" && ev.content_block && typeof ev.content_block === "object") {
        const cb = ev.content_block as Record<string, unknown>;
        const idx = typeof ev.index === "number" ? ev.index : anthropicToolBuffers.size;
        if (cb.type === "tool_use" && typeof cb.name === "string") {
          anthropicToolBuffers.set(idx, {
            id: typeof cb.id === "string" && cb.id ? cb.id : `toolu_${idx}`,
            name: cb.name,
            args: "",
          });
        }
      } else if (ev.type === "content_block_delta" && ev.delta && typeof ev.delta === "object") {
        const delta = ev.delta as Record<string, unknown>;
        if (delta.type === "text_delta" && typeof delta.text === "string" && delta.text.length > 0) {
          fullText += delta.text;
          onDelta(delta.text);
        } else if (delta.type === "input_json_delta" && typeof delta.partial_json === "string") {
          const idx = typeof ev.index === "number" ? ev.index : 0;
          const entry = anthropicToolBuffers.get(idx);
          if (entry) entry.args += delta.partial_json;
        }
      } else if (ev.type === "message_delta") {
        if (ev.usage && typeof ev.usage === "object") {
          const u = ev.usage as Record<string, unknown>;
          usage.outputTokens = Number(u.output_tokens ?? usage.outputTokens) || usage.outputTokens;
        }
        const deltaStop =
          ev.delta && typeof ev.delta === "object" ? (ev.delta as Record<string, unknown>).stop_reason : undefined;
        if (deltaStop === "max_tokens") stopReason = "max_tokens";
        else if (deltaStop === "tool_use") stopReason = "tool_use";
      }
    } else {
      const choices = Array.isArray(ev.choices) ? (ev.choices as Array<Record<string, unknown>>) : [];
      const first = choices[0];
      if (first && typeof first === "object") {
        const delta = (first.delta && typeof first.delta === "object" ? first.delta : {}) as Record<string, unknown>;
        if (typeof delta.content === "string" && delta.content.length > 0) {
          fullText += delta.content;
          onDelta(delta.content);
        }
        if (Array.isArray(delta.tool_calls)) {
          for (const rawTcRaw of delta.tool_calls as unknown[]) {
            if (!rawTcRaw || typeof rawTcRaw !== "object" || Array.isArray(rawTcRaw)) continue;
            const rawTc = rawTcRaw as Record<string, unknown>;
            const idx = typeof rawTc.index === "number" ? rawTc.index : 0;
            const existing = openAiToolBuffers.get(idx) ?? {
              id: `call_${idx}`,
              name: "",
              args: "",
            };
            if (typeof rawTc.id === "string" && rawTc.id) existing.id = rawTc.id;
            const fn = (rawTc.function && typeof rawTc.function === "object" ? rawTc.function : {}) as Record<
              string,
              unknown
            >;
            if (typeof fn.name === "string" && fn.name) {
              if (!existing.name) {
                existing.name = fn.name;
              } else if (fn.name !== existing.name && !existing.name.endsWith(fn.name)) {
                existing.name += fn.name;
              }
            }
            if (typeof fn.arguments === "string") existing.args += fn.arguments;
            openAiToolBuffers.set(idx, existing);
          }
        }
        if (first.finish_reason === "length") stopReason = "max_tokens";
        else if (first.finish_reason === "tool_calls") stopReason = "tool_use";
      }
      if (ev.usage && typeof ev.usage === "object") {
        const u = ev.usage as Record<string, unknown>;
        usage.inputTokens = Number(u.prompt_tokens ?? u.inputTokens) || usage.inputTokens;
        usage.outputTokens = Number(u.completion_tokens ?? u.outputTokens) || usage.outputTokens;
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    let nlIdx = buffer.indexOf("\n");
    while (nlIdx !== -1) {
      const line = buffer.slice(0, nlIdx);
      buffer = buffer.slice(nlIdx + 1);
      processSseLine(line);
      nlIdx = buffer.indexOf("\n");
    }
  }
  for (const rem of buffer.split("\n")) {
    if (rem.trim()) processSseLine(rem);
  }

  const collectedTools: Array<Extract<ContentBlock, { type: "tool_use" }>> = [];
  if (style === "openai") {
    for (const [, tc] of [...openAiToolBuffers.entries()].sort((a, b) => a[0] - b[0])) {
      if (tc.name.trim()) {
        collectedTools.push({ type: "tool_use", id: tc.id, name: tc.name.trim(), input: safeParseJsonObject(tc.args) });
      }
    }
  } else if (style === "anthropic") {
    for (const [, tc] of [...anthropicToolBuffers.entries()].sort((a, b) => a[0] - b[0])) {
      if (tc.name.trim()) {
        collectedTools.push({ type: "tool_use", id: tc.id, name: tc.name.trim(), input: safeParseJsonObject(tc.args) });
      }
    }
  } else {
    collectedTools.push(...geminiToolUses);
  }

  if (collectedTools.length > 0) {
    stopReason = "tool_use";
  }
  const content: ContentBlock[] = [...(fullText ? [{ type: "text" as const, text: fullText }] : []), ...collectedTools];

  if (usage.inputTokens === 0) usage.inputTokens = 64;
  if (usage.outputTokens === 0) {
    usage.outputTokens = Math.max(8, Math.ceil((fullText.length + JSON.stringify(collectedTools).length) / 4));
  }
  return { text: fullText, content, stopReason, usage, model: modelUsed };
}

function parseRetryAfterSeconds(header: string | null): number | undefined {
  if (!header) return undefined;
  const num = Number(header.trim());
  if (Number.isFinite(num) && num > 0) return Math.min(Math.ceil(num), 3600);
  const dateMs = Date.parse(header);
  if (Number.isFinite(dateMs)) {
    const diffSec = Math.ceil((dateMs - Date.now()) / 1000);
    if (diffSec > 0) return Math.min(diffSec, 3600);
  }
  return undefined;
}

export async function performGatewayAttempt(input: {
  baseURL: string;
  style: GatewayStyle;
  preset?: string;
  apiKey: string;
  model: string;
  request: ModelRequest;
  onDelta: (chunk: string) => void;
  allowPrivate?: boolean;
  httpFetch?: typeof fetch;
}): Promise<{
  text: string;
  content: ContentBlock[];
  stopReason: StopReason;
  usage: ModelUsage;
  model: string;
  ttftMs: number;
}> {
  const started = Date.now();
  const allowPrivate = Boolean(
    input.allowPrivate ?? (process.env.MODEL_ENDPOINTS_PRIVATE === "true" || process.env.NODE_ENV === "test"),
  );
  const url = buildChatUrl(input.baseURL, input.style, input.model);
  await assertGatewayUrlSafe(url, allowPrivate);
  const fetcher = input.httpFetch ?? fetch;
  const maxTokens = Math.min(Math.max(input.request.maxTokens || 1024, 64), 8192);
  const headers = buildUpstreamHeaders({
    baseURL: input.baseURL,
    style: input.style,
    preset: input.preset,
    apiKey: input.apiKey,
    accept: "text/event-stream",
    includeContentType: true,
  });

  const openAiTools =
    !input.request.outputSchema && input.request.tools && input.request.tools.length > 0
      ? input.request.tools.map((t) => ({
          type: "function",
          function: { name: t.name, description: t.description, parameters: t.inputSchema },
        }))
      : undefined;

  const anthropicTools =
    !input.request.outputSchema && input.request.tools && input.request.tools.length > 0
      ? input.request.tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.inputSchema,
        }))
      : undefined;

  const body =
    input.style === "gemini"
      ? serializeGeminiPayload(input.request, maxTokens)
      : input.style === "anthropic"
        ? sanitizeAnthropicBody({
            model: input.model,
            system: [
              input.request.system ? systemText(input.request.system) : "",
              input.request.outputSchema ? "Return ONLY valid JSON matching the requested schema." : "",
            ]
              .filter(Boolean)
              .join("\n\n"),
            messages: serializeAnthropicMessages(input.request),
            max_tokens: maxTokens,
            stream: true,
            ...(anthropicTools ? { tools: anthropicTools } : {}),
          })
        : sanitizeOpenAiBody({
            model: input.model,
            messages: serializeOpenAiMessages(input.request),
            max_tokens: maxTokens,
            stream: true,
            stream_options: { include_usage: true },
            ...(openAiTools ? { tools: openAiTools } : {}),
            ...(input.request.outputSchema
              ? {
                  response_format: {
                    type: "json_schema",
                    json_schema: { name: "output", strict: true, schema: input.request.outputSchema },
                  },
                }
              : {}),
          });

  const timeoutSignal = AbortSignal.timeout(STREAM_TIMEOUT_MS);
  const combinedSignal = input.request.signal ? AbortSignal.any([input.request.signal, timeoutSignal]) : timeoutSignal;

  const res = await fetcher(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    redirect: "manual",
    signal: combinedSignal,
  });

  if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) {
    const error = new Error("Gateway upstream redirects are blocked") as GatewayHttpError;
    error.status = res.status || 302;
    throw error;
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    const error = new Error(errText.slice(0, 240) || `Gateway returned HTTP ${res.status}`) as GatewayHttpError;
    error.status = res.status;
    error.retryAfterSec = parseRetryAfterSeconds(res.headers.get("retry-after"));
    throw error;
  }

  let emittedAny = false;
  let ttftMs = 0;
  const streamed = await consumeSseResponse(res, input.style, (chunk) => {
    if (!emittedAny) {
      ttftMs = Date.now() - started;
      emittedAny = true;
    }
    input.onDelta(chunk);
  });
  if (!emittedAny && streamed.text) {
    ttftMs = Date.now() - started;
    input.onDelta(streamed.text);
  }
  return {
    text: streamed.text,
    content: streamed.content,
    stopReason: streamed.stopReason,
    usage: streamed.usage,
    model: streamed.model ?? input.model,
    ttftMs: ttftMs || Date.now() - started,
  };
}
