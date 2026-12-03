import { useEffect, useRef } from 'react';
import {
  clamp,
  cubicBezierPoint,
  easeInOutCubic,
  ergoScroll,
  invLerp,
  lerp,
  prefersReducedMotion,
  withScrollMomentum,
} from '../lib/ergoMotion';
import { ErgoMascot } from './ErgoMascot';

const BASE_TRAVELER_SIZE = 84;

export function ErgoScrollTraveler() {
  const travelerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const traveler = travelerRef.current;
    if (!traveler) return;

    const resetFlight = () => {
      traveler.style.opacity = '0';
      traveler.setAttribute('data-active', 'false');
      const heroSlot = document.querySelector<HTMLElement>('[data-hero-mascot-slot]');
      const dockSlot = document.querySelector<HTMLElement>('[data-story-mascot-dock]');
      if (heroSlot) heroSlot.style.opacity = '1';
      if (dockSlot) dockSlot.style.opacity = '1';
    };

    if (prefersReducedMotion()) {
      resetFlight();
      return;
    }

    let wasDocked = false;

    const unsubscribe = ergoScroll.subscribe((scroll) => {
      const heroSlot = document.querySelector<HTMLElement>('[data-hero-mascot-slot]');
      const dockSlot = document.querySelector<HTMLElement>('[data-story-mascot-dock]');
      if (!heroSlot || !dockSlot || prefersReducedMotion()) {
        resetFlight();
        return;
      }

      const heroRect = heroSlot.getBoundingClientRect();
      const dockRect = dockSlot.getBoundingClientRect();
      if (heroRect.width === 0 || dockRect.width === 0) {
        resetFlight();
        return;
      }

      const vh = Math.max(1, window.innerHeight);
      const vw = Math.max(1, window.innerWidth);

      const dockCenterDocY = dockRect.top + dockRect.height / 2 + window.scrollY;
      const startScrollY = 10;
      const endScrollY = Math.max(startScrollY + 220, dockCenterDocY - vh * 0.68);
      const rawT = invLerp(startScrollY, endScrollY, scroll.y);
      const t = clamp(rawT, 0, 1);

      if (scroll.y <= startScrollY || t <= 0.004) {
        wasDocked = false;
        traveler.style.opacity = '0';
        traveler.setAttribute('data-active', 'false');
        heroSlot.style.opacity = '1';
        dockSlot.style.opacity = '1';
        dockSlot.classList.remove('is-docked-pop');
        return;
      }

      if (t >= 0.996) {
        traveler.style.opacity = '0';
        traveler.setAttribute('data-active', 'false');
        heroSlot.style.opacity = '1';
        dockSlot.style.opacity = '1';
        if (!wasDocked) {
          wasDocked = true;
          dockSlot.classList.remove('is-docked-pop');
          void dockSlot.offsetWidth;
          dockSlot.classList.add('is-docked-pop');
        }
        return;
      }

      wasDocked = false;
      const easedT = easeInOutCubic(t);

      const p0 = {
        x: clamp(heroRect.left + heroRect.width / 2, 36, vw - 36),
        y: clamp(heroRect.top + heroRect.height / 2, 92, vh - 80),
      };
      const p3 = {
        x: clamp(dockRect.left + dockRect.width / 2, 28, vw - 28),
        y: clamp(dockRect.top + dockRect.height / 2, 96, vh - 48),
      };
      const arcOffsetX = Math.min(54, vw * 0.08);
      const p1 = {
        x: clamp(lerp(p0.x, p3.x, 0.24) - arcOffsetX, 42, vw - 42),
        y: clamp(lerp(p0.y, p3.y, 0.34), 92, vh - 60),
      };
      const p2 = {
        x: clamp(lerp(p0.x, p3.x, 0.78) + arcOffsetX * 0.6, 42, vw - 42),
        y: clamp(lerp(p0.y, p3.y, 0.72), 96, vh - 48),
      };

      const point = cubicBezierPoint(p0, p1, p2, p3, easedT);
      const currentSize = lerp(heroRect.width, dockRect.width, easedT);
      const scale = currentSize / BASE_TRAVELER_SIZE;
      const momentum = withScrollMomentum(scroll.velocity);
      const finalScaleX = scale * momentum.scaleX;
      const finalScaleY = scale * momentum.scaleY;
      const glideTilt = Math.sin(easedT * Math.PI) * -6 + momentum.rotateDeg;

      const tx = clamp(point.x - BASE_TRAVELER_SIZE / 2, -20, vw - BASE_TRAVELER_SIZE + 20);
      const ty = clamp(point.y - BASE_TRAVELER_SIZE / 2, 64, vh - 24);

      traveler.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${finalScaleX.toFixed(3)}, ${finalScaleY.toFixed(3)}) rotate(${glideTilt.toFixed(2)}deg)`;
      traveler.style.opacity = '1';
      traveler.setAttribute('data-active', 'true');
      heroSlot.style.opacity = '0';
      dockSlot.style.opacity = '0';
    });

    return () => {
      unsubscribe();
      resetFlight();
    };
  }, []);

  return (
    <div
      ref={travelerRef}
      className="ergo-scroll-traveler"
      data-ergo-traveler
      data-active="false"
      aria-hidden="true"
    >
      <ErgoMascot
        size={BASE_TRAVELER_SIZE}
        interactive={false}
        gazeOffset={{ x: 1.6, y: 2.1 }}
      />
    </div>
  );
}
