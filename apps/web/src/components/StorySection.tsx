import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ActionStepPreview, DemoChatResponse } from '../types';
import { clamp, ergoScroll, prefersReducedMotion } from '../lib/ergoMotion';
import { ErgoMascot } from './ErgoMascot';

export interface StreamingTurnState {
  agentHandle: string;
  prompt: string;
  statusLabel: string;
  steps: ActionStepPreview[];
}

interface Props {
  activeTurn: DemoChatResponse | null;
  streamState: StreamingTurnState | null;
  busy: boolean;
  onRunPrompt: (agentHandle: string, prompt: string) => Promise<void>;
  onOpenProof: () => void;
  onNavigate?: (url: string) => void;
}

const SCENARIOS = [
  {
    label: 'Pay x402 BTC Signal',
    agent: '@astra',
    prompt: '@astra Request the Tachi BTC orderflow signal over HTTP 402 and settle 250 sats via SatVM.',
  },
  {
    label: 'Anchor Hedera Fees',
    agent: '@lia',
    prompt: '@lia Verify Hedera HTS fee margin vs compute spend and anchor latest sequence to HCS.',
  },
  {
    label: 'Audit ENS Policy',
    agent: '@theo',
    prompt: '@theo Verify ada.dopa.eth slippage limits, drawdown circuit breaker, and stop-loss bounds.',
  },
];

const DEFAULT_STEPS: ActionStepPreview[] = [
  { step: '01', detail: 'Resolved ada.dopa.eth ENS bounds (autoCap $500, maxSlip 35 bps)', owner: '@theo', timing: '24 ms' },
  { step: '02', detail: 'Simulated $380 ETH/USDC swap on DopaRiskGuardHook', owner: '@ada', timing: '145 ms' },
  { step: '03', detail: 'Anchored ML-DSA-65 receipt to Hedera HCS topic 0.0.5142804', owner: '@lia', timing: '1.4 ms' },
];

