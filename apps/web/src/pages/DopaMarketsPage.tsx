import {
  Alert,
  Button,
  Card,
  CardFooter,
  CardHeader,
  CheckboxPill,
  Chip,
  CountChip,
  FactStrip,
  Icon,
  Input,
  List,
  ListRow,
  Meter,
  PageHeader,
  Select,
  StepTrack,
  TabPanel,
  Tabs,
} from "@agenteschat/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AgentAvatar } from "@/components/AgentAvatar";
import { ErrorState, LoadingList } from "@/components/Loading";
import { useOrg } from "@/components/org-context";
import { useDirectory } from "@/hooks/useDirectory";
import "./dopa-markets.css";

type AgentEns = "ada.dopa.eth" | "theo.dopa.eth" | "lia.dopa.eth" | "astra.dopa.eth";
type MarketTab = "overview" | "x402" | "uniswap" | "ens" | "hedera";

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
  const qc = useQueryClient();

  const [tab, setTab] = useState<MarketTab>("overview");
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
      summary: `HTTP ${res.status} Settled · ${String(signal.pair ?? "BTC/USDC")} ${String(signal.regime ?? "ACCUMULATION")} (${String(signal.bias ?? "LONG")})`,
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
            ? `Staged Hold-to-Approve warrant ${payload.warrant?.id ?? ""} above ENS auto-approve cap.`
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
      const res = await fetch(`/api/app/organizations/${orgId}/zen/markets/ens/policy`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ensName: selectedEns,
          autoApproveUsd: Number.isFinite(autoApproveUsd) ? autoApproveUsd : 500,
          maxNotionalUsd: Number.isFinite(maxNotionalUsd) ? maxNotionalUsd : 5000,
          maxSlippageBps: Number.isFinite(maxSlippageBps) ? maxSlippageBps : 35,
          maxDailyDrawdownPct:
            marketsQuery.data?.state.ensPolicies[selectedEns]?.maxDailyDrawdownPct ?? 3,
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
      <div className="ac-page dm-page" data-testid="dopa-markets-page">
        <PageHeader
          title="Autonomous Market Desk"
          meta="ETHGlobal Agentic Markets across Tachi BTC x402, Uniswap v4 DopaRiskGuardHook, ENS ERC-8004, and Hedera HTS/HCS."
        />
        <LoadingList count={4} />
      </div>
    );
  }

  if (marketsQuery.isError || !marketsQuery.data) {
    return (
      <div className="ac-page dm-page" data-testid="dopa-markets-page">
        <PageHeader
          title="Autonomous Market Desk"
          meta="Execute verifiable agentic market flows inside ENS and Uniswap v4 risk bounds."
        />
        <ErrorState error={marketsQuery.error} onRetry={() => void marketsQuery.refetch()} />
      </div>
    );
  }

  const { state, verification, receipts } = marketsQuery.data;
  const activePolicy = state.ensPolicies[selectedEns];
  const swapPolicy = state.ensPolicies[swapAgentEns];

  return (
    <div className="ac-page dm-page" data-testid="dopa-markets-page">
      <PageHeader
        title="Autonomous Market Desk"
        meta="Tachi BTC HTTP x402 orderflow, Uniswap v4 DopaRiskGuardHook, ENS ERC-8004 caps, and Hedera self-sustaining treasury."
        actions={
          <>
            <Chip icon="shield" tone="done">
              ENS Bounded
            </Chip>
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
              Refresh State
            </Button>
          </>
        }
      >
        <Tabs<MarketTab>
          variant="segmented"
          label="Market Desk Tracks"
          value={tab}
          onValueChange={setTab}
          items={[
            { value: "overview", label: "Overview", count: 4 },
            { value: "x402", label: "Tachi x402", count: state.x402.settledCount },
            { value: "uniswap", label: "Uniswap v4", count: state.uniswap.warrants.length },
            { value: "ens", label: "ENS Policy", count: AGENT_ENS_LIST.length },
            { value: "hedera", label: "Hedera HCS", count: state.hedera.hcsSeq },
          ]}
        >
          <TabPanel value="overview">
            <div className="dm-stack">
              <FactStrip
                facts={[
                  {
                    key: "x402",
                    icon: "bolt",
                    label: "Tachi x402",
                    value: `${state.x402.settledCount} settled (${state.x402.totalSatsPaid} sats)`,
                    tone: "done",
                  },
                  {
                    key: "uniswap",
                    icon: "swap",
                    label: "Uniswap v4",
                    value: `${state.uniswap.executedCount} filled · ${state.uniswap.warrants.length} staged`,
                    tone: state.uniswap.warrants.length > 0 ? "waiting" : "done",
                  },
                  {
                    key: "ens",
                    icon: "key",
                    label: "ENS ERC-8004",
                    value: `${activePolicy.ensName} <= $${activePolicy.maxNotionalUsd}`,
                    tone: "neutral",
                  },
                  {
                    key: "hedera",
                    icon: "coin",
                    label: "Hedera Treasury",
                    value: `+$${state.hedera.netMarginUsd.toFixed(2)} (${state.hedera.runwayHours}h runway)`,
                    tone: "done",
                  },
                ]}
              />

              <div className="dm-grid">
                <Card padded className="dm-card" data-testid="market-card-x402">
                  <CardHeader
                    icon="bolt"
                    title="Tachi BTC · HTTP x402"
                    subtitle="Pay-Per-Signal Orderflow Gate"
                    action={<Chip tone="done">{state.x402.settledCount} settled</Chip>}
                  />
                  <div className="dm-card__body">
                    <p className="dm-card__copy">
                      Requests <code>/api/markets/x402/signal</code> without a token to receive a live HTTP 402 challenge,
                      then settles 250 sats via <code>@astra</code> on Tachi SatVM.
                    </p>
                    {x402Probe && (
                      <div className="dm-status-banner">
                        <Alert tone={x402Probe.httpStatus === 402 ? "neutral" : "neutral"}>
                          {x402Probe.summary}
                        </Alert>
                      </div>
                    )}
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
                  </div>
                  <CardFooter>
                    Latest invoice: <code>{state.x402.lastInvoiceId}</code> · {state.x402.totalSatsPaid} sats total
                  </CardFooter>
                </Card>

                <Card padded className="dm-card" data-testid="market-card-uniswap">
                  <CardHeader
                    icon="swap"
                    title="Uniswap v4 · DopaRiskGuardHook"
                    subtitle="ENS-Bounded Swap Firewall"
                    action={
                      <Chip tone={state.uniswap.lastStatus === "reverted" ? "waiting" : "done"}>
                        {state.uniswap.lastStatus === "staged_warrant"
                          ? "Warrant staged"
                          : state.uniswap.lastStatus === "executed"
                            ? "Executed"
                            : state.uniswap.lastStatus === "reverted"
                              ? "Hook reverted"
                              : "Ready"}
                      </Chip>
                    }
                  />
                  <div className="dm-card__body">
                    <div className="dm-form-grid">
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
                      <div className="dm-field">
                        <CheckboxPill
                          id="dopa-stop-loss-bound"
                          checked={swapStopLoss}
                          onCheckedChange={setSwapStopLoss}
                        >
                          Stop-Loss Bound
                        </CheckboxPill>
                      </div>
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
                  </div>
                  <CardFooter>
                    Hook enforces {swapAgentEns} slippage cap ({swapPolicy.maxSlippageBps} bps) and stop-loss proof.
                  </CardFooter>
                </Card>

                <Card padded className="dm-card" data-testid="market-card-ens">
                  <CardHeader
                    icon="key"
                    title="ENS v2 · ERC-8004 Policy"
                    subtitle="Agent Identity & Text Records"
                    action={<Chip tone="neutral">{activePolicy.ensName}</Chip>}
                  />
                  <div className="dm-card__body">
                    <div className="dm-agent-pills">
                      {AGENT_ENS_LIST.map((ens) => {
                        const pol = state.ensPolicies[ens];
                        const agent = agentByHandle.get(pol.handle);
                        return (
                          <button
                            key={ens}
                            type="button"
                            className="dm-agent-pill"
                            data-active={selectedEns === ens ? "true" : undefined}
                            data-testid={`ens-select-${pol.handle}`}
                            onClick={() => setSelectedEns(ens)}
                          >
                            {agent && <AgentAvatar agentId={agent.id} name={agent.name} size="xs" />}
                            <span>{ens}</span>
                          </button>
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
                    <div className="dm-form-grid">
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
                        <span className="dm-field__label">Max Slippage (bps)</span>
                        <Input
                          aria-label="Max slippage bps"
                          value={maxSlippageInput}
                          onChange={(e) => setMaxSlippageInput(e.target.value)}
                          data-testid="ens-max-slippage-input"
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
                  </div>
                  <CardFooter>Every policy change is signed under ML-DSA-65 before hook lookup.</CardFooter>
                </Card>

                <Card padded className="dm-card" data-testid="market-card-hedera">
                  <CardHeader
                    icon="coin"
                    title="Hedera · HTS & HCS"
                    subtitle="Self-Sustaining Agent Treasury"
                    action={<Chip tone="done">Self-Sustaining</Chip>}
                  />
                  <div className="dm-card__body">
                    <div className="dm-kpis">
                      <div className="dm-kpi">
                        <span className="dm-kpi__label">Earned Fees</span>
                        <span className="dm-kpi__value" data-testid="hedera-earned-fees">
                          ${state.hedera.earnedFeesUsd.toFixed(2)}
                        </span>
                      </div>
                      <div className="dm-kpi">
                        <span className="dm-kpi__label">Compute Spend</span>
                        <span className="dm-kpi__value">${state.hedera.computeSpendUsd.toFixed(2)}</span>
                      </div>
                      <div className="dm-kpi">
                        <span className="dm-kpi__label">Net Margin</span>
                        <span className="dm-kpi__value dm-kpi__value--ok">+${state.hedera.netMarginUsd.toFixed(2)}</span>
                      </div>
                      <div className="dm-kpi">
                        <span className="dm-kpi__label">Runway</span>
                        <span className="dm-kpi__value">{state.hedera.runwayHours}h</span>
                      </div>
                    </div>
                    <Meter
                      value={state.hedera.computeSpendUsd}
                      max={Math.max(100, state.hedera.earnedFeesUsd)}
                      label="Compute spend against earned fees"
                      marks={[80]}
                    />
                    <div className="dm-feed" data-testid="hedera-hcs-feed">
                      {state.hedera.feed.slice(0, 4).map((item) => (
                        <div key={item.seq} className="dm-feed__row">
                          <span className="dm-feed__event">
                            HCS #{item.seq} · {item.event}
                          </span>
                          <span className="dm-feed__hash">{item.hash}</span>
                        </div>
                      ))}
                    </div>
                    {hederaNotice && <Alert tone="neutral">{hederaNotice}</Alert>}
                    <div className="dm-actions">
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
                    </div>
                  </div>
                  <CardFooter>
                    HTS <code>{state.hedera.htsTokenId}</code> · HCS <code>{state.hedera.hcsTopicId}</code>
                  </CardFooter>
                </Card>
              </div>
            </div>
          </TabPanel>

          <TabPanel value="x402">
            <Card padded className="dm-card">
              <CardHeader
                icon="bolt"
                title="Tachi BTC HTTP x402 Protocol Trace"
                subtitle="402 Challenge -> Micro-settlement (BTC SatVM) -> Unlocked Orderflow Feed"
                action={<Chip tone="done">{state.x402.totalSatsPaid} sats settled</Chip>}
              />
              <StepTrack
                steps={[
                  { key: "probe", icon: "search", label: "Request Signal", state: "done" },
                  {
                    key: "challenge",
                    icon: "alert",
                    label: "Receive 402 Invoice",
                    state: x402Probe?.httpStatus === 402 ? "now" : "done",
                  },
                  {
                    key: "settle",
                    icon: "coin",
                    label: "Pay 250 sats (@astra)",
                    state: state.x402.settledCount > 0 ? "done" : "now",
                  },
                  {
                    key: "reveal",
                    icon: "check",
                    label: "HTTP 200 Telemetry",
                    state: x402Probe?.ok ? "done" : "after",
                  },
                ]}
              />
              <pre className="dm-mono-box">
                {JSON.stringify(
                  x402Probe?.payload ?? {
                    endpoint: state.x402.endpoint,
                    lastInvoiceId: state.x402.lastInvoiceId,
                    lastProof: state.x402.lastProof,
                    settledBy: state.x402.lastPaidBy,
                  },
                  null,
                  2,
                )}
              </pre>
              <div className="dm-actions">
                <Button size="sm" variant="default" onClick={() => requestSignalMutation.mutate()}>
                  Probe Unauthenticated (Expect 402)
                </Button>
                <Button size="sm" variant="primary" onClick={() => payX402Mutation.mutate()}>
                  Settle 250 sats &amp; Fetch 200
                </Button>
              </div>
            </Card>
          </TabPanel>

          <TabPanel value="uniswap">
            <Card padded className="dm-card">
              <CardHeader
                icon="swap"
                title="Uniswap v4 DopaRiskGuardHook & Staged Warrants"
                subtitle={`Hook ${state.uniswap.hookAddress} (${state.uniswap.chain})`}
                action={<CountChip>{state.uniswap.warrants.length} warrants</CountChip>}
              />
              <List>
                {state.uniswap.swaps.map((s) => (
                  <ListRow
                    key={s.id}
                    lead={<Icon name={s.status === "reverted" ? "block" : s.status === "executed" ? "check" : "waiting"} size={16} />}
                    title={`${s.pair} · $${s.notionalUsd} (${s.slippageBps} bps) via ${s.agentEns}`}
                    meta={`${s.reasonCode} · Receipt ${s.receiptId}`}
                    trailing={
                      <Chip tone={s.status === "executed" ? "done" : s.status === "staged_warrant" ? "waiting" : "neutral"}>
                        {s.status.replace("_", " ")}
                      </Chip>
                    }
                  />
                ))}
              </List>
            </Card>
          </TabPanel>

          <TabPanel value="ens">
            <Card padded className="dm-card">
              <CardHeader
                icon="key"
                title="ENS v2 ERC-8004 Agent Registry"
                subtitle="Autonomous notional and slippage boundaries resolve per agent .eth identity."
              />
              <List>
                {AGENT_ENS_LIST.map((ens) => {
                  const p = state.ensPolicies[ens];
                  return (
                    <ListRow
                      key={ens}
                      lead={<Icon name="shield" size={16} />}
                      title={`${p.ensName} — ${p.role}`}
                      meta={`auto <= $${p.autoApproveUsd} · max <= $${p.maxNotionalUsd} · slippage <= ${p.maxSlippageBps} bps · drawdown <= ${p.maxDailyDrawdownPct}%`}
                      trailing={<CountChip>{p.agentId.slice(0, 18)}</CountChip>}
                      onClick={() => {
                        setSelectedEns(ens);
                        setSwapAgentEns(ens);
                      }}
                    />
                  );
                })}
              </List>
            </Card>
          </TabPanel>

          <TabPanel value="hedera">
            <Card padded className="dm-card">
              <CardHeader
                icon="check"
                title="ML-DSA-65 + Hedera HCS Anchored Audit Chain"
                subtitle={`HTS ${state.hedera.htsTokenId} · HCS Topic ${state.hedera.hcsTopicId}`}
                action={<Chip tone="done">{verification.verifiedReceipts} verified receipts</Chip>}
              />
              <List>
                {receipts.slice(0, 10).map((r) => (
                  <ListRow
                    key={r.receiptId}
                    lead={<Icon name="check" size={16} />}
                    title={r.summary}
                    meta={`${r.actionType} · ${r.actorName} · #${r.seq} (${r.receiptHash.slice(0, 14)}...)`}
                    trailing={<CountChip>{r.epicRef}</CountChip>}
                  />
                ))}
              </List>
            </Card>
          </TabPanel>
        </Tabs>
      </PageHeader>
    </div>
  );
}
