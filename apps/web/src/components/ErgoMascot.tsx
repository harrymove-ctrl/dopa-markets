import { useEffect, useRef, useState } from 'react';
import { clamp, onErgoCelebration, prefersReducedMotion } from '../lib/ergoMotion';

export type MascotPose = 'idle' | 'wink' | 'hop' | 'spark' | 'spin' | 'celebrate';

const GESTURE_CYCLE: Exclude<MascotPose, 'idle' | 'celebrate'>[] = [
  'wink',
  'hop',
  'spark',
  'spin',
];

const POSE_DURATION_MS: Record<Exclude<MascotPose, 'idle'>, number> = {
  wink: 720,
  hop: 780,
  spark: 820,
  spin: 760,
  celebrate: 920,
};

interface ErgoMascotProps {
  size?: number | string;
  interactive?: boolean;
  thinking?: boolean;
  label?: string;
  reactionSignal?: number;
  gazeOffset?: { x: number; y: number } | null;
  celebrateOnEvent?: boolean;
  className?: string;
}

export function ErgoMascot({
  size = '1em',
  interactive = true,
  thinking = false,
  label = 'Ergo companion',
  reactionSignal = 0,
  gazeOffset = null,
  celebrateOnEvent = false,
  className = '',
}: ErgoMascotProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const bodyRef = useRef<SVGGElement>(null);
  const pupilsRef = useRef<SVGGElement>(null);
  const gestureIndexRef = useRef(0);
  const prevSignalRef = useRef(reactionSignal);
  const poseTimerRef = useRef<number | null>(null);
  const [pose, setPose] = useState<MascotPose>('idle');

  const triggerPose = (nextPose: Exclude<MascotPose, 'idle'>) => {
    if (poseTimerRef.current !== null) {
      window.clearTimeout(poseTimerRef.current);
      poseTimerRef.current = null;
    }
    setPose(nextPose);
    poseTimerRef.current = window.setTimeout(() => {
      poseTimerRef.current = null;
      setPose('idle');
    }, POSE_DURATION_MS[nextPose]);
  };

  useEffect(() => {
    return () => {
      if (poseTimerRef.current !== null) {
        window.clearTimeout(poseTimerRef.current);
      }
    };
  }, []);

  // Zero-setState pointer tracking writing gaze directly to SVG groups via rAF
  useEffect(() => {
    const svg = svgRef.current;
    const pupils = pupilsRef.current;
    const body = bodyRef.current;
    if (!svg || !pupils) return;

    if (gazeOffset) {
      const gx = clamp(gazeOffset.x, -4.5, 4.5);
      const gy = clamp(gazeOffset.y, -3.5, 3.5);
      pupils.style.transform = `translate3d(${gx.toFixed(2)}px, ${gy.toFixed(2)}px, 0)`;
      if (body) {
        body.style.transform = `rotate(${(gx * 0.9).toFixed(2)}deg)`;
      }
      return;
    }

    if (thinking) {
      pupils.style.transform = 'translate3d(2.2px, -1.6px, 0)';
      if (body) {
        body.style.transform = 'rotate(4deg) translate3d(0, -1.5px, 0)';
      }
      return;
    }

    if (!interactive || prefersReducedMotion()) {
      pupils.style.transform = 'translate3d(0px, 0px, 0)';
      if (body) {
        body.style.transform = '';
      }
      return;
    }

    let rafId: number | null = null;
    let targetX = 0;
    let targetY = 0;

    const flush = () => {
      rafId = null;
      pupils.style.transform = `translate3d(${targetX.toFixed(2)}px, ${targetY.toFixed(2)}px, 0)`;
      if (body) {
        body.style.transform = `rotate(${(targetX * 0.95).toFixed(2)}deg)`;
      }
    };

    const handleMove = (event: PointerEvent) => {
      targetX = clamp((event.clientX / Math.max(1, window.innerWidth) - 0.5) * 5.2, -3.6, 3.6);
      targetY = clamp((event.clientY / Math.max(1, window.innerHeight) - 0.5) * 4.0, -2.8, 2.8);
      if (rafId === null) {
        rafId = requestAnimationFrame(flush);
      }
    };

    window.addEventListener('pointermove', handleMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handleMove);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [interactive, thinking, gazeOffset]);

  // DOM-attribute periodic blink (zero React re-renders)
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || prefersReducedMotion()) return;

    let innerTimer: number | null = null;
    const interval = window.setInterval(() => {
      svg.setAttribute('data-blink', 'true');
      innerTimer = window.setTimeout(() => {
        svg.removeAttribute('data-blink');
      }, 145);
    }, 3600);

    return () => {
      window.clearInterval(interval);
      if (innerTimer !== null) window.clearTimeout(innerTimer);
      svg.removeAttribute('data-blink');
    };
  }, []);

  // Deterministic 4-pose gesture cycle when reactionSignal increments
  useEffect(() => {
    if (reactionSignal === prevSignalRef.current) return;
    prevSignalRef.current = reactionSignal;
    if (reactionSignal === 0) return;

    const nextGesture = GESTURE_CYCLE[gestureIndexRef.current % GESTURE_CYCLE.length];
    gestureIndexRef.current += 1;
    triggerPose(nextGesture);
  }, [reactionSignal]);

  // Global joyful celebration hook (waitlist submit / hold-to-approve)
  useEffect(() => {
    if (!celebrateOnEvent) return;
    return onErgoCelebration(() => {
      triggerPose('celebrate');
    });
  }, [celebrateOnEvent]);

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 120 120"
      width={size}
      height={size}
      role="img"
      aria-label={label}
      className={`ergo-mascot ${interactive ? 'is-interactive' : ''} ${thinking ? 'is-thinking' : ''} ${className}`.trim()}
      data-pose={pose}
    >
      <g className="ergo-mascot-stage">
        <g ref={bodyRef} className="ergo-mascot-lean">
          <g className="ergo-mascot-breathe">
            {/* Top chrome antenna loop echoing Ergo droplet */}
            <path
              className="ergo-mascot-antenna"
              d="M42 28 C42 13, 78 13, 78 28"
              fill="none"
              stroke="currentColor"
              strokeWidth="9"
              strokeLinecap="round"
            />
            {/* Signature Ergo agent speech-squircle silhouette */}
            <path
              className="ergo-mascot-shell"
              d="M32 25 H88 C101 25, 108 32, 108 46 V82 C108 97, 99 106, 84 106 H24 C17 106, 13 102, 13 94 V46 C13 32, 20 25, 32 25 Z"
              fill="currentColor"
            />

            {/* Expressive pill eyes & acting overlays */}
            <g ref={pupilsRef} className="ergo-mascot-pupils">
              <rect
                className="ergo-eye ergo-eye-left"
                x="39"
                y="53"
                width="11"
                height="24"
                rx="5.5"
                fill="var(--bg)"
              />
              <rect
                className="ergo-eye ergo-eye-right"
                x="67"
                y="53"
                width="11"
                height="24"
                rx="5.5"
                fill="var(--bg)"
              />
              <path
                className="ergo-eye-wink-arc"
                d="M65 65 Q72.5 57 80 65"
                fill="none"
                stroke="var(--bg)"
                strokeWidth="4.6"
                strokeLinecap="round"
              />
              <path
                className="ergo-mascot-smile"
                d="M49 85 Q58.5 92 68 85"
                fill="none"
                stroke="var(--bg)"
                strokeWidth="4"
                strokeLinecap="round"
              />
            </g>
          </g>
        </g>

        {/* Floating verification spark star on spark & celebrate poses */}
        <g className="mascot-spark-badge" aria-hidden="true">
          <circle cx="101" cy="21" r="11" fill="var(--ergo-accent)" />
          <path
            d="M101 13.5 L102.9 19.1 L108.5 21 L102.9 22.9 L101 28.5 L99.1 22.9 L93.5 21 L99.1 19.1 Z"
            fill="var(--bg)"
          />
        </g>
      </g>
    </svg>
  );
}
