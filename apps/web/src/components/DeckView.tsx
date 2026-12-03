import { useEffect, useState } from 'react';
import { ErgoIconMark } from './ErgoBrandMark';

interface DeckViewProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onNavigate: (url: string) => void;
}

interface SlideSpec {
  id: string;
  kicker: string;
  title: string;
  lead: string;
  bullets: Array<{ label: string; detail: string }>;
  metric: { value: string; caption: string };
}

const SLIDES: SlideSpec[] = [
  {
    id: 'problem',
    kicker: '01 · Problem',
    title: 'Autonomous trading agents have zero deterministic guardrails.',
    lead: 'Most market agents hold raw private keys, leak treasury funds on bad slippage or prompt injection, and leave no verifiable audit trail.',
    bullets: [
      { label: 'Unbounded risk', detail: 'No hard slippage, stop-loss, or daily drawdown circuit breaker before execution.' },
      { label: 'Invisible spend', detail: 'Inference and data costs burn capital with zero proof of counterparty revenue.' },
      { label: 'Key exposure', detail: 'Agents share workspace memory across internal strategy rooms and external LPs.' },
    ],
    metric: { value: '0', caption: 'raw keys exposed inside agent prompts' },
  },
  {
    id: 'solution',
    kicker: '02 · Solution',
    title: 'Dopa binds every market agent to ENS limits, a swap hook, and human warrants.',
    lead: 'Built on Ergo Labs multiplayer workspace continuity, Dopa lets autonomous agents quote, pay x402 feeds, and settle fees while failing closed on every risk rule.',
    bullets: [
      { label: 'Auto under cap', detail: 'Micro-rebalances inside ENS bounds execute autonomously in milliseconds.' },
      { label: 'Hold 0.6s above cap', detail: 'Trades above autoApproveUsd stage a canonical SHA-256 warrant for human sign-off.' },
      { label: 'Immutable proof', detail: 'Every turn and approval signs NIST FIPS 204 ML-DSA-65 and anchors to Hedera HCS.' },
    ],
    metric: { value: '0.6s', caption: 'SHA-256 bound human Hold-to-Approve gate' },
  },
  {
    id: 'stack',
    kicker: '03 · 4-Sponsor Stack',
    title: 'One unified execution loop across Hedera, Uniswap v4, ENS, and Tachi.',
    lead: 'Each protocol handles the exact layer it excels at without synthetic glue or centralized trust.',
    bullets: [
      { label: 'Hedera ($15K)', detail: 'Self-sustaining HTS USDC fee pool paying compute plus HCS topic 0.0.5142804 audit trail.' },
      { label: 'Uniswap v4 ($5K)', detail: 'DopaRiskGuardHook beforeSwap verification for slippage, notional, cooldown, and warrants.' },
      { label: 'ENS v2 ($5K) + Tachi ($1.75K)', detail: '*.dopa.eth policy text records plus native BTC HTTP 402 SatVM signal settlement.' },
    ],
    metric: { value: '4', caption: 'protocol layers unified in one desk' },
  },
  {
    id: 'firewall',
    kicker: '04 · Deterministic Risk Firewall',
    title: 'Fail-closed evaluation shared with live multi-venue quant desks.',
    lead: 'Pure Rust evaluate_swap_policy rejects violations before any transaction or signing key is touched.',
    bullets: [
      { label: 'ENS_POLICY_UNBOUND', detail: 'Blocks execution if the agent has no verified *.dopa.eth policy record.' },
      { label: 'SLIPPAGE & DRAWDOWN', detail: 'Rejects slippage > maxSlippageBps, missing stop-loss, or daily drawdown >= 3.0%.' },
      { label: 'TOCTOU Guard', detail: 'Approvals verify exact payloadSha256 so mutated quotes cannot slip through.' },
    ],
    metric: { value: '100%', caption: 'fail-closed pre-trade policy checks' },
  },
  {
    id: 'x402',
    kicker: '05 · Tachi BTC x402',
    title: 'Real HTTP 402 Payment Required -> Tachi SatVM -> HTTP 200 OK.',
    lead: 'Agents discover and pay for native Bitcoin orderflow intelligence autonomously with single-use replay protection.',
    bullets: [
      { label: 'Challenge', detail: 'GET /api/markets/x402/signal returns HTTP 402 with X-PAYMENT-REQUIRED header.' },
      { label: 'Settlement', detail: '@astra pays 250 sats via Tachi SatVM TAURUS vault and receives X-PAYMENT proof.' },
      { label: 'Replay protection', detail: 'Consumed nonces immediately revert to HTTP 402 on duplicate requests.' },
    ],
    metric: { value: '250 sats', caption: 'per verified native BTC orderflow unlock' },
  },
  {
    id: 'hedera',
    kicker: '06 · Self-Sustaining Economics',
    title: 'Agents earn counterparty fees and pay their own compute bills on Hedera.',
    lead: 'Lia tracks HTS USDC execution fees against inference spend in real time and anchors every receipt to Hedera HCS.',
    bullets: [
      { label: 'Net Margin', detail: '$312.40 earned counterparty fees vs $48.20 compute spend (+$264.20 net surplus).' },
      { label: 'Runway', detail: '1,480 hours of autonomous inference runway visible to operators and LPs.' },
      { label: 'Mirror Node Proof', detail: 'Every ML-DSA-65 receipt hash links to an ordered HCS consensus sequence.' },
    ],
    metric: { value: '1,480h', caption: 'self-sustaining compute runway' },
  },
  {
    id: 'continuity',
    kicker: '07 · ETHGlobal Continuity Disclosure',
    title: 'Built transparently on Ergo Labs multiplayer UI and ML-DSA-65 ledger.',
    lead: 'Pre-existing ErgoBot canvas motion, tokens, and post-quantum signing stayed intact; all market protocols are new.',
    bullets: [
      { label: 'Pre-existing base', detail: 'Monochrome DESIGN.md tokens, FLIP header, scroll mascot, ML-DSA-65 hash chain.' },
      { label: 'New for ETHGlobal', detail: 'risk_firewall.rs, DopaRiskGuardHook.sol, real HTTP 402 x402 API, ENS editor, Hedera HCS.' },
      { label: 'New Surfaces', detail: '/workspace?view=markets interactive desk and /deck presentation.' },
    ],
    metric: { value: '28/28', caption: 'Rust unit and HTTP integration tests passing' },
  },
  {
    id: 'roadmap',
    kicker: '08 · Roadmap & Live Demo',
    title: 'From hackathon desk to live multi-venue execution firewall.',
    lead: 'Dopa primitives compound directly into multi-account FX, crypto, and on-chain treasury execution.',
    bullets: [
      { label: 'Today', detail: 'Interactive Market Desk (/workspace?view=markets), Hold-to-Approve, and Rust API.' },
      { label: 'Next 30 Days', detail: 'Sepolia Uniswap v4 PoolManager deployment and live Hedera Mainnet HCS mirror sync.' },
      { label: 'Long-Term', detail: 'Open-source action-bound execution firewall for every autonomous market agent.' },
    ],
    metric: { value: 'Live', caption: 'Try all 4 tracks inside /workspace?view=markets' },
  },
];

