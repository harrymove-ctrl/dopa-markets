import { useEffect, useRef } from "react";
import { horizonCrest, horizonTones } from "../../lib/agentes/horizon";
import { bayerAt } from "../../lib/agentes/skyMath";

export function SidebarHorizon({
  working = 0,
  total = 4,
  theme = "light",
}: {
  working?: number;
  total?: number;
  theme?: "light" | "dark";
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const draw = () => {
      const box = canvas.getBoundingClientRect();
      const widthPx = Math.max(160, Math.round(box.width || 228));
      const heightPx = 38;
      const cell = 3;
      const w = Math.ceil(widthPx / cell);
      const h = Math.ceil(heightPx / cell);
      canvas.width = w;
      canvas.height = h;
      const isDark = theme === "dark";
      const surface = isDark ? "#111213" : "#eeefec";
      const tones = horizonTones("#4e6b55", surface, isDark);
      const last = tones.length - 1;
      const activityLift = total > 0 ? Math.min(0.24, (working / total) * 0.24) : 0;

      ctx.clearRect(0, 0, w, h);
      for (let x = 0; x < w; x++) {
        const crest = Math.max(0.14, horizonCrest(x / 88) - activityLift);
        for (let y = Math.floor(crest * h); y < h; y++) {
          const f = Math.min(1, 0.2 + ((y / h - crest) / Math.max(0.1, 1 - crest)) * 0.86);
          const k = f * last;
          const lo = Math.floor(k);
          const idx = Math.min(last, lo + (k - lo > bayerAt(x, y) ? 1 : 0));
          if (idx <= 0) continue;
          ctx.fillStyle = tones[idx] ?? surface;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    };

    draw();
    if (typeof ResizeObserver === "undefined" || !canvas.parentElement) return;
    const ro = new ResizeObserver(draw);
    ro.observe(canvas.parentElement);
    return () => ro.disconnect();
  }, [working, total, theme]);

  return <canvas ref={ref} className="ws-sidebar-horizon" aria-hidden="true" />;
}
