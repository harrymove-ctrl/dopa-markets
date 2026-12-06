import { useMachines } from "@agenteschat/client";
import {
  Alert,
  Button,
  Card,
  CardFooter,
  CardHeader,
  Chip,
  FactStrip,
  Input,
  Segmented,
  Select,
  Textarea,
} from "@agenteschat/ui";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";

export type GatewayStyle = "openai" | "anthropic" | "gemini";

export interface GatewayModelEntry {
  id: string;
  label: string;
}

export interface GatewayPresetPublic {
  id: string;
  label: string;
  style: GatewayStyle;
  baseURL: string;
  description: string;
  authKind?: "bearer" | "x-api-key" | "x-goog-api-key";
  defaultModel?: string;
  fastModel?: string;
  models?: string[];
}

export interface GatewayAccountPublic {
  id: string;
  label: string;
  preset: string;
  style: GatewayStyle;
  baseURL: string;
  keyMask: string;
  defaultModel: string;
  discoveredModels: GatewayModelEntry[];
  priority: number;
  enabled: boolean;
  source: "db" | "env";
  status: "healthy" | "auth_error";
  statusDetail: string | null;
  capacity: "ready" | "paused_rate_limit" | "manual_paused";
  cooldownRemainingSec: number;
  totalTurns: number;
  totalFailovers: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  lastLatencyMs: number | null;
  lastModel: string | null;
  lastError: string | null;
}

export interface RoutingTarget {
  accountId: string;
  model: string;
}

export interface RoutingTierConfig {
  primary: RoutingTarget | null;
  fallbacks: RoutingTarget[];
}

export interface GatewayRoutingTiers {
  default: RoutingTierConfig;
  fast: RoutingTierConfig;
  coding: RoutingTierConfig;
}

export type SetupSnippetTool = "claude-code" | "codex" | "opencode" | "zed" | "curl";

export interface ClientSetupSnippet {
  tool: SetupSnippetTool;
  label: string;
  unix: string;
  powershell: string;
  prompt: string;
}

export interface GatewayPublicResponse {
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
  discoveredModels: GatewayModelEntry[];
  enabled: boolean;
  updatedAt: string | null;
  stats: {
    totalLiveTurns: number;
    totalFailovers: number;
    lastModel: string | null;
    lastLatencyMs: number | null;
    lastTurnAt: string | null;
    lastError: string | null;
  };
  presets: GatewayPresetPublic[];
  accounts?: GatewayAccountPublic[];
  routing?: GatewayRoutingTiers;
  setupSnippets?: ClientSetupSnippet[];
  canMintGeminiFree?: boolean;
}

export interface PlaygroundColumnResult {
  label: string;
  accountId: string;
  preset: string;
  model: string;
  ok: boolean;
  live: boolean;
  reply: string;
  ttftMs: number | null;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  failoverCount: number;
  error?: string;
}

interface ZRouteGatewayPanelProps {
  orgId: string;
  gateway: GatewayPublicResponse | undefined;
  onGatewayUpdated: () => void;
}

const EMPTY_ROUTING: GatewayRoutingTiers = {
  default: { primary: null, fallbacks: [] },
  fast: { primary: null, fallbacks: [] },
  coding: { primary: null, fallbacks: [] },
};

const TIER_META: Array<{ key: keyof GatewayRoutingTiers; title: string; role: string }> = [
  { key: "default", title: "Default", role: "General team threads & reasoning" },
  { key: "fast", title: "Fast / Router", role: "Intake routing, short replies & triage" },
  { key: "coding", title: "Coding (@ada)", role: "PR reviews, test runs & worktree patches" },
];

type SnippetMode = "unix" | "powershell" | "prompt";

async function readErrorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: string } | string; message?: string };
    if (typeof body?.error === "string") return body.error;
    if (body?.error?.message) return body.error.message;
    if (body?.message) return body.message;
  } catch {
    // ignore non-json error payloads
  }
  return `Request failed (${res.status})`;
}

function formatModelLabel(modelId: string, preset?: string, label?: string): string {
  const base = (label && label.trim()) || modelId;
  if (!base) return base;
  if (preset?.startsWith("zroute") && !base.startsWith("ℤ ")) {
    return `ℤ ${base}`;
  }
  return base;
}