export function DeckView({ theme, onToggleTheme, onNavigate }: DeckViewProps) {
  const [idx, setIdx] = useState(0);
  const slide = SLIDES[idx] ?? SLIDES[0];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        setIdx((i) => Math.min(SLIDES.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        setIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="updates-shell deck-shell" data-testid="deck-view">
      <header className="updates-topbar">
        <div className="updates-topbar-inner">
          <div className="updates-brand-cluster">
            <button
              type="button"
              className="brand-link updates-brand-btn"
              onClick={() => onNavigate('/')}
              aria-label="Back to Dopa landing"
            >
              <ErgoIconMark size={22} className="brand-mark-svg" />
              <span className="brand-wordmark">dopa</span>
            </button>
            <span className="updates-crumb-sep" aria-hidden="true">/</span>
            <span className="updates-crumb-current">Pitch Deck</span>
          </div>

          <nav className="updates-nav-links" aria-label="Deck navigation">
            <button type="button" className="updates-nav-link" onClick={() => onNavigate('/')}>
              ← Landing
            </button>
            <button
              type="button"
              className="updates-nav-link"
              onClick={() => onNavigate('/workspace?view=markets')}
            >
              Market Desk ↗
            </button>
            <button type="button" className="updates-nav-link" onClick={() => window.print()}>
              Print / PDF
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>
          </nav>
        </div>
      </header>

      <main className="deck-main">
        <article className="deck-stage" data-testid="deck-slide-card">
          <div className="deck-stage-top">
            <span className="story-eyebrow">{slide.kicker}</span>
            <span className="mono deck-counter">
              {String(idx + 1).padStart(2, '0')} / {String(SLIDES.length).padStart(2, '0')}
            </span>
          </div>

          <div className="deck-body-grid">
            <div>
              <h1 className="deck-title">{slide.title}</h1>
              <p className="deck-lead">{slide.lead}</p>
              <ul className="deck-bullets">
                {slide.bullets.map((b) => (
                  <li key={b.label}>
                    <strong>{b.label}:</strong> {b.detail}
                  </li>
                ))}
              </ul>
            </div>

            <aside className="deck-metric-well">
              <strong className="mono">{slide.metric.value}</strong>
              <span>{slide.metric.caption}</span>
            </aside>
          </div>

          <div className="deck-controls">
            <button
              type="button"
              className="secondary-btn"
              onClick={() => setIdx((i) => Math.max(0, i - 1))}
              disabled={idx === 0}
            >
              ← Previous
            </button>
            <div className="deck-dots" role="tablist" aria-label="Slide selector">
              {SLIDES.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={i === idx}
                  aria-label={`Slide ${i + 1}: ${s.title}`}
                  className={`deck-dot ${i === idx ? 'is-active' : ''}`}
                  onClick={() => setIdx(i)}
                />
              ))}
            </div>
            <button
              type="button"
              className="primary-pill-btn"
              onClick={() => setIdx((i) => Math.min(SLIDES.length - 1, i + 1))}
              disabled={idx === SLIDES.length - 1}
            >
              Next →
            </button>
          </div>
        </article>
      </main>
    </div>
  );
}
