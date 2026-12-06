export type GatewayStyle = "openai" | "anthropic" | "gemini";

export interface GatewayPreset {
  id: string;
  label: string;
  style: GatewayStyle;
  baseURL: string;
  description: string;
  authKind: "bearer" | "x-api-key" | "x-goog-api-key";
}

export interface DiscoveredGatewayModel {
  id: string;
  label: string;
}

export interface ClientSetupSnippet {
  tool: "claude-code" | "codex" | "opencode" | "zed" | "curl";
  label: string;
  unix: string;
  powershell: string;
  prompt: string;
}

export const ZROUTE_GATEWAY_PRESETS: readonly GatewayPreset[] = [
  {
    id: "zroute-prod",
    label: "ZRoute Prod",
    style: "openai",
    baseURL: "https://api.zroute.ai/openai",
    description: "Official ZRoute OpenAI-compatible gateway with multi-account failover",
    authKind: "bearer",
  },
  {
    id: "zroute-dev",
    label: "ZRoute Dev",
    style: "openai",
    baseURL: "https://api-dev.zroute.ai/openai",
    description: "ZRoute staging gateway for integration checks",
    authKind: "bearer",
  },
  {
    id: "zroute-anthropic",
    label: "ZRoute Anthropic",
    style: "anthropic",
    baseURL: "https://api.zroute.ai/anthropic",
    description: "ZRoute Anthropic Messages protocol endpoint for Claude Code",
    authKind: "bearer",
  },
  {
    id: "gemini-free",
    label: "Gemini Free",
    style: "openai",
    baseURL: "https://credits.manifest.build",
    description: "Manifest credits OpenAI-compatible Gemini chat endpoint",
    authKind: "bearer",
  },
  {
    id: "gemini",
    label: "Gemini Native",
    style: "gemini",
    baseURL: "https://generativelanguage.googleapis.com",
    description: "Direct Google Gemini API via x-goog-api-key streamGenerateContent",
    authKind: "x-goog-api-key",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    style: "openai",
    baseURL: "https://openrouter.ai/api/v1",
    description: "Unified OpenAI-compatible model router with HTTP-Referer attribution",
    authKind: "bearer",
  },
  {
    id: "openai",
    label: "OpenAI",
    style: "openai",
    baseURL: "https://api.openai.com/v1",
    description: "Direct OpenAI Chat Completions API",
    authKind: "bearer",
  },
  {
    id: "anthropic",
    label: "Anthropic",
    style: "anthropic",
    baseURL: "https://api.anthropic.com",
    description: "Direct Anthropic Messages API with x-api-key",
    authKind: "x-api-key",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    style: "openai",
    baseURL: "https://api.deepseek.com",
    description: "DeepSeek public Chat Completions API",
    authKind: "bearer",
  },
  {
    id: "groq",
    label: "Groq",
    style: "openai",
    baseURL: "https://api.groq.com/openai/v1",
    description: "Groq ultra-fast LPU OpenAI-compatible inference",
    authKind: "bearer",
  },
  {
    id: "cerebras",
    label: "Cerebras",
    style: "openai",
    baseURL: "https://api.cerebras.ai/v1",
    description: "Cerebras Wafer-Scale OpenAI-compatible inference",
    authKind: "bearer",
  },
  {
    id: "xai",
    label: "xAI Grok",
    style: "openai",
    baseURL: "https://api.x.ai/v1",
    description: "Direct xAI API key Chat Completions endpoint",
    authKind: "bearer",
  },
  {
    id: "fireworks",
    label: "Fireworks AI",
    style: "openai",
    baseURL: "https://api.fireworks.ai/inference",
    description: "Fireworks AI OpenAI-compatible inference endpoint",
    authKind: "bearer",
  },
  {
    id: "custom-openai",
    label: "Custom OpenAI",
    style: "openai",
    baseURL: "https://",
    description: "Custom OpenAI-compatible HTTPS gateway endpoint",
    authKind: "bearer",
  },
  {
    id: "custom-anthropic",
    label: "Custom Anthropic",
    style: "anthropic",
    baseURL: "https://",
    description: "Custom Anthropic Messages HTTPS gateway endpoint",
    authKind: "x-api-key",
  },
];

