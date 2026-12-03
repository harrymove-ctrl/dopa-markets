import {
  Alert,
  ApprovalCard,
  Button,
  Card,
  CardFooter,
  CheckboxPill,
  Chip,
  CountChip,
  FactStrip,
  GroupHeading,
  Icon,
  Input,
  List,
  ListRow,
  Meter,
  OptionCard,
  PageHeader,
  Select,
  StepTrack,
  WidgetCard,
} from "@agenteschat/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AgentAvatar } from "@/components/AgentAvatar";
import { ErrorState, LoadingList } from "@/components/Loading";
import { useOrg } from "@/components/org-context";
import { useDirectory } from "@/hooks/useDirectory";
import "./dopa-markets.css";

type AgentEns = "ada.dopa.eth" | "theo.dopa.eth" | "lia.dopa.eth" | "astra.dopa.eth";
type TrackKey = "uniswap" | "x402" | "ens" | "hedera";

interface EnsPolicyRecord {
  ensName: AgentEns;
  handle: "ada" | "theo" | "lia" | "astra";
  role: string;
  agentId: string;
  autoApproveUsd: number;
  maxNotionalUsd: number;
  maxSlippageBps: number;
  maxDailyDrawdownPct: number;
  updatedAt: string;
}

interface UniswapSwapRecord {
  id: string;
  agentEns: AgentEns;
  pair: string;
  notionalUsd: number;
  slippageBps: number;
  stopLossBound: boolean;
  status: "executed" | "staged_warrant" | "reverted";
  reasonCode: string;
  summary: string;
  receiptId: string;
  createdAt: string;
}

interface StagedWarrant {
  id: string;
  agentEns: AgentEns;
  pair: string;
  notionalUsd: number;
  slippageBps: number;
  status: "pending" | "approved";
  receiptId: string;
  createdAt: string;
}

interface HcsReceiptEntry {
  seq: number;
  topicId: string;
  event: string;
  hash: string;
  amountUsd: number;
  kind: "fee" | "compute" | "swap" | "x402" | "policy";
  createdAt: string;
}

interface DopaMarketsState {
  orgId: string;
  x402: {
    endpoint: string;
    asset: string;
    priceSats: number;
    settledCount: number;
    totalSatsPaid: number;
    lastInvoiceId: string;
    lastProof: string | null;
    lastPaidBy: AgentEns;
    lastPaidAt: string | null;
  };
  uniswap: {
    hookAddress: string;
    chain: string;
    executedCount: number;
    stagedCount: number;
    revertedCount: number;
    lastStatus: "ready" | "executed" | "staged_warrant" | "reverted";
    lastReason: string;
    swaps: UniswapSwapRecord[];
    warrants: StagedWarrant[];
  };
  ensPolicies: Record<AgentEns, EnsPolicyRecord>;
  hedera: {
    htsTokenId: string;
    hcsTopicId: string;
    earnedFeesUsd: number;
    computeSpendUsd: number;
    netMarginUsd: number;
    runwayHours: number;
    hcsSeq: number;
    feed: HcsReceiptEntry[];
  };
}

interface LedgerVerification {
  ok: boolean;
  algorithm: string;
  totalReceipts: number;
  verifiedReceipts: number;
  m5ProvenanceRate: string;
  headHash: string;
}

interface LedgerReceipt {
  seq: number;
  receiptId: string;
  actorName: string;
  actionType: string;
  epicRef: string;
  summary: string;
  receiptHash: string;
  createdAt: string;
}

interface MarketsStateResponse {
  state: DopaMarketsState;
  verification: LedgerVerification;
  receipts: LedgerReceipt[];
}

interface SignalProbeResult {
  httpStatus: number;
  ok: boolean;
  summary: string;
  payload: Record<string, unknown>;
}

const AGENT_ENS_LIST: AgentEns[] = ["ada.dopa.eth", "theo.dopa.eth", "lia.dopa.eth", "astra.dopa.eth"];

