import { useEffect, useRef, useState } from 'react';
import { clamp, cubicOut, lerp, prefersReducedMotion } from '../lib/ergoMotion';
import type { TelemetryDial } from '../types';

interface Props {
  telemetry: TelemetryDial;
  inView?: boolean;
}

const TONES = ['var(--ergo-accent)', 'var(--mint)', 'var(--text)'];
const TICKS_PER_CLUSTER = 18;
const RAY_R_MIN = 69;
const RAY_R_MAX = 98;

export function ErgoTelemetryDial({ telemetry, inView = true }: Props) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const categories = telemetry.categories;
  const outerArcRef = useRef<SVGCircleElement>(null);
  const innerArcRef = useRef<SVGCircleElement>(null);
  const centerNumRef = useRef<HTMLElement>(null);
  const rayRefs = useRef<(SVGLineElement | null)[]>([]);
  const prevDisplayedNumRef = useRef(telemetry.totalRuns);

  const progressFraction = Math.min(1, telemetry.totalRuns / Math.max(1, telemetry.goalRuns));
  const verifiedFraction = clamp(telemetry.verifiedSharePct / 100, 0, 1);
  const selectedCategory = selectedIdx !== null ? categories[selectedIdx] ?? null : null;
  const targetNum = selectedCategory ? selectedCategory.current : telemetry.totalRuns;
  const targetGoal = selectedCategory ? selectedCategory.goal : telemetry.goalRuns;

  useEffect(() => {
    const outerArc = outerArcRef.current;
    const innerArc = innerArcRef.current;
    const centerNumEl = centerNumRef.current;

    const applyFrame = (p: number, startCount: number, endCount: number) => {
      const elapsedMs = p * 680;
      if (outerArc) {
        const ringP = cubicOut((elapsedMs - 30) / 520);
        outerArc.setAttribute('stroke-dasharray', `${(progressFraction * ringP).toFixed(3)} 1`);
      }
      if (innerArc) {
        const innerP = cubicOut((elapsedMs - 90) / 480);
        innerArc.setAttribute('stroke-dasharray', `${(verifiedFraction * innerP).toFixed(3)} 1`);
      }

      categories.forEach((_, idx) => {
        for (let tickIdx = 0; tickIdx < TICKS_PER_CLUSTER; tickIdx++) {
          const line = rayRefs.current[idx * TICKS_PER_CLUSTER + tickIdx];
          if (!line) continue;
          const delay = idx * 65 + tickIdx * 10;
          const rayP = cubicOut((elapsedMs - delay) / 360);
          const angle = ((idx * 120 + 8 + tickIdx * (104 / (TICKS_PER_CLUSTER - 1)) - 90) * Math.PI) / 180;
          const outerRadius = lerp(RAY_R_MIN + 2, RAY_R_MAX, rayP);
          line.setAttribute('x2', (120 + Math.cos(angle) * outerRadius).toFixed(2));
          line.setAttribute('y2', (120 + Math.sin(angle) * outerRadius).toFixed(2));
        }
      });

      if (centerNumEl) {
        const numP = cubicOut(p);
        const val = Math.round(lerp(startCount, endCount, numP));
        centerNumEl.textContent = String(val);
      }
    };

    if (!inView) {
      if (centerNumEl) centerNumEl.textContent = String(targetNum);
      return;
    }

    if (prefersReducedMotion()) {
      applyFrame(1, targetNum, targetNum);
      prevDisplayedNumRef.current = targetNum;
      return;
    }

    const startCount = selectedIdx === null && prevDisplayedNumRef.current === targetNum ? 0 : prevDisplayedNumRef.current;
    const duration = selectedIdx === null ? 620 : 420;
    const startMs = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const t = clamp((now - startMs) / duration, 0, 1);
      applyFrame(t, startCount, targetNum);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevDisplayedNumRef.current = targetNum;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [inView, selectedIdx, progressFraction, verifiedFraction, targetNum, categories]);

  return (
    <div>
      <div className="telemetry-sun-wrap">
        <svg className="telemetry-sun-svg" viewBox="0 0 240 240" aria-hidden="true">
          <circle cx="120" cy="120" r="114" fill="none" stroke="var(--line-strong)" strokeWidth="3" />
          <circle
            ref={outerArcRef}
            cx="120"
            cy="120"
            r="114"
            fill="none"
            stroke="var(--text)"
            strokeWidth="3"
            strokeLinecap="round"
            pathLength="1"
            strokeDasharray={`${progressFraction.toFixed(3)} 1`}
            transform="rotate(-90 120 120)"
          />

          <circle cx="120" cy="120" r="56" fill="none" stroke="var(--line-strong)" strokeWidth="3" />
          <circle
            ref={innerArcRef}
            cx="120"
            cy="120"
            r="56"
            fill="none"
            stroke="var(--ergo-accent)"
            strokeWidth="3"
            strokeLinecap="round"
            pathLength="1"
            strokeDasharray={`${verifiedFraction.toFixed(2)} 1`}
            transform="rotate(-90 120 120)"
          />

          {categories.map((cat, idx) => {
            const ratio = Math.min(1, cat.current / Math.max(1, cat.goal));
            const dimmed = selectedIdx !== null && selectedIdx !== idx;
            return (
              <g
                key={cat.id}
                style={{
                  opacity: dimmed ? 0.2 : 1,
                  transition: 'opacity 0.2s var(--ease-out)',
                }}
              >
                {Array.from({ length: TICKS_PER_CLUSTER }).map((_, tickIdx) => {
                  const angle = ((idx * 120 + 8 + tickIdx * (104 / (TICKS_PER_CLUSTER - 1)) - 90) * Math.PI) / 180;
                  const x1 = 120 + Math.cos(angle) * RAY_R_MIN;
                  const y1 = 120 + Math.sin(angle) * RAY_R_MIN;
                  const x2 = 120 + Math.cos(angle) * RAY_R_MAX;
                  const y2 = 120 + Math.sin(angle) * RAY_R_MAX;
                  const filled = tickIdx / TICKS_PER_CLUSTER <= ratio;
                  return (
                    <line
                      key={tickIdx}
                      ref={(el) => {
                        rayRefs.current[idx * TICKS_PER_CLUSTER + tickIdx] = el;
                      }}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={filled ? TONES[idx % TONES.length] : 'var(--line-strong)'}
                      strokeWidth="2.4"
                      strokeLinecap="round"
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>

        <div className="sun-center">
          <strong ref={centerNumRef} className="dial-big-num">
            {targetNum}
          </strong>
          <span>
            of {targetGoal} {selectedCategory ? selectedCategory.shortLabel : 'signed'}
          </span>
        </div>
      </div>

      <div className="sun-metrics-row">
        {categories.map((cat, idx) => {
          const pressed = selectedIdx === idx;
          return (
            <button
              key={cat.id}
              type="button"
              className="sun-metric-btn"
              aria-pressed={pressed}
              onClick={() => setSelectedIdx(pressed ? null : idx)}
              style={{
                opacity: selectedIdx !== null && !pressed ? 0.45 : 1,
              }}
            >
              <span className="sun-metric-label">
                <span className="sun-dot" style={{ background: TONES[idx % TONES.length] }} />
                {cat.shortLabel}
              </span>
              <span className="sun-metric-val">
                {cat.current}/{cat.goal}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
