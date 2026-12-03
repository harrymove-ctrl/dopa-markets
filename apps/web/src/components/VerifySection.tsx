import { useEffect, useRef, useState } from 'react';
import { emitErgoCelebration, prefersReducedMotion } from '../lib/ergoMotion';
import type { ApprovalCheckpoint } from '../types';

interface Props {
  checkpoint: ApprovalCheckpoint | null;
  busy: boolean;
  onApprove: (checkpoint: ApprovalCheckpoint, decision: 'approved' | 'rejected') => Promise<void>;
  onOpenProof: () => void;
  onNavigate?: (url: string) => void;
}

export function VerifySection({ checkpoint, busy, onApprove, onOpenProof, onNavigate }: Props) {
  const sectionRef = useRef<HTMLElement>(null);
  const [inView, setInView] = useState(() => prefersReducedMotion());
  const [holdProgress, setHoldProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);
  const [justSettled, setJustSettled] = useState(false);
  const holdRafRef = useRef<number | null>(null);
  const holdingRef = useRef(false);
  const prevStatusRef = useRef<string | null>(checkpoint?.status ?? null);

  useEffect(() => {
    const nextStatus = checkpoint?.status ?? null;
    if (nextStatus !== 'pending') {
      holdingRef.current = false;
      setIsHolding(false);
      setHoldProgress(0);
    }
    if (prevStatusRef.current === 'pending' && nextStatus === 'approved') {
      setJustSettled(true);
      emitErgoCelebration('verify-approve');
      const timer = window.setTimeout(() => setJustSettled(false), 950);
      prevStatusRef.current = nextStatus;
      return () => window.clearTimeout(timer);
    }
    prevStatusRef.current = nextStatus;
  }, [checkpoint?.status]);

  useEffect(() => {
    return () => {
      holdingRef.current = false;
      if (holdRafRef.current !== null) {
        cancelAnimationFrame(holdRafRef.current);
        holdRafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || prefersReducedMotion()) {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        setInView(visible);
      },
      { threshold: 0.14 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [checkpoint?.id]);

  if (!checkpoint) return null;

  const isPending = checkpoint.status === 'pending';

  function startHold() {
    if (!isPending || busy || holdingRef.current) return;
    holdingRef.current = true;
    setIsHolding(true);
    const start = performance.now();
    const duration = 620;

    const step = (now: number) => {
      if (!holdingRef.current) return;
      const pct = Math.min(1, (now - start) / duration);
      setHoldProgress(pct);
      if (pct >= 1) {
        holdingRef.current = false;
        setIsHolding(false);
        setHoldProgress(1);
        if (checkpoint) {
          void onApprove(checkpoint, 'approved').finally(() => {
            setHoldProgress(0);
          });
        }
        return;
      }
      holdRafRef.current = requestAnimationFrame(step);
    };

    holdRafRef.current = requestAnimationFrame(step);
  }

  function cancelHold() {
    holdingRef.current = false;
    setIsHolding(false);
    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    if (!busy) setHoldProgress(0);
  }

  return (
    <section
      id="verify"
      ref={sectionRef}
      className="verify-story"
      data-inview={inView ? 'true' : 'false'}
      aria-labelledby="verify-heading"
    >
      <div className="verify-grid">
        <div className="verify-scan-frame">
          <div className="verify-scan-track" aria-hidden="true">
            <div className="verify-scan-beam" />
          </div>
          <div className="verify-card-head">
            <span className="card-kicker">{checkpoint.targetAccount}</span>
            <span
              className={`verify-pin ${isPending ? 'is-pending' : ''}`}
              style={{ color: isPending ? 'var(--warn)' : 'var(--mint)' }}
            >
              {isPending ? 'Waiting for review' : `${checkpoint.status} by ${checkpoint.reviewerName}`}
            </span>
          </div>

          <div className="verify-diff-box" aria-label="Pending change preview">
            {checkpoint.diffPreview.map((line, i) => (
              <span
                key={i}
                className={line.startsWith('-') ? 'diff-line-rem' : 'diff-line-add'}
                style={{ ['--diff-i' as string]: i }}
              >
                {line}
              </span>
            ))}
          </div>

          <div className="verify-pins">
            <span className="verify-pin">Tool: {checkpoint.toolName}</span>
            <span className="verify-pin">ENS + Hook Verified</span>
            <span className="verify-pin">Keys Stay Private</span>
          </div>

          <div className="hash-pill">
            Warrant SHA-256: {checkpoint.payloadSha256}
          </div>
        </div>

        <div>
          <div className="story-eyebrow">Human-signed warrant</div>
          <h2
            id="verify-heading"
            style={{
              margin: '10px 0 0',
              fontSize: 'clamp(28px, 3.6vw, 42px)',
              fontWeight: 300,
              letterSpacing: '-0.045em',
              lineHeight: 1.12,
            }}
          >
            {checkpoint.title}
          </h2>
          <p style={{ margin: '14px 0 0', color: 'var(--muted-strong)', fontSize: 16 }}>
            {checkpoint.summary} Hold the button to confirm you checked these exact changes before anything goes live.
          </p>

          <div className="hold-approve-wrap">
            <button
              type="button"
              className={`hold-btn ${isHolding ? 'is-holding' : ''} ${
                checkpoint.status === 'approved' ? 'is-approved' : ''
              } ${checkpoint.status === 'rejected' ? 'is-rejected' : ''} ${
                justSettled ? 'is-just-settled' : ''
              }`}
              disabled={!isPending || busy}
              aria-label={
                isPending
                  ? 'Hold to approve release. Press and hold pointer, Space, or Enter for 0.6 seconds.'
                  : `Signed (${checkpoint.status})`
              }
              onPointerDown={(e) => {
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                startHold();
              }}
              onPointerUp={cancelHold}
              onPointerLeave={cancelHold}
              onPointerCancel={cancelHold}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && isPending && !busy) {
                  e.preventDefault();
                  startHold();
                }
              }}
              onKeyUp={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  cancelHold();
                }
              }}
              onBlur={cancelHold}
            >
              <span
                className="hold-btn-fill"
                style={{ transform: `scaleX(${holdProgress})` }}
                aria-hidden="true"
              />
              <span className="hold-btn-label">
                {checkpoint.status === 'approved' && (
                  <svg
                    className={`hold-check-icon ${justSettled ? 'is-drawing' : ''}`}
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12.5 9.5 17 19 7.5" pathLength="1" />
                  </svg>
                )}
                <span>
                  {isPending
                    ? busy
                      ? 'Signing warrant...'
                      : 'Hold to approve swap'
                    : `Signed (${checkpoint.status})`}
                </span>
              </span>
            </button>

            {isPending && (
              <button
                type="button"
                className="secondary-btn"
                disabled={busy}
                onClick={() => void onApprove(checkpoint, 'rejected')}
              >
                Reject
              </button>
            )}

            <button type="button" className="ghost-link" onClick={onOpenProof}>
              Inspect signed ledger ↗
            </button>

            {onNavigate && (
              <button
                type="button"
                className="ghost-link"
                onClick={() => onNavigate('/workspace?view=approvals')}
              >
                Open Approvals Queue ↗
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