export function ZRouteGatewayPanel({ orgId, gateway, onGatewayUpdated }: ZRouteGatewayPanelProps) {
  const [gwSynced, setGwSynced] = useState(false);
  const [gwPreset, setGwPreset] = useState("zroute-prod");
  const [gwStyle, setGwStyle] = useState<GatewayStyle>("openai");
  const [gwBaseUrl, setGwBaseUrl] = useState("https://api.zroute.ai/openai");
  const [gwAccountLabel, setGwAccountLabel] = useState("ZRoute Prod");
  const [gwApiKey, setGwApiKey] = useState("");
  const [gwModel, setGwModel] = useState("");
  const [gwFastModel, setGwFastModel] = useState("");
  const [gwDiscovered, setGwDiscovered] = useState<GatewayModelEntry[]>([]);
  const [gwBanner, setGwBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const [routingDraft, setRoutingDraft] = useState<GatewayRoutingTiers>(EMPTY_ROUTING);
  const [routingSynced, setRoutingSynced] = useState(false);
  const [fallbackDraftTarget, setFallbackDraftTarget] = useState<Record<string, string>>({
    default: "",
    fast: "",
    coding: "",
  });

  const [pgPrompt, setPgPrompt] = useState(
    "Summarize why protocol normalization and multi-account failover matter for AI staff teammates in 2 concise sentences.",
  );
  const [pgSystem, setPgSystem] = useState("");
  const [pgTargets, setPgTargets] = useState<[string, string, string]>(["auto", "auto", "auto"]);
  const [pgResults, setPgResults] = useState<PlaygroundColumnResult[] | null>(null);

  const [snippetTool, setSnippetTool] = useState<SetupSnippetTool>("claude-code");
  const [snippetMode, setSnippetMode] = useState<SnippetMode>("unix");
  const [copiedId, setCopiedId] = useState<"snippet" | "byoc-curl" | "byoc-bun" | null>(null);
  const machinesQuery = useMachines(orgId);
  const machines = machinesQuery.data ?? [];
  const onlineMachineCount = machines.filter((m) => m.online).length;
  const pairedOrigin =
    typeof window !== "undefined" ? window.location.origin : "https://ergo-zen-poc-production.up.railway.app";
  const byocInstallCmd = `curl -fsSL ${pairedOrigin}/api/machines/install.sh | sh`;
  const byocBunCmd = `bun apps/server/runner/main.ts pair --server ${pairedOrigin}`;

  const accounts = gateway?.accounts ?? [];
  const presets = gateway?.presets ?? [];
  const snippets = gateway?.setupSnippets ?? [];
  const activePresetObj = presets.find((p) => p.id === gwPreset);

  useEffect(() => {
    if (!gateway || gwSynced) return;
    setGwPreset(gateway.preset || "zroute-prod");
    setGwStyle(gateway.style || "openai");
    setGwBaseUrl(gateway.baseURL || "https://api.zroute.ai/openai");
    setGwModel(gateway.defaultModel || "");
    setGwFastModel(gateway.fastModel || "");
    setGwDiscovered(gateway.discoveredModels ?? []);
    const matchedPreset = gateway.presets.find((p) => p.id === gateway.preset);
    if (matchedPreset) setGwAccountLabel(matchedPreset.label);
    setGwSynced(true);
  }, [gateway, gwSynced]);

  useEffect(() => {
    if (!gateway?.routing || routingSynced) return;
    setRoutingDraft(gateway.routing);
    setRoutingSynced(true);
  }, [gateway?.routing, routingSynced]);

  useEffect(() => {
    const first = snippets[0];
    if (first && !snippets.some((s) => s.tool === snippetTool)) {
      setSnippetTool(first.tool);
    }
  }, [snippets, snippetTool]);

  const modelOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of gwDiscovered) {
      map.set(item.id, formatModelLabel(item.id, gwPreset, item.label));
    }
    for (const m of activePresetObj?.models ?? []) {
      if (!map.has(m)) map.set(m, formatModelLabel(m, gwPreset));
    }
    if (gwModel.trim() && !map.has(gwModel.trim())) {
      map.set(gwModel.trim(), formatModelLabel(gwModel.trim(), gwPreset));
    }
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [gwDiscovered, activePresetObj, gwPreset, gwModel]);

  const refreshGateway = () => {
    setGwSynced(false);
    setRoutingSynced(false);
    onGatewayUpdated();
  };

  const probeMutation = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/gateway/probe`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseURL: gwBaseUrl,
          style: gwStyle,
          preset: gwPreset,
          apiKey: gwApiKey.trim() || undefined,
          useSavedKey: !gwApiKey.trim() && Boolean(gateway?.hasKey),
        }),
      });
      if (!res.ok) throw new Error(await readErrorMessage(res));
      const data = (await res.json()) as {
        ok: boolean;
        status: number;
        latencyMs?: number;
        models?: GatewayModelEntry[];
        error?: string;
      };
      if (!data.ok) {
        throw new Error(data.error ?? `Discovery failed (${data.status})`);
      }
      return {
        models: data.models ?? [],
        latencyMs: data.latencyMs ?? 0,
      };
    },
    onSuccess: (data) => {
      setGwDiscovered(data.models);
      const firstModel = data.models[0];
      if (!gwModel.trim() && firstModel) {
        setGwModel(firstModel.id);
      }
      setGwBanner({
        ok: true,
        text: `Discovered ${data.models.length} models in ${data.latencyMs}ms from ${gwBaseUrl}. Pick a model and click Save & Activate.`,
      });
    },
    onError: (err) => {
      setGwBanner({ ok: false, text: err instanceof Error ? err.message : "Probe failed" });
    },
  });

  const savePrimaryMutation = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/gateway`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preset: gwPreset,
          style: gwStyle,
          baseURL: gwBaseUrl,
          apiKey: gwApiKey.trim() || undefined,
          defaultModel: gwModel.trim() || undefined,
          fastModel: gwFastModel.trim() || undefined,
          discoveredModels: gwDiscovered,
          enabled: true,
        }),
      });
      if (!res.ok) throw new Error(await readErrorMessage(res));
      return res.json() as Promise<GatewayPublicResponse>;
    },
    onSuccess: (data) => {
      setGwApiKey("");
      setGwBanner({
        ok: true,
        text: data.live
          ? `Live AI activated on ${data.defaultModel || "auto-catalog"} (${data.preset}). Channel replies now use this gateway.`
          : "Primary gateway configuration saved.",
      });
      refreshGateway();
    },
    onError: (err) => {
      setGwBanner({ ok: false, text: err instanceof Error ? err.message : "Failed to save gateway" });
    },
  });

  const addPoolAccountMutation = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/gateway/accounts`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: gwAccountLabel.trim() || activePresetObj?.label || gwPreset,
          preset: gwPreset,
          style: gwStyle,
          baseURL: gwBaseUrl,
          apiKey: gwApiKey.trim() || undefined,
          defaultModel: gwModel.trim() || undefined,
          discoveredModels: gwDiscovered,
          priority: Math.max(10, (accounts.length + 1) * 10),
          enabled: true,
        }),
      });
      if (!res.ok) throw new Error(await readErrorMessage(res));
      return res.json() as Promise<GatewayPublicResponse>;
    },
    onSuccess: () => {
      setGwApiKey("");
      setGwBanner({
        ok: true,
        text: `Added "${gwAccountLabel.trim() || gwPreset}" to the provider failover pool.`,
      });
      refreshGateway();
    },
    onError: (err) => {
      setGwBanner({ ok: false, text: err instanceof Error ? err.message : "Failed to add pool account" });
    },
  });

  const testChatMutation = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/gateway/test-chat`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Reply concisely with one sentence confirming which model and bridge handled this request.",
        }),
      });
      if (!res.ok) throw new Error(await readErrorMessage(res));
      const data = (await res.json()) as {
        ok: boolean;
        reply?: string;
        model?: string;
        latencyMs?: number;
        failoverCount?: number;
        receiptId?: string;
        error?: string;
      };
      if (!data.ok) {
        throw new Error(data.error ?? "Live test failed");
      }
      return data;
    },
    onSuccess: (data) => {
      const sampleText = data.reply ?? "";
      setGwBanner({
        ok: true,
        text: `Reply verified in ${data.latencyMs ?? 0}ms on ${data.model ?? "gateway"} (failovers: ${data.failoverCount ?? 0}): ${sampleText.slice(0, 140)}`,
      });
      onGatewayUpdated();
    },
    onError: (err) => {
      setGwBanner({ ok: false, text: err instanceof Error ? err.message : "Live test chat failed" });
    },
  });

  const resetMutation = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/gateway`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error(await readErrorMessage(res));
      return res.json() as Promise<GatewayPublicResponse>;
    },
    onSuccess: () => {
      setGwApiKey("");
      setGwDiscovered([]);
      setPgResults(null);
      setGwBanner({ ok: true, text: "Gateway reset to workspace defaults." });
      refreshGateway();
    },
    onError: (err) => {
      setGwBanner({ ok: false, text: err instanceof Error ? err.message : "Reset failed" });
    },
  });

  const syncAccountMutation = useMutation({
    meta: { silent: true },
    mutationFn: async (accountId: string) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/gateway/accounts/${accountId}/sync`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error(await readErrorMessage(res));
      return res.json();
    },
    onSuccess: () => {
      setGwBanner({ ok: true, text: "Account catalog synced and auth health refreshed." });
      refreshGateway();
    },
    onError: (err) => {
      setGwBanner({ ok: false, text: err instanceof Error ? err.message : "Account sync failed" });
    },
  });

  const stateAccountMutation = useMutation({
    meta: { silent: true },
    mutationFn: async (payload: {
      accountId: string;
      enabled?: boolean;
      clearAuthError?: boolean;
      clearCooldown?: boolean;
    }) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/gateway/accounts/${payload.accountId}/state`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: payload.enabled,
          clearAuthError: payload.clearAuthError,
          clearCooldown: payload.clearCooldown,
        }),
      });
      if (!res.ok) throw new Error(await readErrorMessage(res));
      return res.json();
    },
    onSuccess: () => {
      setGwBanner({ ok: true, text: "Account capacity state updated." });
      refreshGateway();
    },
    onError: (err) => {
      setGwBanner({ ok: false, text: err instanceof Error ? err.message : "Failed to update account state" });
    },
  });

  const deleteAccountMutation = useMutation({
    meta: { silent: true },
    mutationFn: async (accountId: string) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/gateway/accounts/${accountId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error(await readErrorMessage(res));
      return res.json();
    },
    onSuccess: () => {
      setGwBanner({ ok: true, text: "Removed account from failover pool." });
      refreshGateway();
    },
    onError: (err) => {
      setGwBanner({ ok: false, text: err instanceof Error ? err.message : "Failed to remove account" });
    },
  });

  const saveRoutingMutation = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/gateway/routing`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(routingDraft),
      });
      if (!res.ok) throw new Error(await readErrorMessage(res));
      return res.json();
    },
    onSuccess: () => {
      setGwBanner({ ok: true, text: "Saved Default, Fast, and Coding tier routing policy." });
      refreshGateway();
    },
    onError: (err) => {
      setGwBanner({ ok: false, text: err instanceof Error ? err.message : "Failed to save routing tiers" });
    },
  });

  const playgroundMutation = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const columns = pgTargets
        .map((target, idx) => {
          if (!target || target === "auto") return null;
          const acc = accounts.find((a) => a.id === target);
          return {
            label: acc ? acc.label : `Target ${idx + 1}`,
            accountId: target,
            model: acc?.defaultModel || undefined,
          };
        })
        .filter((item): item is { label: string; accountId: string; model: string | undefined } => item !== null);

      const res = await fetch(`/api/app/organizations/${orgId}/zen/gateway/playground`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: pgPrompt.trim(),
          system: pgSystem.trim() || undefined,
          columns: columns.length > 0 ? columns : undefined,
        }),
      });
      if (!res.ok) throw new Error(await readErrorMessage(res));
      return res.json() as Promise<{ live: boolean; columns: PlaygroundColumnResult[] }>;
    },
    onSuccess: (data) => {
      setPgResults(data.columns ?? []);
    },
    onError: (err) => {
      setGwBanner({ ok: false, text: err instanceof Error ? err.message : "Playground comparison failed" });
    },
  });

  const mintGeminiMutation = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/gateway/mint-gemini-free`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error(await readErrorMessage(res));
      return res.json();
    },
    onSuccess: () => {
      setGwBanner({ ok: true, text: "Minted Gemini Free virtual key and added it to the pool." });
      refreshGateway();
    },
    onError: (err) => {
      setGwBanner({ ok: false, text: err instanceof Error ? err.message : "Gemini Free mint failed" });
    },
  });

  const handleSelectPreset = (p: GatewayPresetPublic) => {
    setGwPreset(p.id);
    setGwStyle(p.style);
    if (p.baseURL) setGwBaseUrl(p.baseURL);
    setGwAccountLabel(p.label);
    if (p.defaultModel) setGwModel(p.defaultModel);
    if (p.fastModel) setGwFastModel(p.fastModel);
    setGwBanner(null);
  };

  const accountSelectOptions = useMemo(() => {
    return [
      { value: "__auto__", label: "Auto (priority + healthy pool)" },
      ...accounts.map((acc) => ({
        value: acc.id,
        label: `${acc.label} (${acc.style})`,
      })),
    ];
  }, [accounts]);

  const updateTierPrimary = (tierKey: keyof GatewayRoutingTiers, accountId: string) => {
    setRoutingDraft((prev) => {
      const acc = accounts.find((a) => a.id === accountId);
      const current = prev[tierKey];
      const nextPrimary =
        accountId === "__auto__" || !accountId
          ? null
          : {
              accountId,
              model:
                current.primary?.accountId === accountId && current.primary.model
                  ? current.primary.model
                  : (acc?.defaultModel ?? gateway?.defaultModel ?? "gpt-4.1-mini"),
            };
      return {
        ...prev,
        [tierKey]: { ...current, primary: nextPrimary },
      };
    });
  };

  const updateTierPrimaryModel = (tierKey: keyof GatewayRoutingTiers, model: string) => {
    setRoutingDraft((prev) => {
      const current = prev[tierKey];
      if (!current.primary) return prev;
      return {
        ...prev,
        [tierKey]: {
          ...current,
          primary: { ...current.primary, model },
        },
      };
    });
  };

  const addTierFallback = (tierKey: keyof GatewayRoutingTiers) => {
    const accountId = fallbackDraftTarget[tierKey];
    if (!accountId || accountId === "__auto__") return;
    const acc = accounts.find((a) => a.id === accountId);
    if (!acc) return;
    setRoutingDraft((prev) => {
      const current = prev[tierKey];
      if (current.fallbacks.length >= 5) return prev;
      if (current.fallbacks.some((f) => f.accountId === accountId)) return prev;
      return {
        ...prev,
        [tierKey]: {
          ...current,
          fallbacks: [...current.fallbacks, { accountId, model: acc.defaultModel || "gpt-4.1-mini" }],
        },
      };
    });
    setFallbackDraftTarget((prev) => ({ ...prev, [tierKey]: "" }));
  };

  const removeTierFallback = (tierKey: keyof GatewayRoutingTiers, idx: number) => {
    setRoutingDraft((prev) => ({
      ...prev,
      [tierKey]: {
        ...prev[tierKey],
        fallbacks: prev[tierKey].fallbacks.filter((_, i) => i !== idx),
      },
    }));
  };

  const activeSnippet = snippets.find((s) => s.tool === snippetTool) ?? snippets[0];
  const snippetText = activeSnippet ? activeSnippet[snippetMode] : "";

  const copyWithFeedback = async (text: string, id: "snippet" | "byoc-curl" | "byoc-bun") => {
    if (!text || typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      setCopiedId(null);
    }
  };

  const healthyCount = accounts.filter((a) => a.status === "healthy" && a.capacity === "ready").length;
  const totalTurns = gateway?.stats.totalLiveTurns ?? 0;
  const totalFailovers = gateway?.stats.totalFailovers ?? 0;
  const displayLatencyMs = gateway?.stats.lastLatencyMs ?? 0;

  return (
    <div className="st-stack">
      <Card padded data-testid="zen-zroute-gateway-card">
        <CardHeader
          icon="plug"
          title="ZRoute Multi-Provider Gateway"
          subtitle="Connect ZRoute Cloud, Gemini Free, OpenRouter, OpenAI, Anthropic, Groq, Cerebras, or custom upstream endpoints."
          action={
            <Chip icon="plug" tone={gateway?.live ? "done" : "waiting"}>
              {gateway?.live ? `Live · ${healthyCount}/${Math.max(1, accounts.length)} Ready` : "Demo Fallback"}
            </Chip>
          }
        />

        <FactStrip
          facts={[
            {
              key: "status",
              icon: "shield",
              label: "Mode",
              value: gateway?.live ? `Live (${gateway.source})` : "Deterministic Demo",
              tone: gateway?.live ? "done" : "waiting",
            },
            {
              key: "pool",
              icon: "layers",
              label: "Pool Accounts",
              value: `${healthyCount} ready / ${accounts.length} total`,
            },
            {
              key: "model",
              icon: "code",
              label: "Primary Model",
              value: gateway?.defaultModel ? formatModelLabel(gateway.defaultModel, gateway.preset) : "Auto-catalog",
            },
            {
              key: "calls",
              icon: "bolt",
              label: "Gateway Stats",
              value: `${totalTurns} turns · ${displayLatencyMs}ms · ${totalFailovers} failovers`,
            },
          ]}
        />

        <div className="st-gateway-presets">
          {presets.map((p) => (
            <Button
              key={p.id}
              size="sm"
              variant={gwPreset === p.id ? "primary" : "default"}
              data-testid={`gateway-preset-${p.id}`}
              onClick={() => handleSelectPreset(p)}
            >
              {p.label}
            </Button>
          ))}
        </div>
        {activePresetObj?.description && <p className="st-preset-desc">{activePresetObj.description}</p>}

        <div className="st-gateway-grid">
          <div>
            <label className="st-field-label" htmlFor="gw-base-url">
              Upstream Base URL
            </label>
            <Input
              id="gw-base-url"
              data-testid="gateway-base-url"
              value={gwBaseUrl}
              onChange={(e) => setGwBaseUrl(e.target.value)}
              placeholder="https://api.zroute.ai/openai"
            />
          </div>

          <div>
            <span className="st-field-label">Protocol Bridge</span>
            <div className="st-row-actions">
              {(["openai", "anthropic", "gemini"] as GatewayStyle[]).map((style) => (
                <Button
                  key={style}
                  size="sm"
                  variant={gwStyle === style ? "primary" : "default"}
                  data-testid={`gateway-style-${style}`}
                  onClick={() => setGwStyle(style)}
                >
                  {style === "openai" ? "OpenAI" : style === "anthropic" ? "Anthropic" : "Gemini"}
                </Button>
              ))}
            </div>
          </div>

          <div>
            <label className="st-field-label" htmlFor="gw-account-label">
              Account Label
            </label>
            <Input
              id="gw-account-label"
              data-testid="gateway-account-label"
              value={gwAccountLabel}
              onChange={(e) => setGwAccountLabel(e.target.value)}
              placeholder="Team Primary / Backup Key"
            />
          </div>

          <div>
            <label className="st-field-label" htmlFor="gw-api-key">
              API Key {gateway?.keyMask ? `(saved: ${gateway.keyMask})` : ""}
            </label>
            <Input
              id="gw-api-key"
              type="password"
              data-testid="gateway-api-key"
              value={gwApiKey}
              onChange={(e) => setGwApiKey(e.target.value)}
              placeholder={gateway?.hasKey ? "Leave blank to keep saved encrypted key" : "Paste provider API key"}
            />
          </div>

          <div>
            <label className="st-field-label" htmlFor="gw-model">
              Active Model
            </label>
            <Input
              id="gw-model"
              data-testid="gateway-model"
              value={gwModel}
              onChange={(e) => setGwModel(e.target.value)}
              placeholder="claude-sonnet-4-6 / gpt-4.1-mini / gemini-2.5-flash"
            />
          </div>

          <div>
            <span className="st-field-label">Model Catalog</span>
            <Select
              aria-label="Model catalog"
              value={modelOptions.some((o) => o.value === gwModel) ? gwModel : undefined}
              onValueChange={(val) => {
                if (val) setGwModel(val);
              }}
              placeholder={modelOptions.length ? "Select normalized model" : "Click Discover Models"}
              options={modelOptions}
            />
          </div>
        </div>

        <div className="st-gateway-actions">
          <Button
            size="sm"
            variant="default"
            icon="search"
            data-testid="gateway-probe-btn"
            loading={probeMutation.isPending}
            onClick={() => probeMutation.mutate()}
          >
            Discover Models
          </Button>
          <Button
            size="sm"
            variant="primary"
            icon="check"
            data-testid="gateway-save-btn"
            loading={savePrimaryMutation.isPending}
            onClick={() => savePrimaryMutation.mutate()}
          >
            Save &amp; Activate Live Chat
          </Button>
          <Button
            size="sm"
            variant="default"
            icon="plus"
            data-testid="gateway-add-pool-btn"
            loading={addPoolAccountMutation.isPending}
            onClick={() => addPoolAccountMutation.mutate()}
          >
            Add to Pool
          </Button>
          <Button
            size="sm"
            variant="default"
            icon="play"
            data-testid="gateway-test-btn"
            loading={testChatMutation.isPending}
            onClick={() => testChatMutation.mutate()}
          >
            Test Live Reply
          </Button>
          {gateway?.canMintGeminiFree && (
            <Button
              size="sm"
              variant="default"
              icon="key"
              data-testid="gateway-mint-gemini-btn"
              loading={mintGeminiMutation.isPending}
              onClick={() => mintGeminiMutation.mutate()}
            >
              Mint Gemini Free Key
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            icon="refresh"
            data-testid="gateway-reset-btn"
            loading={resetMutation.isPending}
            onClick={() => resetMutation.mutate()}
          >
            Reset to Demo
          </Button>
        </div>

        {gwBanner && (
          <Alert tone={gwBanner.ok ? "neutral" : "danger"} className="st-gateway-alert">
            {gwBanner.text}
          </Alert>
        )}

        <CardFooter>
          Strict allowlist body sanitization strips unsupported bridge keys before forwarding; all saved keys use
          AES-256-GCM envelope sealing at rest.
        </CardFooter>
      </Card>

      <Card padded data-testid="gateway-pool-list">
        <CardHeader
          icon="layers"
          title="Provider Account Pool"
          subtitle="Health Status and Rate-Limit Capacity stay independent so temporary HTTP 429 cooldowns fail over without marking healthy credentials invalid."
          action={
            <Chip icon="layers" tone={healthyCount > 0 ? "done" : "neutral"}>
              {healthyCount} Healthy · {accounts.length} Configured
            </Chip>
          }
        />

        {accounts.length === 0 ? (
          <div className="st-pool-empty">
            <p className="st-empty-copy">
              No live pool credentials configured yet. Add any key above to enable live prioritized failover across
              OpenAI, Anthropic, and Gemini bridges.
            </p>
          </div>
        ) : (
          <div className="st-pool-list">
            {accounts.map((acc) => {
              const cooldownText =
                acc.capacity === "paused_rate_limit" && acc.cooldownRemainingSec > 0
                  ? `Cooldown ${acc.cooldownRemainingSec}s remaining`
                  : null;
              return (
                <div key={acc.id} className="st-pool-row">
                  <div className="st-pool-main">
                    <div className="st-pool-head">
                      <strong className="st-pool-title">{acc.label}</strong>
                      <Chip
                        icon={acc.status === "healthy" ? "check" : "alert"}
                        tone={acc.status === "healthy" ? "done" : "waiting"}
                      >
                        {acc.status === "healthy" ? "Healthy" : "Auth Error"}
                      </Chip>
                      <Chip
                        icon={acc.capacity === "ready" ? "bolt" : "pause"}
                        tone={
                          acc.capacity === "ready"
                            ? "done"
                            : acc.capacity === "paused_rate_limit"
                              ? "waiting"
                              : "neutral"
                        }
                      >
                        {acc.capacity === "ready"
                          ? "Ready"
                          : acc.capacity === "paused_rate_limit"
                            ? "Rate Limited"
                            : "Paused"}
                      </Chip>
                    </div>
                    <p className="st-pool-meta">
                      {acc.preset} · {acc.style.toUpperCase()} ·{" "}
                      {formatModelLabel(acc.defaultModel || "auto", acc.preset)} · {acc.keyMask || "env key"} ·{" "}
                      {acc.source === "env" ? "Env Auto" : "Saved Vault"} · {acc.totalTurns} turns ·{" "}
                      {acc.totalFailovers} failovers · {acc.lastLatencyMs ?? 0}ms
                    </p>
                    {(acc.statusDetail || cooldownText) && (
                      <p className="st-pool-note">
                        {acc.statusDetail ? `Auth detail: ${acc.statusDetail}` : cooldownText}
                      </p>
                    )}
                  </div>

                  <div className="st-pool-actions">
                    <Button
                      size="sm"
                      variant="default"
                      icon="refresh"
                      loading={syncAccountMutation.isPending}
                      onClick={() => syncAccountMutation.mutate(acc.id)}
                    >
                      Sync
                    </Button>
                    {acc.source !== "env" && (
                      <Button
                        size="sm"
                        variant="default"
                        icon={acc.enabled ? "pause" : "play"}
                        loading={stateAccountMutation.isPending}
                        onClick={() =>
                          stateAccountMutation.mutate({
                            accountId: acc.id,
                            enabled: !acc.enabled,
                          })
                        }
                      >
                        {acc.enabled ? "Pause" : "Resume"}
                      </Button>
                    )}
                    {acc.status === "auth_error" && (
                      <Button
                        size="sm"
                        variant="default"
                        onClick={() =>
                          stateAccountMutation.mutate({
                            accountId: acc.id,
                            clearAuthError: true,
                          })
                        }
                      >
                        Clear Error
                      </Button>
                    )}
                    {acc.capacity === "paused_rate_limit" && (
                      <Button
                        size="sm"
                        variant="default"
                        onClick={() =>
                          stateAccountMutation.mutate({
                            accountId: acc.id,
                            clearCooldown: true,
                          })
                        }
                      >
                        Clear Cooldown
                      </Button>
                    )}
                    {acc.source !== "env" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="trash"
                        aria-label={`Remove ${acc.label}`}
                        onClick={() => deleteAccountMutation.mutate(acc.id)}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card padded data-testid="gateway-routing-card">
        <CardHeader
          icon="swap"
          title="Routing Tiers & Fallback Chains"
          subtitle="Pin primary account + model for Default, Fast, and Coding staff workloads, with up to 5 ordered fallback hops."
          action={
            <Button
              size="sm"
              variant="primary"
              icon="check"
              data-testid="gateway-routing-save-btn"
              loading={saveRoutingMutation.isPending}
              onClick={() => saveRoutingMutation.mutate()}
            >
              Save Routing Tiers
            </Button>
          }
        />

        <div className="st-tier-list">
          {TIER_META.map((tier) => {
            const cfg = routingDraft[tier.key];
            const primaryValue = cfg.primary?.accountId ?? "__auto__";
            const availableFallbacks = accounts.filter(
              (a) => a.id !== primaryValue && !cfg.fallbacks.some((f) => f.accountId === a.id),
            );
            return (
              <div key={tier.key} className="st-tier-row" data-testid={`gateway-tier-${tier.key}`}>
                <div className="st-tier-head">
                  <strong>{tier.title}</strong>
                  <span className="st-tier-role">{tier.role}</span>
                </div>

                <div className="st-tier-controls">
                  <div>
                    <span className="st-field-label">Primary Account</span>
                    <Select
                      size="sm"
                      aria-label={`${tier.title} primary account`}
                      value={primaryValue}
                      onValueChange={(val) => updateTierPrimary(tier.key, val)}
                      options={accountSelectOptions}
                    />
                  </div>
                  <div>
                    <label className="st-field-label" htmlFor={`tier-model-${tier.key}`}>
                      Target Model Override
                    </label>
                    <Input
                      id={`tier-model-${tier.key}`}
                      disabled={!cfg.primary}
                      value={cfg.primary?.model ?? ""}
                      onChange={(e) => updateTierPrimaryModel(tier.key, e.target.value)}
                      placeholder={cfg.primary ? "Provider model id" : "Uses Auto pool default"}
                    />
                  </div>
                </div>

                <div className="st-tier-fallbacks">
                  <span className="st-field-label">Fallbacks ({cfg.fallbacks.length}/5)</span>
                  <div className="st-fallback-row">
                    {cfg.fallbacks.map((fb) => {
                      const fbAcc = accounts.find((a) => a.id === fb.accountId);
                      return (
                        <Button
                          key={`${fb.accountId}-${fb.model}`}
                          size="sm"
                          variant="default"
                          icon="close"
                          onClick={() =>
                            removeTierFallback(
                              tier.key,
                              cfg.fallbacks.findIndex((x) => x.accountId === fb.accountId && x.model === fb.model),
                            )
                          }
                        >
                          {fbAcc ? fbAcc.label : fb.accountId} · {fb.model}
                        </Button>
                      );
                    })}
                    {availableFallbacks.length > 0 && cfg.fallbacks.length < 5 && (
                      <div className="st-fallback-adder">
                        <Select
                          size="sm"
                          aria-label={`Add fallback for ${tier.title}`}
                          value={fallbackDraftTarget[tier.key] || undefined}
                          onValueChange={(val) => setFallbackDraftTarget((prev) => ({ ...prev, [tier.key]: val }))}
                          placeholder="Pick fallback account"
                          options={availableFallbacks.map((a) => ({ value: a.id, label: a.label }))}
                        />
                        <Button
                          size="sm"
                          variant="default"
                          icon="plus"
                          disabled={!fallbackDraftTarget[tier.key]}
                          onClick={() => addTierFallback(tier.key)}
                        >
                          Add Fallback
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card padded data-testid="gateway-playground-card">
        <CardHeader
          icon="bolt"
          title="Multi-Model Playground"
          subtitle="Run one prompt in parallel across up to 3 pool targets to compare TTFT, total latency, token cost, and reply quality side by side."
          action={
            <Button
              size="sm"
              variant="primary"
              icon="play"
              data-testid="gateway-playground-run-btn"
              disabled={!pgPrompt.trim()}
              loading={playgroundMutation.isPending}
              onClick={() => playgroundMutation.mutate()}
            >
              Run Comparison
            </Button>
          }
        />

        <div className="st-playground-inputs">
          <div>
            <label className="st-field-label" htmlFor="pg-prompt">
              Comparison Prompt
            </label>
            <Textarea
              id="pg-prompt"
              data-testid="gateway-playground-prompt"
              rows={2}
              value={pgPrompt}
              onChange={(e) => setPgPrompt(e.target.value)}
              placeholder="Ask one concrete prompt to benchmark across models..."
            />
          </div>
          <div className="st-playground-selectors">
            <div>
              <label className="st-field-label" htmlFor="pg-system">
                Optional System Instruction
              </label>
              <Input
                id="pg-system"
                value={pgSystem}
                onChange={(e) => setPgSystem(e.target.value)}
                placeholder="Be concise and cite exact metrics."
              />
            </div>
            {([0, 1, 2] as const).map((colIdx) => (
              <div key={colIdx}>
                <span className="st-field-label">Column {colIdx + 1} Target</span>
                <Select
                  size="sm"
                  aria-label={`Playground column ${colIdx + 1}`}
                  value={pgTargets[colIdx]}
                  onValueChange={(val) =>
                    setPgTargets((prev) => {
                      const next: [string, string, string] = [...prev] as [string, string, string];
                      next[colIdx] = val;
                      return next;
                    })
                  }
                  options={[
                    { value: "auto", label: "Auto slot" },
                    ...accounts.map((a) => ({ value: a.id, label: a.label })),
                  ]}
                />
              </div>
            ))}
          </div>
        </div>

        {pgResults && pgResults.length > 0 && (
          <div className="st-playground-grid" data-testid="gateway-playground-results">
            {pgResults.map((col) => (
              <div key={`${col.accountId}-${col.model}-${col.label}`} className="st-playground-col">
                <div className="st-playground-col-head">
                  <div>
                    <strong>{col.label}</strong>
                    <p className="st-pool-meta">{formatModelLabel(col.model, col.preset)}</p>
                  </div>
                  <Chip
                    icon={col.ok ? (col.live ? "check" : "info") : "alert"}
                    tone={col.ok ? (col.live ? "done" : "neutral") : "waiting"}
                  >
                    {col.ok ? (col.live ? "Live" : "Demo Fallback") : "Error"}
                  </Chip>
                </div>
                <div className="st-playground-metrics">
                  <span>TTFT {col.ttftMs != null ? `${col.ttftMs}ms` : "n/a"}</span>
                  <span>Total {col.latencyMs}ms</span>
                  <span>
                    Tokens {col.inputTokens} in / {col.outputTokens} out
                  </span>
                  <span>Failovers {col.failoverCount}</span>
                </div>
                <p className="st-playground-text">{col.error ? col.error : col.reply}</p>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card padded data-testid="gateway-snippets-card">
        <CardHeader
          icon="code"
          title="Harness &amp; CLI Setup Snippets"
          subtitle="Generate ready-to-run shell exports or agent setup prompts pointing coding tools at your active gateway bridge."
          action={
            <Button
              size="sm"
              variant="default"
              icon={copiedId === "snippet" ? "check" : "copy"}
              data-testid="gateway-snippet-copy-btn"
              onClick={() => void copyWithFeedback(snippetText, "snippet")}
            >
              {copiedId === "snippet" ? "Copied" : "Copy Snippet"}
            </Button>
          }
        />

        <div className="st-snippet-bar">
          <div className="st-snippet-clients">
            {snippets.map((item) => (
              <Button
                key={item.tool}
                size="sm"
                variant={snippetTool === item.tool ? "primary" : "default"}
                data-testid={`gateway-snippet-${item.tool}`}
                onClick={() => setSnippetTool(item.tool)}
              >
                {item.label}
              </Button>
            ))}
          </div>

          <Segmented
            size="sm"
            label="Snippet format"
            value={snippetMode}
            onValueChange={setSnippetMode}
            options={[
              { value: "unix", label: "Unix / macOS" },
              { value: "powershell", label: "PowerShell" },
              { value: "prompt", label: "Agent Prompt" },
            ]}
          />
        </div>

        <pre className="st-snippet-code" data-testid="gateway-snippet-output">
          {snippetText || "Connect or select a preset above to generate harness configuration commands."}
        </pre>

        <CardFooter>
          Snippets target your saved ZRoute or provider bridge URL while keeping stored account secrets encrypted on the
          server.
        </CardFooter>
      </Card>

      <Card padded data-testid="gateway-byoc-card">
        <CardHeader
          icon="computer"
          title="Your Computers & Local CLI Runners (BYOC)"
          subtitle="Pair your Mac or Linux machine over an outbound tunnel so agents can run Claude Code, Codex, Antigravity, commands, and browser checks locally."
          action={
            <Chip icon="computer" tone={onlineMachineCount > 0 ? "done" : "neutral"}>
              {onlineMachineCount} Online · {machines.length} Paired
            </Chip>
          }
        />

        {machines.length === 0 ? (
          <p className="st-empty-copy">
            No computer is online yet. Run either pairing command below on your Mac, then approve the pairing code in
            Settings &gt; Devices.
          </p>
        ) : (
          <div className="st-pool-list">
            {machines.map((m) => (
              <div key={m.id} className="st-pool-row" data-testid={`gateway-byoc-machine-${m.name}`}>
                <div className="st-pool-main">
                  <div className="st-pool-head">
                    <strong className="st-pool-title">{m.name}</strong>
                    <Chip icon={m.online ? "check" : "pause"} tone={m.online ? "done" : "neutral"}>
                      {m.online ? "Online" : "Offline"}
                    </Chip>
                  </div>
                  <p className="st-pool-meta">
                    {m.os} · {m.arch || "arm64"} · {m.runnerVersion || "agentes-runner"} ·{" "}
                    {m.workspace || "Default workspace"}
                  </p>
                </div>
                <div className="st-pool-actions">
                  <Button size="sm" variant="default" asChild>
                    <Link to="/org/$orgId/settings/$section" params={{ orgId, section: "devices" }} search={{}}>
                      Manage in Devices
                    </Link>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="st-playground-inputs">
          <div>
            <span className="st-field-label">One-line installer (macOS / Linux)</span>
            <div className="st-pool-row">
              <pre className="st-snippet-code st-byoc-cmd">{byocInstallCmd}</pre>
              <Button
                size="sm"
                variant="default"
                icon={copiedId === "byoc-curl" ? "check" : "copy"}
                onClick={() => void copyWithFeedback(byocInstallCmd, "byoc-curl")}
              >
                {copiedId === "byoc-curl" ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>

          <div>
            <span className="st-field-label">Direct repo CLI pair command</span>
            <div className="st-pool-row">
              <pre className="st-snippet-code st-byoc-cmd">{byocBunCmd}</pre>
              <Button
                size="sm"
                variant="default"
                icon={copiedId === "byoc-bun" ? "check" : "copy"}
                onClick={() => void copyWithFeedback(byocBunCmd, "byoc-bun")}
              >
                {copiedId === "byoc-bun" ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        </div>

        <CardFooter>
          Open Settings &gt; Devices to confirm pairing codes and toggle allowed folders, Claude Code, Codex,
          Antigravity, or Browser access.
        </CardFooter>
      </Card>
    </div>
  );
}