const OPENAI_CHAT_ALLOWLIST = new Set([
  "model",
  "messages",
  "max_tokens",
  "max_completion_tokens",
  "temperature",
  "top_p",
  "n",
  "stream",
  "stream_options",
  "stop",
  "presence_penalty",
  "frequency_penalty",
  "logit_bias",
  "response_format",
  "seed",
  "tools",
  "tool_choice",
  "parallel_tool_calls",
  "user",
  "reasoning_effort",
]);

const ANTHROPIC_MESSAGES_ALLOWLIST = new Set([
  "model",
  "messages",
  "max_tokens",
  "system",
  "metadata",
  "stop_sequences",
  "stream",
  "temperature",
  "thinking",
  "tool_choice",
  "tools",
  "top_k",
  "top_p",
]);

const GEMINI_GENERATE_ALLOWLIST = new Set(["contents", "systemInstruction", "tools", "toolConfig", "generationConfig"]);

function pickAllowedFields(raw: Record<string, unknown>, allowlist: ReadonlySet<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined && allowlist.has(k)) {
      out[k] = v;
    }
  }
  return out;
}

export function sanitizeOpenAiBody(raw: Record<string, unknown>): Record<string, unknown> {
  return pickAllowedFields(raw, OPENAI_CHAT_ALLOWLIST);
}

export function sanitizeAnthropicBody(raw: Record<string, unknown>): Record<string, unknown> {
  return pickAllowedFields(raw, ANTHROPIC_MESSAGES_ALLOWLIST);
}

export function sanitizeGeminiBody(raw: Record<string, unknown>): Record<string, unknown> {
  return pickAllowedFields(raw, GEMINI_GENERATE_ALLOWLIST);
}

const GEMINI_FREE_NON_CHAT_RE =
  /(?:\*|(?:^|\/)aqs-|nano-banana|deep-research|computer-use|lyria|veo-|native-audio|audio-preview|image-generation|(?:^|\/)imagen|-image(?:$|-|\/)|live-preview|(?:^|\/|-)live-|embedding|robotics|tts|gemini-1\.5|gemini-2\.0-flash-001|gemini-2\.0-flash-lite|flash-lite-preview-\d|\/gemini-exp-|-exp-\d|learnlm|gemma-|omni-flash|customtools)/i;

export function isAllowedGeminiFreeModel(id: string): boolean {
  if (id.includes("*")) return false;
  const bare = id.slice(id.lastIndexOf("/") + 1);
  if (!bare.toLowerCase().startsWith("gemini-")) return false;
  return !GEMINI_FREE_NON_CHAT_RE.test(id);
}

export function formatGatewayDisplayLabel(rawLabel: string, preset?: string): string {
  const trimmed = rawLabel.trim();
  if (!trimmed) return trimmed;
  if (preset?.startsWith("zroute") && !trimmed.startsWith("ℤ ")) {
    return `ℤ ${trimmed}`;
  }
  return trimmed;
}

export function resolvePresetAuthKind(preset: string | undefined, style: GatewayStyle): GatewayPreset["authKind"] {
  const hit = preset ? ZROUTE_GATEWAY_PRESETS.find((p) => p.id === preset) : undefined;
  if (hit) return hit.authKind;
  if (style === "gemini") return "x-goog-api-key";
  if (style === "anthropic") return preset?.startsWith("zroute") ? "bearer" : "x-api-key";
  return "bearer";
}