export function StorySection({
  activeTurn,
  streamState,
  busy,
  onRunPrompt,
  onOpenProof,
  onNavigate,
}: Props) {
  const sectionRef = useRef<HTMLElement>(null);
  const [selectedAgent, setSelectedAgent] = useState('@ada');
  const [promptInput, setPromptInput] = useState('');
  const [lastScenarioPrompt, setLastScenarioPrompt] = useState<string | null>(null);
  const [inView, setInView] = useState(() => prefersReducedMotion());

  // Smoothed visual scroll choreography via ergoScroll (zero setState per frame)
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;

    if (prefersReducedMotion()) {
      el.style.setProperty('--story-p', '1');
      el.style.setProperty('--story-glow', '1');
      el.setAttribute('data-inview', 'true');
      return;
    }

    const unsubscribe = ergoScroll.subscribe(() => {
      const rect = el.getBoundingClientRect();
      const vh = Math.max(1, window.innerHeight);
      const progress = clamp((vh * 0.9 - rect.top) / Math.max(1, vh * 0.58), 0, 1);
      const glow = Math.sin(progress * Math.PI * 0.85);
      el.style.setProperty('--story-p', progress.toFixed(3));
      el.style.setProperty('--story-glow', glow.toFixed(3));
      if (progress > 0.14) {
        el.setAttribute('data-inview', 'true');
      }
    });

    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          el.setAttribute('data-inview', 'true');
        }
      },
      { threshold: 0.12 },
    );
    io.observe(el);

    return () => {
      unsubscribe();
      io.disconnect();
    };
  }, []);

  const displayPrompt =
    streamState?.prompt ??
    activeTurn?.prompt ??
    '@ada Check ada.dopa.eth slippage bounds, execute the $380 ETH/USDC micro-rebalance, and stage the $1,850 pool rebalance for Hold-to-Approve.';
  const displayAgent = streamState?.agentHandle ?? activeTurn?.agentHandle ?? '@ada';
  const displayTitle = streamState
    ? `${displayAgent} is running your steps...`
    : (activeTurn?.replyTitle ?? 'ETH/USDC micro-rebalance settled; $1,850 warrant staged.');
  const displaySummary = streamState
    ? streamState.statusLabel
    : (activeTurn?.replySummary ??
      'Executed $380 ETH/USDC automatically within ada.dopa.eth limits, flagged $1,850 for 0.6s Hold-to-Approve, and anchored the proof to Hedera HCS.');
  const displaySteps =
    streamState && streamState.steps.length > 0
      ? streamState.steps
      : (activeTurn?.steps ?? DEFAULT_STEPS);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = promptInput.trim();
    if (!trimmed || busy) return;
    setLastScenarioPrompt(trimmed);
    await onRunPrompt(selectedAgent, trimmed);
    setPromptInput('');
  }

  return (
    <section
      id="how-it-works"
      ref={sectionRef}
      className="scroll-story"
      data-inview={inView ? 'true' : 'false'}
      aria-labelledby="story-heading"
    >
      <div className="story-ambient-spotlight" aria-hidden="true" />
      <div className="story-shell">
        <header className="story-heading">
          <div className="story-eyebrow">One intent to settlement</div>
          <h2 id="story-heading">Ask in desk chat. Agents quote, guard, and settle on-chain.</h2>
        </header>

        <div className="story-stage-card">
          <div className="story-request">
            <p className="story-request-prompt">{displayPrompt}</p>
            <div className="story-composer-meta">
              <span>Dopa Market Desk</span>
              <span className="mono">{displayAgent} · {displayAgent.replace('@', '')}.dopa.eth</span>
            </div>
          </div>

          <div className="story-thinking-row" aria-live="polite">
            <div className="story-mascot-dock" data-story-mascot-dock>
              <ErgoMascot size={36} interactive={false} thinking={busy} />
            </div>
            <div className={`thinking-dots ${busy ? 'is-busy' : ''}`} aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <span style={{ fontSize: 13, color: 'var(--muted)' }}>
              {streamState?.statusLabel ??
                (busy ? 'Saving check log on your workspace...' : 'Every step saved in a clear activity record')}
            </span>
          </div>

          <article className={`story-answer ${busy ? 'is-streaming' : ''}`}>
            <div className="story-answer-top">
              <span className="story-answer-agent">{displayAgent} · Checked Run</span>
              <button
                type="button"
                className="story-verified-chip"
                onClick={onOpenProof}
                style={{ border: 0, cursor: 'pointer' }}
              >
                Verified log
              </button>
            </div>
            <h3 className="story-answer-title">{displayTitle}</h3>
            <p className="story-answer-lead">{displaySummary}</p>

            <ul className="story-steps-list">
              {displaySteps.map((s, idx) => (
                <li key={`${s.step}-${s.detail}`} style={{ ['--step-i' as string]: idx }}>
                  <span className="story-step-num">{s.step}</span>
                  <div className="story-step-body">
                    <strong>{s.detail}</strong>
                    <span>{s.owner} · completed step</span>
                  </div>
                  <div className="story-step-meta">{s.timing}</div>
                </li>
              ))}
            </ul>
          </article>
        </div>

        <div className="live-sandbox" aria-label="Interactive Ergo prompt sandbox">
          <div className="live-sandbox-chips">
            {SCENARIOS.map((sc) => (
              <button
                key={sc.label}
                type="button"
                className={`scenario-chip ${
                  promptInput === sc.prompt || lastScenarioPrompt === sc.prompt || activeTurn?.prompt === sc.prompt
                    ? 'is-active'
                    : ''
                }`}
                onClick={() => {
                  setSelectedAgent(sc.agent);
                  setPromptInput(sc.prompt);
                  setLastScenarioPrompt(sc.prompt);
                  void onRunPrompt(sc.agent, sc.prompt).then(() => setPromptInput(''));
                }}
                disabled={busy}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <form className="sandbox-input-row" onSubmit={handleSubmit}>
            <select
              className="sandbox-select"
              aria-label="Choose teammate agent"
              value={selectedAgent}
              onChange={(e) => setSelectedAgent(e.target.value)}
            >
              <option value="@astra">@astra (Tachi x402)</option>
              <option value="@lia">@lia (Hedera HCS)</option>
              <option value="@theo">@theo (ENS &amp; Risk)</option>
              <option value="@ada">@ada (Uniswap v4)</option>
            </select>
            <input
              className="sandbox-input"
              type="text"
              placeholder="Try quoting Uniswap v4, checking ENS, or settling x402..."
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              disabled={busy}
            />
            <button className="primary-pill-btn" type="submit" disabled={busy || !promptInput.trim()}>
              {busy ? 'Running...' : 'Run task'}
            </button>
          </form>

          {onNavigate && (
            <div className="section-deep-row">
              <button
                type="button"
                className="ghost-link"
                onClick={() => onNavigate('/workspace?view=channels&channel=ch_uniswap_v4')}
              >
                Open in #uniswap-v4 ↗
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
