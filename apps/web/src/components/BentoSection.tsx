import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '../lib/ergoMotion';
import type { WorkspaceResponse } from '../types';
import { ErgoMascot } from './ErgoMascot';
import { ErgoTelemetryDial } from './ErgoTelemetryDial';

interface Props {
  workspace: WorkspaceResponse;
  onOpenProof: () => void;
  onNavigate?: (url: string) => void;
}

const CONNECTORS = [
  { name: 'Hedera HCS', src: '/connectors/hedera.svg' },
  { name: 'Uniswap v4', src: '/connectors/uniswap.svg' },
  { name: 'ENS v2', src: '/connectors/ens.svg' },
  { name: 'Tachi BTC', src: '/connectors/tachi.svg' },
  { name: 'HTTP x402', src: '/connectors/x402.svg' },
  { name: 'Pyth Oracle', src: '/connectors/pyth.svg' },
];

export function BentoSection({ workspace, onOpenProof, onNavigate }: Props) {
  const sectionRef = useRef<HTMLElement>(null);
  const [inView, setInView] = useState(() => prefersReducedMotion());

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || prefersReducedMotion()) {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          io.disconnect();
        }
      },
      { threshold: 0.12 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const { telemetry, notifications, computeNode, agents, signedReceiptCount } = workspace;
  const maxBar = Math.max(1, ...telemetry.weeklyRunBars);

  const latencyPts = telemetry.latencySeriesMs;
  const maxLatency = Math.max(20, ...latencyPts);
  const minLatency = Math.min(10, ...latencyPts);
  const latencySpan = Math.max(1, maxLatency - minLatency);
  const sparkPairs = latencyPts.map((val, idx) => {
    const x = 8 + (idx / Math.max(1, latencyPts.length - 1)) * 184;
    const rawY = 60 - ((val - minLatency) / latencySpan) * 46;
    const y = Math.max(8, Math.min(62, rawY));
    return { x, y };
  });
  const sparkLinePath = sparkPairs.reduce((acc, pt, idx) => {
    if (idx === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
    const prev = sparkPairs[idx - 1];
    const cx = ((prev.x + pt.x) / 2).toFixed(1);
    return `${acc} C ${cx} ${prev.y.toFixed(1)}, ${cx} ${pt.y.toFixed(1)}, ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
  }, '');
  const lastSpark = sparkPairs[sparkPairs.length - 1] ?? { x: 192, y: 56 };
  const firstSpark = sparkPairs[0] ?? { x: 8, y: 12 };
  const sparkAreaPath = `${sparkLinePath} L ${lastSpark.x.toFixed(1)} 68 L ${firstSpark.x.toFixed(1)} 68 Z`;

  return (
    <section
      id="platform"
      ref={sectionRef}
      className="bento-section"
      data-inview={inView ? 'true' : 'false'}
      aria-labelledby="platform-heading"
    >
      <div className="bento-container">
        <header className="bento-header">
          <div>
            <div className="story-eyebrow">Built for agentic markets</div>
            <h2 id="platform-heading">Guardrails, fees, and cryptographic proofs in one view.</h2>
          </div>
          <p>
            Bind every agent to ENS limits, settle x402 compute on Hedera, and hold to approve big trades.
          </p>
        </header>

        <div className="bento-grid">
          {/* Card 1: Tall left radial execution dial */}
          <article className="bento-card bento-dial-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="card-kicker">Executions &amp; Proofs</span>
              <span style={{ fontSize: 12, color: 'var(--mint)', fontWeight: 600 }}>
                {signedReceiptCount} signed
              </span>
            </div>

            <ErgoTelemetryDial telemetry={telemetry} inView={inView} />

            <ul className="dial-receipt-list">
              {agents.slice(0, 3).map((agent) => (
                <li key={agent.id}>
                  <button
                    type="button"
                    className="bento-clickable-row"
                    onClick={() =>
                      onNavigate?.(`/workspace?view=team&agent=${encodeURIComponent(agent.handle)}`)
                    }
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}
                  >
                    <div>
                      <strong>{agent.handle} · {agent.role}</strong>
                      <span>{agent.model} via {agent.provider}</span>
                    </div>
                    <span style={{ color: 'var(--mint)', fontWeight: 600 }}>Ready ↗</span>
                  </button>
                </li>
              ))}
            </ul>
          </article>

          {/* Card 2: Top wide live alerts */}
          <article className="bento-card bento-notifications-card">
            <div className="sync-card-head">
              <span className="card-kicker">Always in sync</span>
              <button
                type="button"
                className="ghost-link"
                onClick={onOpenProof}
                style={{ padding: 0 }}
              >
                View history ↗
              </button>
            </div>
            <div className="notif-stack">
              {notifications.slice(0, 2).map((n, idx) => (
                <div
                  className="notif-pill"
                  key={n.id}
                  style={{ ['--notif-i' as string]: idx }}
                >
                  <div>
                    <div className="notif-pill-title">
                      {n.agentHandle} · {n.title}
                    </div>
                    <div className="notif-pill-sub">{n.subtitle}</div>
                  </div>
                  <span className="notif-time">{n.relativeTime}</span>
                </div>
              ))}
            </div>
            <div className="sync-policy-preview" aria-hidden="true">
              <div className="sync-policy-head">
                <span className="sync-policy-label">ENS firewall</span>
                <span className="sync-policy-badge">Verified</span>
              </div>
              <div className="sync-policy-line">ada.dopa.eth</div>
              <div className="sync-policy-code">maxSlip 35 bps · autoCap $500</div>
              <div className="sync-policy-foot">Anchored on Hedera 0.0.5142804</div>
            </div>
          </article>

          {/* Card 3: Activity Heatmap */}
          <article className="bento-card bento-activity-card">
            <div>
              <span className="card-kicker">Activity</span>
              <div className="big-metric">
                {telemetry.activeDays} <small>active days</small>
              </div>
            </div>
            <div className="heatmap-grid" aria-label="35-day agent activity grid">
              {telemetry.heatmapCells.slice(0, 35).map((lvl, idx) => (
                <div
                  key={idx}
                  className="heatmap-cell"
                  data-level={lvl}
                  style={{ ['--cell-i' as string]: idx }}
                />
              ))}
            </div>
          </article>

          {/* Card 4: Daily compute spend & self-sustaining net margin */}
          <article className="bento-card bento-spend-card">
            <div>
              <span className="card-kicker">Self-sustaining</span>
              <div className="big-metric">
                ${telemetry.dailySpendUsd.toFixed(2)} <small>compute</small>
              </div>
              <div className="metric-delta">{telemetry.spendDeltaLabel}</div>
            </div>
            <div>
              <svg viewBox="0 0 200 72" style={{ width: '100%', height: 78, marginTop: 14 }} aria-hidden="true">
                <defs>
                  <linearGradient id="ergo-spend-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--ergo-accent)" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="var(--ergo-accent)" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path className="sparkline-area" d={sparkAreaPath} fill="url(#ergo-spend-grad)" />
                <path
                  className="sparkline-stroke"
                  d={sparkLinePath}
                  pathLength={1}
                  fill="none"
                  stroke="var(--text)"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <circle
                  className="sparkline-beacon"
                  cx={lastSpark.x.toFixed(1)}
                  cy={lastSpark.y.toFixed(1)}
                  r="8"
                  fill="var(--ergo-accent)"
                />
                <circle cx={lastSpark.x.toFixed(1)} cy={lastSpark.y.toFixed(1)} r="4.5" fill="var(--ergo-accent)" />
              </svg>
              <div className="mono" style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                response time: {latencyPts[0] ?? 42} ms to {latencyPts[latencyPts.length - 1] ?? 14} ms
              </div>
            </div>
          </article>

          {/* Card 5: Weekly runs */}
          <article className="bento-card bento-runs-card">
            <div>
              <span className="card-kicker">Completed tasks</span>
              <div className="big-metric">
                {telemetry.totalRuns} <small>signed</small>
              </div>
            </div>
            <div className="bars-row" aria-label="Weekly completed task counts">
              {telemetry.weeklyRunBars.map((val, i) => (
                <div className="bar-col" key={i}>
                  <div
                    className="bar-fill"
                    style={{
                      height: `${Math.round((val / maxBar) * 52)}px`,
                      opacity: i === telemetry.weeklyRunBars.length - 1 ? 1 : 0.48,
                      ['--bar-i' as string]: i,
                    }}
                  />
                  <span>W{i + 1}</span>
                </div>
              ))}
            </div>
          </article>

          {/* Card 6: Connectors */}
          <article className="bento-card bento-integrations-card">
            <div className="integrations-layout">
              <div className="integrations-copy">
                <span className="card-kicker">Protocol stack</span>
                <h3 className="integrations-title">4 chains, 1 desk.</h3>
                <p className="integrations-summary">
                  Hedera HCS, Uniswap v4 hooks, ENS policies, and Tachi x402 without key leaks.
                </p>
              </div>
              <div className="integrations-cluster">
                <div className="integrations-mascot-peek" aria-hidden="true">
                  <ErgoMascot size={36} interactive={false} />
                </div>
                <div className="connector-tiles">
                  {CONNECTORS.map((c, idx) => (
                    <div
                      className="connector-tile"
                      key={c.name}
                      title={c.name}
                      style={{ ['--tile-i' as string]: idx }}
                    >
                      <img src={c.src} alt={c.name} loading="lazy" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </article>

          {/* Card 7: BYOC Compute Dock */}
          <article
            className="bento-card bento-compute-card bento-compute-card-btn"
            onClick={() => onNavigate?.('/workspace?view=compute')}
          >
            <div>
              <span className="card-kicker">Bring your compute</span>
              <div style={{ marginTop: 10, fontSize: 16, fontWeight: 600 }}>
                {computeNode.hostname}
              </div>
              <div style={{ marginTop: 4, fontSize: 12, color: 'var(--muted)' }}>
                {computeNode.cpuSummary}
              </div>
            </div>
            <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="verify-pin" style={{ color: 'var(--mint)' }}>
                {computeNode.inboundPorts} open firewall ports
              </span>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>{computeNode.mode}</span>
              {onNavigate && (
                <button
                  type="button"
                  className="ghost-link"
                  style={{ padding: 0, alignSelf: 'flex-start', marginTop: 4 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onNavigate('/workspace?view=compute');
                  }}
                >
                  Open Compute &amp; Vault ↗
                </button>
              )}
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