export function buildClientSetupSnippets(opts: {
  baseURL: string;
  style: GatewayStyle;
  keyMask?: string;
  defaultModel?: string;
  preset?: string;
}): ClientSetupSnippet[] {
  const base = opts.baseURL.replace(/\/+$/, "") || "https://api.zroute.ai/openai";
  const openaiBase = opts.style === "anthropic" ? base.replace(/\/anthropic(?:\/v1)?$/, "/openai") : base;
  const anthropicBase = opts.style === "anthropic" ? base : base.replace(/\/openai(?:\/v1)?$/, "/anthropic");
  const modelId = opts.defaultModel?.trim() || "zroute/auto";
  const keyPlaceholder = opts.keyMask ? `<your-key:${opts.keyMask}>` : "<your-api-key>";
  const chatCompletionsUrl = /\/v1(?:beta\/openai)?$/i.test(openaiBase)
    ? `${openaiBase}/chat/completions`
    : `${openaiBase}/v1/chat/completions`;

  return [
    {
      tool: "claude-code",
      label: "Claude Code",
      unix: [
        `export ANTHROPIC_BASE_URL="${anthropicBase}"`,
        `export ANTHROPIC_AUTH_TOKEN="$ZROUTE_API_KEY" # ${keyPlaceholder}`,
        `export CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY=1`,
        `claude`,
      ].join("\n"),
      powershell: [
        `$env:ANTHROPIC_BASE_URL = "${anthropicBase}"`,
        `$env:ANTHROPIC_AUTH_TOKEN = $env:ZROUTE_API_KEY # ${keyPlaceholder}`,
        `$env:CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY = "1"`,
        `claude`,
      ].join("\n"),
      prompt: `Configure ~/.claude/settings.json with ANTHROPIC_BASE_URL="${anthropicBase}", ANTHROPIC_AUTH_TOKEN="$ZROUTE_API_KEY", and CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY="1", keeping existing personal modelPicker entries intact.`,
    },
    {
      tool: "codex",
      label: "Codex CLI",
      unix: [
        `cat >> ~/.codex/config.toml <<'EOF'`,
        `[model_providers.zroute]`,
        `name = "ZRoute"`,
        `base_url = "${openaiBase}"`,
        `model_catalog_url = "${openaiBase}/models"`,
        `experimental_bearer_token = "${keyPlaceholder}"`,
        `EOF`,
      ].join("\n"),
      powershell: [
        `Add-Content "$HOME\\.codex\\config.toml" @"`,
        `[model_providers.zroute]`,
        `name = "ZRoute"`,
        `base_url = "${openaiBase}"`,
        `model_catalog_url = "${openaiBase}/models"`,
        `experimental_bearer_token = "${keyPlaceholder}"`,
        `"@`,
      ].join("\n"),
      prompt: `Add [model_providers.zroute] to ~/.codex/config.toml pointing base_url to "${openaiBase}" and model_catalog_url to "${openaiBase}/models" without removing existing profiles.`,
    },
    {
      tool: "opencode",
      label: "OpenCode",
      unix: [
        `export OPENAI_BASE_URL="${openaiBase}"`,
        `export OPENAI_API_KEY="$ZROUTE_API_KEY" # ${keyPlaceholder}`,
        `opencode`,
      ].join("\n"),
      powershell: [
        `$env:OPENAI_BASE_URL = "${openaiBase}"`,
        `$env:OPENAI_API_KEY = $env:ZROUTE_API_KEY # ${keyPlaceholder}`,
        `opencode`,
      ].join("\n"),
      prompt: `Configure OpenCode custom OpenAI-compatible provider "zroute" pointing to "${openaiBase}" with model "${modelId}" and key from $ZROUTE_API_KEY.`,
    },
    {
      tool: "zed",
      label: "Zed",
      unix: [
        `export ZROUTE_API_KEY="${keyPlaceholder}"`,
        `# In ~/.config/zed/settings.json:`,
        `# "language_models": { "openai_compatible": { "zroute": { "api_url": "${openaiBase}" } } }`,
      ].join("\n"),
      powershell: [
        `$env:ZROUTE_API_KEY = "${keyPlaceholder}"`,
        `# In %APPDATA%\\Zed\\settings.json add zroute api_url "${openaiBase}"`,
      ].join("\n"),
      prompt: `Register "language_models.openai_compatible.zroute" in Zed settings.json with "api_url": "${openaiBase}" and prompt me to export ZROUTE_API_KEY.`,
    },
    {
      tool: "curl",
      label: "Direct API",
      unix: [
        `curl -fsS "${chatCompletionsUrl}" \\`,
        `  -H "Authorization: Bearer $ZROUTE_API_KEY" \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -d '{"model":"${modelId}","messages":[{"role":"user","content":"Check readiness"}]}'`,
      ].join("\n"),
      powershell: [
        `Invoke-RestMethod -Uri "${chatCompletionsUrl}" -Method Post \\`,
        `  -Headers @{ Authorization = "Bearer $env:ZROUTE_API_KEY" } \\`,
        `  -ContentType "application/json" \\`,
        `  -Body '{"model":"${modelId}","messages":[{"role":"user","content":"Check readiness"}]}'`,
      ].join("\n"),
      prompt: `Send an OpenAI-compatible chat request to "${chatCompletionsUrl}" using model "${modelId}" and Bearer authentication from $ZROUTE_API_KEY.`,
    },
  ];
}
