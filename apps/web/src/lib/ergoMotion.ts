export interface Point2D {
  x: number;
  y: number;
}

export interface ScrollState {
  y: number;
  rawY: number;
  velocity: number;
  direction: -1 | 0 | 1;
}

export interface MomentumPose {
  scaleX: number;
  scaleY: number;
  rotateDeg: number;
}

type ScrollListener = (state: ScrollState) => void;
type InputKind = 'stepped' | 'fine' | 'touch' | 'programmatic';

const STEPPED_RESPONSE_MS = 120;
const FINE_RESPONSE_MS = 60;
const TOUCH_RESPONSE_MS = 70;
const PROGRAMMATIC_RESPONSE_MS = 68;
const SPEED_RESPONSE_MS = 170;
const CELEBRATE_EVENT = 'ergo:celebrate';

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(start: number, end: number, t: number): number {
  return start + (end - start) * t;
}

export function invLerp(start: number, end: number, value: number): number {
  if (Math.abs(end - start) < 1e-6) return value >= end ? 1 : 0;
  return (value - start) / (end - start);
}

export function cubicOut(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

export function easeInOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function cubicBezierPoint(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  t: number,
): Point2D {
  const u = 1 - clamp(t, 0, 1);
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

export function withScrollMomentum(velocityPxPerSec: number): MomentumPose {
  const amount = clamp(Math.abs(velocityPxPerSec) / 2200, 0, 1);
  const dir = velocityPxPerSec === 0 ? 0 : velocityPxPerSec > 0 ? 1 : -1;
  return {
    scaleX: 1 - 0.085 * amount,
    scaleY: 1 + 0.12 * amount,
    rotateDeg: dir * 4.2 * amount,
  };
}

export function emitErgoCelebration(source = 'action'): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(CELEBRATE_EVENT, { detail: { source } }));
}

export function onErgoCelebration(handler: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const wrapped = () => handler();
  window.addEventListener(CELEBRATE_EVENT, wrapped);
  return () => window.removeEventListener(CELEBRATE_EVENT, wrapped);
}

class ErgoScrollClock {
  private listeners = new Set<ScrollListener>();
  private started = false;
  private rafId: number | null = null;
  private lastTickMs = 0;
  private lastInputMs = 0;
  private inputKind: InputKind = 'programmatic';
  private targetY = 0;
  private visualY = 0;
  private velocity = 0;
  private direction: -1 | 0 | 1 = 0;

  private ensureListeners() {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;
    this.targetY = window.scrollY;
    this.visualY = window.scrollY;
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('touchmove', this.onTouch, { passive: true });
    window.addEventListener('scroll', this.onScroll, { passive: true });
    window.addEventListener('resize', this.onResize, { passive: true });
  }

  private teardownListeners() {
    if (!this.started || typeof window === 'undefined') return;
    this.started = false;
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('touchmove', this.onTouch);
    window.removeEventListener('scroll', this.onScroll);
    window.removeEventListener('resize', this.onResize);
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private onWheel = (event: WheelEvent) => {
    this.lastInputMs = performance.now();
    const isStepped = event.deltaMode !== 0 || Math.abs(event.deltaY) >= 36;
    this.inputKind = isStepped ? 'stepped' : 'fine';
  };

  private onTouch = () => {
    this.lastInputMs = performance.now();
    this.inputKind = 'touch';
  };

  private onResize = () => {
    if (typeof window === 'undefined') return;
    this.targetY = window.scrollY;
    this.notify();
    this.schedule();
  };

  private onScroll = () => {
    if (typeof window === 'undefined') return;
    const nextY = window.scrollY;
    const now = performance.now();
    if (now - this.lastInputMs > 180) {
      this.inputKind = 'programmatic';
    }
    this.targetY = nextY;

    if (prefersReducedMotion()) {
      this.visualY = nextY;
      this.velocity = 0;
      this.direction = 0;
      this.notify();
      return;
    }

    this.schedule();
  };

  private getResponseMs(): number {
    switch (this.inputKind) {
      case 'stepped':
        return STEPPED_RESPONSE_MS;
      case 'fine':
        return FINE_RESPONSE_MS;
      case 'touch':
        return TOUCH_RESPONSE_MS;
      default:
        return PROGRAMMATIC_RESPONSE_MS;
    }
  }

  private schedule() {
    if (this.rafId !== null || typeof window === 'undefined') return;
    this.lastTickMs = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.rafId = null;
    const dt = clamp(now - this.lastTickMs, 4, 48);
    this.lastTickMs = now;

    if (prefersReducedMotion()) {
      this.visualY = this.targetY;
      this.velocity = 0;
      this.direction = 0;
      this.notify();
      return;
    }

    const prevVisual = this.visualY;
    const alpha = 1 - Math.exp(-dt / this.getResponseMs());
    this.visualY = prevVisual + (this.targetY - prevVisual) * alpha;

    const instantVel = ((this.visualY - prevVisual) / dt) * 1000;
    const speedAlpha = 1 - Math.exp(-dt / SPEED_RESPONSE_MS);
    this.velocity = this.velocity + (instantVel - this.velocity) * speedAlpha;

    if (Math.abs(this.targetY - this.visualY) < 0.28) {
      this.visualY = this.targetY;
    }
    if (Math.abs(this.velocity) < 1.5 && this.visualY === this.targetY) {
      this.velocity = 0;
    }

    if (Math.abs(this.velocity) > 6) {
      this.direction = this.velocity > 0 ? 1 : -1;
    } else if (this.visualY === this.targetY) {
      this.direction = 0;
    }

    this.notify();

    if (this.listeners.size > 0 && (Math.abs(this.targetY - this.visualY) > 0.25 || Math.abs(this.velocity) > 1.5)) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };

  private notify() {
    const snapshot = this.getState();
    for (const cb of this.listeners) {
      cb(snapshot);
    }
  }

  getState(): ScrollState {
    return {
      y: this.visualY,
      rawY: this.targetY,
      velocity: this.velocity,
      direction: this.direction,
    };
  }

  syncNow(): void {
    if (typeof window === 'undefined') return;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.targetY = window.scrollY;
    this.visualY = window.scrollY;
    this.velocity = 0;
    this.direction = 0;
    this.notify();
  }

  subscribe(listener: ScrollListener): () => void {
    this.ensureListeners();
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.teardownListeners();
      }
    };
  }
}

export const ergoScroll = new ErgoScrollClock();