export function DopaMarketsPage() {
  const { org } = useOrg();
  const orgId = org.id;
  const dir = useDirectory(orgId);
  const { i18n } = useTranslation();
  const qc = useQueryClient();

  const [activeTrack, setActiveTrack] = useState<TrackKey>("uniswap");
  const [x402Probe, setX402Probe] = useState<SignalProbeResult | null>(null);
  const [swapPair, setSwapPair] = useState("ETH/USDC");
  const [swapNotional, setSwapNotional] = useState("1850");
  const [swapSlippage, setSwapSlippage] = useState("25");
  const [swapStopLoss, setSwapStopLoss] = useState(true);
  const [swapAgentEns, setSwapAgentEns] = useState<AgentEns>("ada.dopa.eth");
  const [swapNotice, setSwapNotice] = useState<{ tone: "neutral" | "danger"; text: string } | null>(null);

  const [selectedEns, setSelectedEns] = useState<AgentEns>("ada.dopa.eth");
  const [autoApproveInput, setAutoApproveInput] = useState("500");
  const [maxSlippageInput, setMaxSlippageInput] = useState("35");
  const [maxNotionalInput, setMaxNotionalInput] = useState("5000");
  const [maxDrawdownInput, setMaxDrawdownInput] = useState("3");
  const [ensNotice, setEnsNotice] = useState<string | null>(null);
  const [hederaNotice, setHederaNotice] = useState<string | null>(null);

  const agentByHandle = new Map(dir.agents.map((a) => [a.handle.toLowerCase(), a]));

  const marketsQuery = useQuery<MarketsStateResponse>({
    queryKey: ["dopa-markets", orgId],
    queryFn: async () => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/markets/state`, { credentials: "include" });
      if (!res.ok) throw new Error(`Failed to load market desk (${res.status})`);
      return res.json() as Promise<MarketsStateResponse>;
    },
  });

  useEffect(() => {
    const policy = marketsQuery.data?.state.ensPolicies[selectedEns];
    if (!policy) return;
    setAutoApproveInput(String(policy.autoApproveUsd));
    setMaxSlippageInput(String(policy.maxSlippageBps));
    setMaxNotionalInput(String(policy.maxNotionalUsd));
    setMaxDrawdownInput(String(policy.maxDailyDrawdownPct));
  }, [marketsQuery.data, selectedEns]);

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["dopa-markets", orgId] });
    void qc.invalidateQueries({ queryKey: ["zen-overview", orgId] });
  };

  const probeX402Signal = async (proof?: string | null) => {
    const headers: Record<string, string> = {};
    if (proof) headers["X-Payment-Proof"] = proof;
    const res = await fetch(`/api/markets/x402/signal?orgId=${encodeURIComponent(orgId)}`, {
      credentials: "include",
      headers,
    });
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 402) {
      setX402Probe({
        httpStatus: 402,
        ok: false,
        summary: `HTTP 402 Payment Required · ${String(payload.amountSats ?? 250)} sats (${String(payload.invoiceId ?? "invoice")})`,
        payload,
      });
      return;
    }
    const signal = (payload.signal ?? {}) as Record<string, unknown>;
    setX402Probe({
      httpStatus: res.status,
      ok: res.ok,
      summary: `HTTP ${res.status} Unlocked · ${String(signal.pair ?? "BTC/USDC")} ${String(signal.regime ?? "ACCUMULATION")} (${String(signal.bias ?? "LONG")})`,
      payload,
    });
  };

  const requestSignalMutation = useMutation({
    mutationFn: async () => {
      await probeX402Signal(undefined);
    },
  });

  const payX402Mutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/markets/x402/pay`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ agentEns: "astra.dopa.eth", amountSats: 250 }),
      });
      const payload = (await res.json().catch(() => ({}))) as { paymentProof?: string; message?: string };
      if (!res.ok) throw new Error(payload.message ?? `x402 settlement failed (${res.status})`);
      if (payload.paymentProof) {
        await probeX402Signal(payload.paymentProof);
      }
      return payload;
    },
    onSuccess: invalidateAll,
  });

  const swapMutation = useMutation({
    mutationFn: async () => {
      const notional = Number(swapNotional);
      const slippage = Number(swapSlippage);
      const res = await fetch(`/api/app/organizations/${orgId}/zen/markets/uniswap/swap`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agentEns: swapAgentEns,
          pair: swapPair,
          notionalUsd: Number.isFinite(notional) ? notional : 1850,
          slippageBps: Number.isFinite(slippage) ? slippage : 25,
          stopLossBound: swapStopLoss,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: string;
        code?: string;
        message?: string;
        swap?: { summary?: string };
        warrant?: { id?: string };
      };
      if (!res.ok) {
        setSwapNotice({
          tone: "danger",
          text: payload.message ?? `${payload.code ?? "HOOK_REVERTED"} (${res.status})`,
        });
        invalidateAll();
        return payload;
      }
      setSwapNotice({
        tone: "neutral",
        text:
          payload.status === "staged_warrant"
            ? `Staged warrant ${payload.warrant?.id ?? ""} above ENS auto-approve cap.`
            : (payload.swap?.summary ?? "Swap executed inside ENS risk bounds (+$18.50 fee earned)."),
      });
      return payload;
    },
    onSuccess: invalidateAll,
  });

  const ensMutation = useMutation({
    mutationFn: async () => {
      const autoApproveUsd = Number(autoApproveInput);
      const maxSlippageBps = Number(maxSlippageInput);
      const maxNotionalUsd = Number(maxNotionalInput);
      const maxDailyDrawdownPct = Number(maxDrawdownInput);
      const res = await fetch(`/api/app/organizations/${orgId}/zen/markets/ens/policy`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ensName: selectedEns,
          autoApproveUsd: Number.isFinite(autoApproveUsd) ? autoApproveUsd : 500,
          maxNotionalUsd: Number.isFinite(maxNotionalUsd) ? maxNotionalUsd : 5000,
          maxSlippageBps: Number.isFinite(maxSlippageBps) ? maxSlippageBps : 35,
          maxDailyDrawdownPct: Number.isFinite(maxDailyDrawdownPct) ? maxDailyDrawdownPct : 3,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { receiptId?: string; message?: string };
      if (!res.ok) throw new Error(payload.message ?? `ENS policy update failed (${res.status})`);
      setEnsNotice(`Saved ${selectedEns} ERC-8004 records (${payload.receiptId ?? "signed"}).`);
      return payload;
    },
    onSuccess: invalidateAll,
  });

  const hederaMutation = useMutation({
    mutationFn: async (input: { kind: "fee" | "compute"; amountUsd: number; memo: string }) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/markets/hedera/tx`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      const payload = (await res.json().catch(() => ({}))) as { hcsSeq?: number; message?: string };
      if (!res.ok) throw new Error(payload.message ?? `Hedera tx failed (${res.status})`);
      setHederaNotice(`Anchored HCS #${payload.hcsSeq ?? "?"}: ${input.memo}.`);
      return payload;
    },
    onSuccess: invalidateAll,
  });

  if (marketsQuery.isLoading) {
    return (
      <div className="page page--list dm-page" data-testid="dopa-markets-page">
        <PageHeader
          title="Markets"
          meta="Autonomous agentic markets under ENS caps, Uniswap v4 hooks, Tachi x402, and Hedera HCS."
        />
        <LoadingList count={4} />
      </div>
    );
  }

  if (marketsQuery.isError || !marketsQuery.data) {
    return (
      <div className="page page--list dm-page" data-testid="dopa-markets-page">
        <PageHeader
          title="Markets"
          meta="Execute verifiable agentic market flows inside ENS and Uniswap v4 risk bounds."
        />
        <ErrorState error={marketsQuery.error} onRetry={() => void marketsQuery.refetch()} />
      </div>
    );
  }

  const { state, verification, receipts } = marketsQuery.data;
  const activePolicy = state.ensPolicies[selectedEns];
  const swapPolicy = state.ensPolicies[swapAgentEns];
  const adaAgent = agentByHandle.get("ada");
  const theoAgent = agentByHandle.get("theo");
  const liaAgent = agentByHandle.get("lia");
  const astraAgent = agentByHandle.get("astra");
  const latestWarrant = state.uniswap.warrants[0] ?? null;

  const trackMeta: Array<{
    key: TrackKey;
    title: string;
    sub: string;
    agent: typeof adaAgent;
    badge: string;
    tone: "done" | "waiting" | "neutral";
  }> = [
    {
      key: "uniswap",
      title: "Uniswap v4 Hook",
      sub: `${state.uniswap.executedCount} filled · ${state.uniswap.warrants.length} warrant`,
      agent: adaAgent,
      badge: state.uniswap.lastStatus === "reverted" ? "Reverted" : "Guarded",
      tone: state.uniswap.lastStatus === "reverted" ? "waiting" : "done",
    },
    {
      key: "x402",
      title: "Tachi BTC x402",
      sub: `${state.x402.settledCount} settled (${state.x402.totalSatsPaid} sats)`,
      agent: astraAgent,
      badge: x402Probe?.httpStatus === 402 ? "402 Open" : "Ready",
      tone: x402Probe?.httpStatus === 402 ? "waiting" : "done",
    },
    {
      key: "ens",
      title: "ENS ERC-8004 Policy",
      sub: `${activePolicy.ensName} <= $${activePolicy.maxNotionalUsd}`,
      agent: theoAgent,
      badge: "4 names",
      tone: "neutral",
    },
    {
      key: "hedera",
      title: "Hedera Treasury",
      sub: `+$${state.hedera.netMarginUsd.toFixed(2)} · ${state.hedera.runwayHours}h runway`,
      agent: liaAgent,
      badge: `HCS #${state.hedera.hcsSeq}`,
      tone: "done",
    },
  ];

  return (
    <div className="page page--list dm-page" data-testid="dopa-markets-page">
      <PageHeader
        title="Markets"
        meta="Autonomous agentic markets under ENS caps, Uniswap v4 hooks, Tachi x402, and Hedera HCS."
        actions={
          <>
            <Chip icon="check" tone="done">
              {verification.m5ProvenanceRate} Signed ({verification.verifiedReceipts})
            </Chip>
            <Button
              size="sm"
              variant="ghost"
              icon="refresh"
              loading={marketsQuery.isRefetching}
              onClick={() => void marketsQuery.refetch()}
            >
              Refresh
            </Button>
          </>
        }
      />

      <div className="wgrid dm-board" aria-label="Market telemetry overview">
        <div className="wb-cell" data-w="1" data-h="1" data-selected={activeTrack === "hedera" ? "true" : undefined}>
          <WidgetCard
            title="Hedera Net Margin"
            face={liaAgent ? <AgentAvatar agentId={liaAgent.id} name={liaAgent.name} size="xs" /> : undefined}
            color="teal"
            status="ok"
            size={{ w: 1, h: 1 }}
            locale={i18n.language}
            spec={{
              kind: "kpi",
              value: Math.round(state.hedera.netMarginUsd * 100) / 100,
              prefix: "+$",
              delta: { text: `${state.hedera.runwayHours}h runway`, up: true },
              note: `$${state.hedera.earnedFeesUsd.toFixed(0)} fees · $${state.hedera.computeSpendUsd.toFixed(0)} compute`,
              spark: [148, 172, 195, 218, 225, state.hedera.netMarginUsd],
            }}
            footer={`HCS ${state.hedera.hcsTopicId}`}
            onOpen={() => setActiveTrack("hedera")}
          />
        </div>

        <div className="wb-cell" data-w="1" data-h="1" data-selected={activeTrack === "uniswap" ? "true" : undefined}>
          <WidgetCard
            title="Uniswap v4 Guard"
            face={adaAgent ? <AgentAvatar agentId={adaAgent.id} name={adaAgent.name} size="xs" /> : undefined}
            color="indigo"
            status="ok"
            size={{ w: 1, h: 1 }}
            locale={i18n.language}
            spec={{
              kind: "kpi",
              value: state.uniswap.executedCount,
              suffix: " filled",
              delta: { text: `${state.uniswap.warrants.length} warrant`, up: true },
              note: `${swapPolicy.maxSlippageBps} bps max slippage`,
              spark: [1, 1, 2, 2, 3, Math.max(1, state.uniswap.executedCount + 2)],
            }}
            footer="DopaRiskGuardHook"
            onOpen={() => setActiveTrack("uniswap")}
          />
        </div>

        <div className="wb-cell" data-w="1" data-h="1" data-selected={activeTrack === "x402" ? "true" : undefined}>
          <WidgetCard
            title="Tachi BTC x402"
            face={astraAgent ? <AgentAvatar agentId={astraAgent.id} name={astraAgent.name} size="xs" /> : undefined}
            color="green"
            status="ok"
            size={{ w: 1, h: 1 }}
            locale={i18n.language}
            spec={{
              kind: "kpi",
              value: state.x402.totalSatsPaid,
              suffix: " sats",
              delta: { text: `${state.x402.settledCount} settled`, up: true },
              note: "HTTP 402 pay-per-signal",
              spark: [120, 150, 180, 210, 250, state.x402.totalSatsPaid],
            }}
            footer="SatVM Orderflow"
            onOpen={() => setActiveTrack("x402")}
          />
        </div>

        <div className="wb-cell" data-w="1" data-h="1" data-selected={activeTrack === "ens" ? "true" : undefined}>
          <WidgetCard
            title="ENS ERC-8004 Caps"
            face={theoAgent ? <AgentAvatar agentId={theoAgent.id} name={theoAgent.name} size="xs" /> : undefined}
            color="amber"
            status="ok"
            size={{ w: 1, h: 1 }}
            locale={i18n.language}
            spec={{
              kind: "kpi",
              value: activePolicy.maxNotionalUsd,
              prefix: "$",
              delta: { text: `${activePolicy.maxDailyDrawdownPct}% max DD`, up: true },
              note: `${activePolicy.ensName} · $${activePolicy.autoApproveUsd} auto`,
              spark: [2500, 3500, 4000, 4500, 5000, activePolicy.maxNotionalUsd],
            }}
            footer="4 .dopa.eth agents"
            onOpen={() => setActiveTrack("ens")}
          />
        </div>
      </div>

      <div className="dm-workbench">
        <aside className="dm-rail" aria-label="Execution tracks">
          {trackMeta.map((track) => (
            <button
              key={track.key}
              type="button"
              className="dm-track-pick"
              data-active={activeTrack === track.key ? "true" : undefined}
              data-testid={`track-pick-${track.key}`}
              onClick={() => setActiveTrack(track.key)}
            >
              <span className="dm-track-pick__top">
                <span className="dm-track-pick__who">
                  {track.agent && <AgentAvatar agentId={track.agent.id} name={track.agent.name} size="xs" />}
                  <span className="dm-track-pick__title">{track.title}</span>
                </span>
                <Chip tone={track.tone}>{track.badge}</Chip>
              </span>
              <span className="dm-track-pick__sub">{track.sub}</span>
            </button>
          ))}
        </aside>

        <Card padded className="dm-stage" data-testid="market-focal-stage">
          <div key={activeTrack} className="dm-stage__swap">
            {activeTrack === "uniswap" && (
              <>
                <div className="dm-hero">
                  <div className="dm-hero__lead">
                    {adaAgent && <AgentAvatar agentId={adaAgent.id} name={adaAgent.name} size="md" />}
                    <div className="dm-hero__copy">
                      <h2 className="dm-hero__title">Uniswap v4 · DopaRiskGuardHook</h2>
                      <p className="dm-hero__sub">
                        Enforces {swapPolicy.ensName} limits (&lt;= ${swapPolicy.maxNotionalUsd}, {swapPolicy.maxSlippageBps} bps) inside PoolManager beforeSwap.
                      </p>
                    </div>
                  </div>
                  <Chip icon="swap" tone={state.uniswap.lastStatus === "reverted" ? "waiting" : "done"}>
                    {state.uniswap.lastStatus === "staged_warrant"
                      ? "Warrant staged"
                      : state.uniswap.lastStatus === "executed"
                        ? "Executed"
                        : state.uniswap.lastStatus === "reverted"
                          ? "Hook reverted"
                          : "Ready"}
                  </Chip>
                </div>

                <StepTrack
                  steps={[
                    { key: "ens", icon: "key", label: "ENS Policy", state: "done" },
                    { key: "hook", icon: "shield", label: "beforeSwap Check", state: "done" },
                    {
                      key: "exec",
                      icon: "swap",
                      label: state.uniswap.lastStatus === "staged_warrant" ? "Hold Warrant" : "Auto Execute",
                      state: state.uniswap.lastStatus === "staged_warrant" ? "now" : "done",
                    },
                    { key: "hcs", icon: "check", label: "ML-DSA-65 + HCS", state: "done" },
                  ]}
                />

                <div className="dm-controls-row">
                  <div className="dm-field">
                    <span className="dm-field__label">Pair</span>
                    <Select
                      aria-label="Swap pair"
                      value={swapPair}
                      onValueChange={setSwapPair}
                      options={[
                        { value: "ETH/USDC", label: "ETH/USDC" },
                        { value: "BTC/USDC", label: "BTC/USDC" },
                        { value: "ARB/USDC", label: "ARB/USDC" },
                      ]}
                    />
                  </div>
                  <div className="dm-field">
                    <span className="dm-field__label">Notional (USD)</span>
                    <Input
                      aria-label="Notional USD"
                      value={swapNotional}
                      onChange={(e) => setSwapNotional(e.target.value)}
                      data-testid="uniswap-notional-input"
                    />
                  </div>
                  <div className="dm-field">
                    <span className="dm-field__label">Slippage (bps)</span>
                    <Input
                      aria-label="Slippage bps"
                      value={swapSlippage}
                      onChange={(e) => setSwapSlippage(e.target.value)}
                      data-testid="uniswap-slippage-input"
                    />
                  </div>
                  <CheckboxPill id="dopa-stop-loss-bound" checked={swapStopLoss} onCheckedChange={setSwapStopLoss}>
                    Stop-Loss Bound
                  </CheckboxPill>
                </div>

                {swapNotice && (
                  <div data-testid="uniswap-swap-alert">
                    <Alert tone={swapNotice.tone}>{swapNotice.text}</Alert>
                  </div>
                )}

                <div className="dm-actions">
                  <Button
                    size="sm"
                    variant="default"
                    onClick={() =>
                      setSwapNotice({
                        tone: "neutral",
                        text: `${swapPolicy.ensName}: auto-approve <= $${swapPolicy.autoApproveUsd}, hard cap $${swapPolicy.maxNotionalUsd}, max slippage ${swapPolicy.maxSlippageBps} bps.`,
                      })
                    }
                  >
                    Quote & Check ENS
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    loading={swapMutation.isPending}
                    data-testid="uniswap-execute-btn"
                    onClick={() => swapMutation.mutate()}
                  >
                    Execute / Stage Swap
                  </Button>
                </div>

                {latestWarrant && (
                  <ApprovalCard
                    status="waiting"
                    avatar={liaAgent ? <AgentAvatar agentId={liaAgent.id} name={liaAgent.name} size="sm" /> : undefined}
                    who={
                      <>
                        <b>Lia</b> requests human sign-off
                      </>
                    }
                    statusLabel="Waiting approval"
                    title={`${latestWarrant.pair} $${latestWarrant.notionalUsd} swap (${latestWarrant.slippageBps} bps)`}
                    detail={`Agent ${latestWarrant.agentEns} · Receipt ${latestWarrant.receiptId}`}
                    why="Exceeds autonomous ENS auto-approve cap; open Approvals for Hold 0.6s cryptographic sign-off."
                  />
                )}

                <CardFooter>
                  Hook <code>{state.uniswap.hookAddress}</code> ({state.uniswap.chain})
                </CardFooter>
              </>
            )}

            {activeTrack === "x402" && (
              <>
                <div className="dm-hero">
                  <div className="dm-hero__lead">
                    {astraAgent && <AgentAvatar agentId={astraAgent.id} name={astraAgent.name} size="md" />}
                    <div className="dm-hero__copy">
                      <h2 className="dm-hero__title">Tachi BTC · HTTP x402 Orderflow Gate</h2>
                      <p className="dm-hero__sub">
                        Requests paid telemetry without credentials for an HTTP 402 challenge, then settles 250 sats via @astra.
                      </p>
                    </div>
                  </div>
                  <Chip icon="bolt" tone="done">
                    {state.x402.settledCount} settled
                  </Chip>
                </div>

                <StepTrack
                  steps={[
                    { key: "req", icon: "search", label: "GET /signal", state: "done" },
                    {
                      key: "402",
                      icon: "alert",
                      label: "HTTP 402 Invoice",
                      state: x402Probe?.httpStatus === 402 ? "now" : "done",
                    },
                    {
                      key: "pay",
                      icon: "coin",
                      label: "Settle 250 sats",
                      state: state.x402.settledCount > 0 ? "done" : "now",
                    },
                    { key: "ok", icon: "check", label: "HTTP 200 Reveal", state: x402Probe?.ok ? "done" : "after" },
                  ]}
                />

                <FactStrip
                  facts={[
                    { key: "ep", icon: "link", label: "Endpoint", value: state.x402.endpoint },
                    { key: "px", icon: "coin", label: "Price", value: `${state.x402.priceSats} sats (${state.x402.asset})` },
                    { key: "inv", icon: "document", label: "Latest Invoice", value: state.x402.lastInvoiceId },
                    { key: "tot", icon: "check", label: "Total Paid", value: `${state.x402.totalSatsPaid} sats`, tone: "done" },
                  ]}
                />

                {x402Probe && (
                  <Alert tone="neutral">{x402Probe.summary}</Alert>
                )}

                <pre className="dm-mono-box">
                  {JSON.stringify(
                    x402Probe?.payload ?? {
                      endpoint: state.x402.endpoint,
                      lastInvoiceId: state.x402.lastInvoiceId,
                      settledBy: state.x402.lastPaidBy,
                      proofToken: state.x402.lastProof,
                    },
                    null,
                    2,
                  )}
                </pre>

                <div className="dm-actions">
                  <Button
                    size="sm"
                    variant="default"
                    loading={requestSignalMutation.isPending}
                    data-testid="x402-request-btn"
                    onClick={() => requestSignalMutation.mutate()}
                  >
                    Request Signal (HTTP 402)
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    loading={payX402Mutation.isPending}
                    data-testid="x402-pay-btn"
                    onClick={() => payX402Mutation.mutate()}
                  >
                    Pay 250 sats via @astra
                  </Button>
                </div>

                <CardFooter>Every settled invoice anchors an ML-DSA-65 receipt into Hedera HCS.</CardFooter>
              </>
            )}

            {activeTrack === "ens" && (
              <>
                <div className="dm-hero">
                  <div className="dm-hero__lead">
                    {theoAgent && <AgentAvatar agentId={theoAgent.id} name={theoAgent.name} size="md" />}
                    <div className="dm-hero__copy">
                      <h2 className="dm-hero__title">ENS v2 · ERC-8004 Agent Policy Registry</h2>
                      <p className="dm-hero__sub">
                        Risk caps resolve directly from ENS agent subnames and bind every autonomous swap.
                      </p>
                    </div>
                  </div>
                  <Chip icon="key" tone="neutral">
                    {activePolicy.ensName}
                  </Chip>
                </div>

                <div className="dm-ens-grid">
                  {AGENT_ENS_LIST.map((ens) => {
                    const pol = state.ensPolicies[ens];
                    const ag = agentByHandle.get(pol.handle);
                    return (
                      <OptionCard
                        key={ens}
                        pressed={selectedEns === ens}
                        onClick={() => {
                          setSelectedEns(ens);
                          setSwapAgentEns(ens);
                        }}
                        className="dm-ens-option"
                      >
                        <span className="dm-ens-option__head">
                          {ag && <AgentAvatar agentId={ag.id} name={ag.name} size="xs" />}
                          <span>{ens}</span>
                        </span>
                        <span className="dm-ens-option__sub">{pol.role}</span>
                      </OptionCard>
                    );
                  })}
                </div>

                <pre className="dm-mono-box" data-testid="ens-records-preview">
                  {[
                    `Agent ID: ${activePolicy.agentId}`,
                    `com.dopa.policy.autoApproveUsd = ${activePolicy.autoApproveUsd}`,
                    `com.dopa.policy.maxNotionalUsd = ${activePolicy.maxNotionalUsd}`,
                    `com.dopa.policy.maxSlippageBps = ${activePolicy.maxSlippageBps}`,
                    `com.dopa.policy.maxDailyDrawdownPct = ${activePolicy.maxDailyDrawdownPct}%`,
                  ].join("\n")}
                </pre>

                <div className="dm-form-two">
                  <div className="dm-field">
                    <span className="dm-field__label">Auto-Approve Cap ($)</span>
                    <Input
                      aria-label="Auto-approve cap"
                      value={autoApproveInput}
                      onChange={(e) => setAutoApproveInput(e.target.value)}
                      data-testid="ens-auto-approve-input"
                    />
                  </div>
                  <div className="dm-field">
                    <span className="dm-field__label">Hard Max Notional ($)</span>
                    <Input
                      aria-label="Max notional USD"
                      value={maxNotionalInput}
                      onChange={(e) => setMaxNotionalInput(e.target.value)}
                    />
                  </div>
                  <div className="dm-field">
                    <span className="dm-field__label">Max Slippage (bps)</span>
                    <Input
                      aria-label="Max slippage bps"
                      value={maxSlippageInput}
                      onChange={(e) => setMaxSlippageInput(e.target.value)}
                      data-testid="ens-max-slippage-input"
                    />
                  </div>
                  <div className="dm-field">
                    <span className="dm-field__label">Max Daily Drawdown (%)</span>
                    <Input
                      aria-label="Max daily drawdown pct"
                      value={maxDrawdownInput}
                      onChange={(e) => setMaxDrawdownInput(e.target.value)}
                    />
                  </div>
                </div>

                {ensNotice && <Alert tone="neutral">{ensNotice}</Alert>}

                <div className="dm-actions">
                  <Button
                    size="sm"
                    variant="primary"
                    loading={ensMutation.isPending}
                    data-testid="ens-save-btn"
                    onClick={() => ensMutation.mutate()}
                  >
                    Save ENS Policy
                  </Button>
                </div>

                <CardFooter>Updates take effect immediately for all future Uniswap v4 hook checks.</CardFooter>
              </>
            )}

            {activeTrack === "hedera" && (
              <>
                <div className="dm-hero">
                  <div className="dm-hero__lead">
                    {liaAgent && <AgentAvatar agentId={liaAgent.id} name={liaAgent.name} size="md" />}
                    <div className="dm-hero__copy">
                      <h2 className="dm-hero__title">Hedera · HTS & HCS Self-Sustaining Treasury</h2>
                      <p className="dm-hero__sub">
                        Agents fund their own compute leases from earned counterparty swap and routing fees.
                      </p>
                    </div>
                  </div>
                  <Chip icon="coin" tone="done">
                    Self-Sustaining
                  </Chip>
                </div>

                <FactStrip
                  facts={[
                    {
                      key: "fees",
                      icon: "coin",
                      label: "Earned Fees",
                      value: `$${state.hedera.earnedFeesUsd.toFixed(2)}`,
                    },
                    {
                      key: "compute",
                      icon: "computerMac",
                      label: "Compute Spend",
                      value: `$${state.hedera.computeSpendUsd.toFixed(2)}`,
                    },
                    {
                      key: "margin",
                      icon: "chart",
                      label: "Net Margin",
                      value: `+$${state.hedera.netMarginUsd.toFixed(2)}`,
                      tone: "done",
                    },
                    {
                      key: "runway",
                      icon: "clock",
                      label: "Runway",
                      value: `${state.hedera.runwayHours}h`,
                      tone: "done",
                    },
                  ]}
                />

                <Meter
                  value={state.hedera.computeSpendUsd}
                  max={Math.max(100, state.hedera.earnedFeesUsd)}
                  label="Compute spend against earned fees"
                  marks={[80]}
                />

                <List data-testid="hedera-hcs-feed">
                  {state.hedera.feed.slice(0, 5).map((item) => (
                    <ListRow
                      key={item.seq}
                      lead={<Icon name="check" size={16} />}
                      title={`HCS #${item.seq} · ${item.event}`}
                      meta={`Topic ${item.topicId} · Hash ${item.hash}`}
                      trailing={<CountChip>{item.kind}</CountChip>}
                    />
                  ))}
                </List>

                {hederaNotice && <Alert tone="neutral">{hederaNotice}</Alert>}

                <div className="dm-actions">
                  <Button
                    size="sm"
                    variant="default"
                    loading={hederaMutation.isPending}
                    data-testid="hedera-pay-compute-btn"
                    onClick={() =>
                      hederaMutation.mutate({
                        kind: "compute",
                        amountUsd: 6,
                        memo: "Agent Compute Lease",
                      })
                    }
                  >
                    Pay $6 Compute
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    loading={hederaMutation.isPending}
                    data-testid="hedera-add-fee-btn"
                    onClick={() =>
                      hederaMutation.mutate({
                        kind: "fee",
                        amountUsd: 45,
                        memo: "LP Counterparty Fee",
                      })
                    }
                  >
                    + $45 Counterparty Fee
                  </Button>
                </div>

                <CardFooter>
                  HTS <code>{state.hedera.htsTokenId}</code> · HCS <code>{state.hedera.hcsTopicId}</code>
                </CardFooter>
              </>
            )}
          </div>
        </Card>
      </div>

      <section className="dm-section" aria-label="Verified ledger receipts">
        <GroupHeading title="Verified ledger receipts" count={verification.verifiedReceipts} />
        <List>
          {receipts.slice(0, 5).map((r) => (
            <ListRow
              key={r.receiptId}
              lead={<Icon name="check" size={16} />}
              title={r.summary}
              meta={`${r.actionType} · ${r.actorName} · #${r.seq} (${r.receiptHash.slice(0, 14)})`}
              trailing={<CountChip>{r.epicRef}</CountChip>}
            />
          ))}
        </List>
      </section>
    </div>
  );
}
