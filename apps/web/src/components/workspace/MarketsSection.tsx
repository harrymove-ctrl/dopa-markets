import { useCallback, useEffect, useState } from "react";
import { cx } from "../../lib/agentes/cx";
import type {
  EnsAgentRecord,
  MarketStateSnapshot,
  TeamMember,
  UniswapQuoteResponse,
  UniswapStageSwapResponse,
  X402Challenge,
  X402PaymentReceipt,
  X402SignalResponse,
} from "../../types";
import { api } from "../../api";
import { AgentesIcon } from "./AgentesIcon";
import type { WorkspaceSection } from "./wsTypes";

interface MarketsSectionProps {
  actor: TeamMember;
  onRefreshWorkspace: () => Promise<unknown>;
  onSelectSection: (section: WorkspaceSection) => void;
  onNotify: (message: string, tone?: "success" | "error") => void;
  onToggleMobileDrawer: () => void;
}

export function MarketsSection({
  actor,
  onRefreshWorkspace,
  onSelectSection,
  onNotify,
  onToggleMobileDrawer,
}: MarketsSectionProps) {
  const [snapshot, setSnapshot] = useState<MarketStateSnapshot | null>(null);
  const [loading, setLoading] = useState(true);

  // Tachi x402 state
  const [x402Busy, setX402Busy] = useState(false);
  const [x402Status, setX402Status] = useState<number | null>(null);
  const [x402Challenge, setX402Challenge] = useState<X402Challenge | null>(null);
  const [x402Paid, setX402Paid] = useState<X402PaymentReceipt | null>(null);
  const [x402Signal, setX402Signal] = useState<X402SignalResponse | null>(null);

  // Uniswap v4 guarded swap state
  const [pair, setPair] = useState("ETH/USDC");
  const [amountUsd, setAmountUsd] = useState("1850");
  const [slippageBps, setSlippageBps] = useState("25");
  const [hasStopLoss, setHasStopLoss] = useState(true);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quote, setQuote] = useState<UniswapQuoteResponse | null>(null);
  const [stageResult, setStageResult] = useState<UniswapStageSwapResponse | null>(null);

  // ENS policy editor state
  const [selectedEnsName, setSelectedEnsName] = useState("ada.dopa.eth");
  const [editAutoCap, setEditAutoCap] = useState("500");
  const [editSlipBps, setEditSlipBps] = useState("35");
  const [ensBusy, setEnsBusy] = useState(false);

  // Hedera treasury state
  const [hederaBusy, setHederaBusy] = useState(false);

  const loadMarkets = useCallback(async () => {
    try {
      const data = await api.getMarketsOverview();
      setSnapshot(data);
      const current =
        data.ensRecords.find((r) => r.ensName === selectedEnsName) ?? data.ensRecords[0];
      if (current) {
        setSelectedEnsName(current.ensName);
        setEditAutoCap(String(current.policy.autoApproveUsd));
        setEditSlipBps(String(current.policy.maxSlippageBps));
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to load market state", "error");
    } finally {
      setLoading(false);
    }
  }, [onNotify, selectedEnsName]);

  useEffect(() => {
    void loadMarkets();
  }, [loadMarkets]);

  const handleSelectEns = (rec: EnsAgentRecord) => {
    setSelectedEnsName(rec.ensName);
    setEditAutoCap(String(rec.policy.autoApproveUsd));
    setEditSlipBps(String(rec.policy.maxSlippageBps));
  };

  const handleRequestX402 = async () => {
    setX402Busy(true);
    setX402Signal(null);
    setX402Paid(null);
    try {
      const res = await api.requestX402Signal(undefined, "btc-orderflow-v1");
      if (res.status === 402) {
        setX402Status(402);
        setX402Challenge(res.challenge);
        onNotify("HTTP 402 Payment Required returned by /api/markets/x402/signal", "success");
      } else {
        setX402Status(200);
        setX402Signal(res.signal);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "x402 request failed", "error");
    } finally {
      setX402Busy(false);
    }
  };

  const handlePayAndUnlockX402 = async () => {
    if (!x402Challenge) return;
    setX402Busy(true);
    try {
      const paid = await api.payX402ViaTachi({
        nonce: x402Challenge.nonce,
        signalId: x402Challenge.signalId,
        payerAgent: "@astra",
        actorId: actor.id,
      });
      setX402Paid(paid);
      const unlocked = await api.requestX402Signal(paid.xPaymentToken, x402Challenge.signalId);
      if (unlocked.status === 200) {
        setX402Status(200);
        setX402Signal(unlocked.signal);
        setX402Challenge(null);
        onNotify(
          `Settled ${paid.amountSats} sats via Tachi SatVM and unlocked HTTP 200 signal`,
          "success",
        );
      }
      await Promise.all([loadMarkets(), onRefreshWorkspace()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Tachi payment failed", "error");
    } finally {
      setX402Busy(false);
    }
  };

  const handleQuoteSwap = async () => {
    setQuoteBusy(true);
    setStageResult(null);
    try {
      const q = await api.quoteUniswapSwap({
        pair,
        amountUsd: Number(amountUsd) || 0,
        slippageBps: Number(slippageBps) || 0,
        agentHandle: "@ada",
        hasStopLoss,
        dailyDrawdownPct: 0.45,
        secondsSinceLastTrade: 120,
      });
      setQuote(q);
      onNotify(`Firewall verdict: ${q.verdict.ruleCode}`, "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Uniswap quote failed", "error");
    } finally {
      setQuoteBusy(false);
    }
  };

  const handleExecuteOrStageSwap = async () => {
    setQuoteBusy(true);
    try {
      const res = await api.stageUniswapSwap({
        pair,
        amountUsd: Number(amountUsd) || 0,
        slippageBps: Number(slippageBps) || 0,
        agentHandle: "@ada",
        actorId: actor.id,
        hasStopLoss,
        dailyDrawdownPct: 0.45,
        secondsSinceLastTrade: 120,
      });
      setStageResult(res);
      setQuote(res.quote);
      onNotify(
        res.status === "executed"
          ? `Auto-executed $${res.quote.amountInUsd} ${res.quote.pair} via DopaRiskGuardHook`
          : `Staged ${res.checkpointId} for 0.6s Hold-to-Approve in Approvals`,
        "success",
      );
      await Promise.all([loadMarkets(), onRefreshWorkspace()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Swap blocked by risk firewall", "error");
    } finally {
      setQuoteBusy(false);
    }
  };

  const handleSaveEnsPolicy = async () => {
    setEnsBusy(true);
    try {
      const res = await api.updateEnsPolicy(selectedEnsName, {
        autoApproveUsd: Number(editAutoCap),
        maxSlippageBps: Number(editSlipBps),
        actorId: actor.id,
      });
      onNotify(
        `Updated ${res.record.ensName} policy (HCS seq #${res.hcsAnchor.sequenceNumber})`,
        "success",
      );
      await Promise.all([loadMarkets(), onRefreshWorkspace()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "ENS update failed", "error");
    } finally {
      setEnsBusy(false);
    }
  };

  const handleHederaSettle = async (kind: "fee_earned" | "compute_spend", amountUsd: number) => {
    setHederaBusy(true);
    try {
      const memo =
        kind === "fee_earned"
          ? "Counterparty execution fee settled to HTS USDC"
          : "Autonomous inference compute batch settled via Hedera";
      const res = await api.settleHederaTreasury({
        kind,
        amountUsd,
        memo,
        actorId: actor.id,
      });
      onNotify(
        `${kind === "fee_earned" ? "+" : "-"}$${amountUsd.toFixed(2)} anchored to HCS seq #${res.anchor.sequenceNumber}`,
        "success",
      );
      await Promise.all([loadMarkets(), onRefreshWorkspace()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Hedera settlement failed", "error");
    } finally {
      setHederaBusy(false);
    }
  };

  const selectedEns =
    snapshot?.ensRecords.find((r) => r.ensName === selectedEnsName) ?? snapshot?.ensRecords[0];
  const treasury = snapshot?.hederaTreasury;

  return (
    <section className="ws-home" data-testid="markets-desk-view">
      <header className="ws-page-head">
        <div>
          <span className="ws-kicker">ETHGlobal Agentic Markets · 4 Stacked Tracks</span>
          <h1>Autonomous Market Desk</h1>
          <p>
            Execute real HTTP 402 Tachi payments, Uniswap v4 guarded swaps, ENS policy updates, and
            self-sustaining Hedera settlements.
          </p>
        </div>
        <div className="ws-page-actions">
          <button
            type="button"
            className="ws-btn ws-btn-ghost ws-mobile-nav-btn"
            onClick={onToggleMobileDrawer}
          >
            <AgentesIcon name="sidebarLeft" size={14} />
            <span>Menu</span>
          </button>
          <button
            type="button"
            className="ws-btn ws-btn-secondary"
            onClick={() => onSelectSection("approvals")}
          >
            <span>Open Approvals</span>
          </button>
          <button
            type="button"
            className="ws-btn ws-btn-primary"
            onClick={() => void loadMarkets()}
            disabled={loading}
          >
            <span>Refresh State</span>
          </button>
        </div>
      </header>

      <div className="ws-bento-grid markets-grid">
        {/* Card 1: Tachi BTC x402 Gate */}
        <article className="ws-card" data-testid="market-x402-card">
          <div className="ws-card-head">
            <div>
              <span className="ws-kicker">Tachi BTC · HTTP x402</span>
              <h2>Pay-Per-Signal Orderflow Gate</h2>
            </div>
            <span
              className={cx(
                "ws-pill",
                x402Status === 200 ? "is-mint" : x402Status === 402 ? "is-warn" : "",
              )}
              data-testid="x402-status-pill"
            >
              {x402Status === 200
                ? "HTTP 200 Unlocked"
                : x402Status === 402
                  ? "HTTP 402 Required"
                  : `${snapshot?.tachiPaymentsCount ?? 1} settled`}
            </span>
          </div>

          <p className="ws-muted-copy">
            Requests <code className="mono">/api/markets/x402/signal</code> without a token to
            receive a live HTTP 402 challenge, then settles 250 sats via @astra on Tachi SatVM.
          </p>

          {x402Challenge && (
            <div className="ws-diff-box" data-testid="x402-challenge-box">
              <div>HTTP/1.1 402 Payment Required</div>
              <div>X-PAYMENT-REQUIRED: {x402Challenge.scheme}</div>
              <div>Amount: {x402Challenge.amountSats} sats (${x402Challenge.amountUsd})</div>
              <div>TAURUS Vault: {x402Challenge.payToTaurusVault}</div>
              <div>Nonce: {x402Challenge.nonce}</div>
            </div>
          )}

          {x402Signal && (
            <div className="ws-diff-box" data-testid="x402-signal-box">
              <div>+ Unlocked via {x402Signal.paymentScheme}</div>
              <div>+ Pair: {x402Signal.signal.pair} ({x402Signal.signal.bias})</div>
              <div>+ Entry: {x402Signal.signal.entryZone}</div>
              <div>+ Stop: {x402Signal.signal.invalidationStop}</div>
              <div>+ 2R Target: {x402Signal.signal.target2r}</div>
              <div>+ Tachi Flow: {x402Signal.signal.tachiBtcOrderflow}</div>
              {x402Paid && <div>+ HCS Anchor Seq #{x402Paid.hcsAnchor.sequenceNumber}</div>}
            </div>
          )}

          <div className="ws-card-actions">
            <button
              type="button"
              className="ws-btn ws-btn-secondary"
              data-testid="x402-request-btn"
              onClick={() => void handleRequestX402()}
              disabled={x402Busy}
            >
              <span>Request Signal (HTTP 402)</span>
            </button>
            <button
              type="button"
              className="ws-btn ws-btn-primary"
              data-testid="x402-pay-btn"
              onClick={() => void handlePayAndUnlockX402()}
              disabled={x402Busy || !x402Challenge}
            >
              <span>Pay 250 sats via @astra</span>
            </button>
          </div>
        </article>

        {/* Card 2: Uniswap v4 Guarded Swap + Risk Firewall */}
        <article className="ws-card" data-testid="market-uniswap-card">
          <div className="ws-card-head">
            <div>
              <span className="ws-kicker">Uniswap v4 · DopaRiskGuardHook</span>
              <h2>ENS-Bounded Swap Firewall</h2>
            </div>
            <span
              className={cx(
                "ws-pill",
                quote?.verdict.decision === "AUTO_ALLOW"
                  ? "is-mint"
                  : quote?.verdict.decision === "REQUIRE_HUMAN_HOLD"
                    ? "is-warn"
                    : quote?.verdict.decision === "BLOCKED"
                      ? "is-danger"
                      : "",
              )}
              data-testid="uniswap-verdict-pill"
            >
              {quote ? quote.verdict.ruleCode : "Ready"}
            </span>
          </div>

          <div className="markets-form-grid">
            <label className="markets-field">
              <span>Pair</span>
              <select value={pair} onChange={(e) => setPair(e.target.value)}>
                <option value="ETH/USDC">ETH/USDC</option>
                <option value="WBTC/USDC">WBTC/USDC</option>
                <option value="HBAR/USDC">HBAR/USDC</option>
              </select>
            </label>
            <label className="markets-field">
              <span>Notional (USD)</span>
              <input
                type="number"
                value={amountUsd}
                onChange={(e) => setAmountUsd(e.target.value)}
                data-testid="uniswap-notional-input"
              />
            </label>
            <label className="markets-field">
              <span>Slippage (bps)</span>
              <input
                type="number"
                value={slippageBps}
                onChange={(e) => setSlippageBps(e.target.value)}
                data-testid="uniswap-slippage-input"
              />
            </label>
            <label className="markets-checkbox">
              <input
                type="checkbox"
                checked={hasStopLoss}
                onChange={(e) => setHasStopLoss(e.target.checked)}
              />
              <span>Stop-Loss Bound</span>
            </label>
          </div>

          {quote && (
            <div className="ws-diff-box" data-testid="uniswap-quote-box">
              <div>
                Quote: ${quote.amountInUsd.toFixed(2)} -&gt; {quote.expectedOutAmount}{" "}
                {quote.outSymbol} ({quote.priceImpactBps} bps impact)
              </div>
              <div>Hook: {quote.hookAddress}</div>
              <div>Firewall: {quote.verdict.reason}</div>
            </div>
          )}

          {stageResult && (
            <div className="ws-muted-copy" data-testid="uniswap-stage-status">
              {stageResult.status === "executed"
                ? `Auto-executed in ${stageResult.receipt.id} (HCS #${stageResult.hcsAnchor.sequenceNumber}).`
                : `Staged ${stageResult.checkpointId} for 0.6s Hold-to-Approve.`}
            </div>
          )}

          <div className="ws-card-actions">
            <button
              type="button"
              className="ws-btn ws-btn-secondary"
              data-testid="uniswap-quote-btn"
              onClick={() => void handleQuoteSwap()}
              disabled={quoteBusy}
            >
              <span>Quote &amp; Check ENS</span>
            </button>
            <button
              type="button"
              className="ws-btn ws-btn-primary"
              data-testid="uniswap-stage-btn"
              onClick={() => void handleExecuteOrStageSwap()}
              disabled={quoteBusy}
            >
              <span>Execute / Stage Swap</span>
            </button>
          </div>
        </article>

        {/* Card 3: ENS Agent Identity & Policy */}
        <article className="ws-card" data-testid="market-ens-card">
          <div className="ws-card-head">
            <div>
              <span className="ws-kicker">ENS v2 · ERC-8004 Policy</span>
              <h2>Agent Identity &amp; Text Records</h2>
            </div>
            <span className="ws-pill is-mint">{selectedEns?.ensName ?? "ada.dopa.eth"}</span>
          </div>

          <div className="markets-ens-tabs" role="tablist" aria-label="Agent ENS names">
            {(snapshot?.ensRecords ?? []).map((rec) => (
              <button
                key={rec.ensName}
                type="button"
                role="tab"
                aria-selected={rec.ensName === selectedEns?.ensName}
                className={cx("ws-chip", rec.ensName === selectedEns?.ensName && "is-active")}
                onClick={() => handleSelectEns(rec)}
              >
                {rec.ensName}
              </button>
            ))}
          </div>

          {selectedEns && (
            <>
              <div className="ws-diff-box mono" style={{ fontSize: 12 }}>
                <div>Agent ID: {selectedEns.erc8004AgentId}</div>
                <div>com.dopa.policy.autoApproveUsd = {selectedEns.policy.autoApproveUsd}</div>
                <div>com.dopa.policy.maxNotionalUsd = {selectedEns.policy.maxNotionalUsd}</div>
                <div>com.dopa.policy.maxSlippageBps = {selectedEns.policy.maxSlippageBps}</div>
                <div>com.dopa.policy.maxDailyDrawdownPct = {selectedEns.policy.maxDailyDrawdownPct}%</div>
              </div>

              <div className="markets-form-grid">
                <label className="markets-field">
                  <span>Auto-Approve Cap ($)</span>
                  <input
                    type="number"
                    value={editAutoCap}
                    onChange={(e) => setEditAutoCap(e.target.value)}
                    data-testid="ens-autocap-input"
                  />
                </label>
                <label className="markets-field">
                  <span>Max Slippage (bps)</span>
                  <input
                    type="number"
                    value={editSlipBps}
                    onChange={(e) => setEditSlipBps(e.target.value)}
                    data-testid="ens-slippage-input"
                  />
                </label>
              </div>
            </>
          )}

          <div className="ws-card-actions">
            <button
              type="button"
              className="ws-btn ws-btn-primary"
              data-testid="ens-save-btn"
              onClick={() => void handleSaveEnsPolicy()}
              disabled={ensBusy || !selectedEns}
            >
              <span>Save ENS Policy</span>
            </button>
          </div>
        </article>

        {/* Card 4: Hedera Self-Sustaining Treasury & HCS Anchors */}
        <article className="ws-card" data-testid="market-hedera-card">
          <div className="ws-card-head">
            <div>
              <span className="ws-kicker">Hedera · HTS &amp; HCS</span>
              <h2>Self-Sustaining Agent Treasury</h2>
            </div>
            <span
              className={cx("ws-pill", treasury?.selfSustaining ? "is-mint" : "is-warn")}
              data-testid="hedera-sustaining-pill"
            >
              {treasury?.selfSustaining ? "Self-Sustaining" : "Deficit"}
            </span>
          </div>

          {treasury && (
            <>
              <div className="markets-kpis">
                <div>
                  <span className="ws-kicker">Earned Fees</span>
                  <strong className="mono" data-testid="hedera-earned-val">
                    ${treasury.earnedFeesUsd.toFixed(2)}
                  </strong>
                </div>
                <div>
                  <span className="ws-kicker">Compute Spend</span>
                  <strong className="mono">${treasury.computeSpendUsd.toFixed(2)}</strong>
                </div>
                <div>
                  <span className="ws-kicker">Net Margin</span>
                  <strong className="mono" style={{ color: "var(--mint)" }}>
                    +${treasury.netMarginUsd.toFixed(2)}
                  </strong>
                </div>
                <div>
                  <span className="ws-kicker">Runway</span>
                  <strong className="mono">{treasury.runwayHours}h</strong>
                </div>
              </div>

              <div className="ws-diff-box mono" style={{ fontSize: 12 }}>
                {(snapshot?.hcsAnchors ?? []).slice(0, 4).map((a) => (
                  <div key={a.sequenceNumber}>
                    HCS #{a.sequenceNumber} · {a.actionType} · {a.receiptHash.slice(0, 14)}...
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="ws-card-actions">
            <button
              type="button"
              className="ws-btn ws-btn-primary"
              data-testid="hedera-earn-btn"
              onClick={() => void handleHederaSettle("fee_earned", 45)}
              disabled={hederaBusy}
            >
              <span>+ $45 Counterparty Fee</span>
            </button>
            <button
              type="button"
              className="ws-btn ws-btn-secondary"
              data-testid="hedera-spend-btn"
              onClick={() => void handleHederaSettle("compute_spend", 6)}
              disabled={hederaBusy}
            >
              <span>Pay $6 Compute</span>
            </button>
          </div>
        </article>
      </div>
    </section>
  );
}
