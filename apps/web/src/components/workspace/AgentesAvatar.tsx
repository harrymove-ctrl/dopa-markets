import { useLayoutEffect, useMemo, useRef } from "react";
import type { Expression } from "../../lib/agentes/agentEngine.js";
import { cx } from "../../lib/agentes/cx";
import type { AgentAppearance } from "../../lib/agentes/look";
import { initialsOf } from "../../lib/agentes/names";
import {
  cropFor,
  type PersonRecipe,
  recipeOfUrl,
  renderPerson,
} from "../../lib/agentes/personEngine.js";
import type { BadgePresence } from "../../lib/agentes/presenceBadge";
import { agentMetaOf, MEMBER_META, memberMetaOf } from "../../lib/agentes/roster";

export type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

const NAME_TO_MEMBER_ID: Record<string, string> = {
  "daniel lam": "usr_daniel",
  tyr: "usr_tyr",
  "harry phan": "usr_harry",
  "nikola le": "usr_nikola",
  "uy le": "usr_uy",
  "ben ha": "usr_ben",
  "hulk nguyen": "usr_hulk",
  "rowan nguyen": "usr_rowan",
  "ikaris dinh": "usr_ikaris",
  "toan nguyen": "usr_toan",
  "henry nguyen": "usr_henry",
  "external client": "usr_guest",
};

export function PresenceDot({
  presence,
  size = "sm",
  ring = true,
  className,
}: {
  presence: BadgePresence;
  size?: "sm" | "lg";
  ring?: boolean;
  className?: string;
}) {
  const px = size === "lg" ? 11 : 8;
  return (
    <span
      className={cx("ac-presence-dot", ring && "has-ring", className)}
      data-presence={presence}
      style={{ width: px, height: px }}
      aria-hidden="true"
    />
  );
}

export function PersonPortraitCanvas({
  recipe,
  crop,
  className,
}: {
  recipe: Partial<PersonRecipe>;
  crop?: "face" | "full";
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const code = JSON.stringify(recipe);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const parentWidth = el.parentElement?.getBoundingClientRect().width || el.parentElement?.clientWidth || 0;
    const selfWidth = el.getBoundingClientRect().width || el.clientWidth || 0;
    const side = Math.max(18, Math.round(parentWidth || selfWidth || 34));
    const ratio = typeof devicePixelRatio === "number" ? Math.max(1, devicePixelRatio) : 1;
    renderPerson(el, recipe, { crop: crop ?? cropFor(side), px: side * ratio });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, crop]);

  return (
    <span className="ac-portrait-frame" aria-hidden="true">
      <canvas ref={ref} className={cx("ac-portrait", className)} aria-hidden="true" />
    </span>
  );
}

export function AgentesPersonAvatar({
  memberId,
  name,
  src,
  size = "md",
  presence,
  ring = true,
  className,
}: {
  memberId?: string;
  name: string;
  src?: string;
  size?: AvatarSize;
  presence?: BadgePresence;
  ring?: boolean;
  className?: string;
}) {
  const resolvedId = memberId ?? NAME_TO_MEMBER_ID[name.trim().toLowerCase()];
  const meta = resolvedId ? memberMetaOf(resolvedId, name) : null;
  const calmRecipe = useMemo(() => {
    if (src) {
      const parsed = recipeOfUrl(src);
      if (parsed) return { ...parsed, bg: "graphite" } as Partial<PersonRecipe>;
    }
    if (resolvedId && resolvedId in MEMBER_META && meta?.recipe) {
      return { ...meta.recipe, bg: "graphite" } as Partial<PersonRecipe>;
    }
    return null;
  }, [src, resolvedId, meta]);

  return (
    <span
      className={cx("ac-avatar ac-avatar--person", size !== "md" && `ac-avatar--${size}`, className)}
      data-kind="person"
      title={meta ? `${name} · ${meta.department}` : name}
    >
      {calmRecipe ? (
        <PersonPortraitCanvas recipe={calmRecipe} crop="face" />
      ) : (
        <span className="ac-avatar__initials">{initialsOf(name)}</span>
      )}
      {presence ? (
        <span className="ac-avatar__badge">
          <PresenceDot
            presence={presence}
            size={size === "lg" || size === "xl" ? "lg" : "sm"}
            ring={ring}
          />
        </span>
      ) : null}
    </span>
  );
}

function ErgoCompanionFace({
  handle,
  size,
  state,
}: {
  handle: string;
  size: AvatarSize;
  state: "idle" | "thinking" | "waiting" | "sleeping";
}) {
  const px = size === "xs" ? 13 : size === "sm" ? 16 : size === "lg" ? 34 : size === "xl" ? 40 : 21;
  const key = handle.toLowerCase();
  const isThinking = state === "thinking";
  const isWaiting = state === "waiting";
  const showDetailCue = size === "md" || size === "lg" || size === "xl";

  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 24 24"
      fill="none"
      className="ac-companion-svg"
      aria-hidden="true"
    >
      {/* Signature Ergo briefcase handle arch */}
      <path
        d="M8.7 4.6c0-1.15.85-1.95 1.95-1.95h2.7c1.1 0 1.95.8 1.95 1.95"
        stroke="currentColor"
        strokeOpacity="0.54"
        strokeWidth="1.65"
        strokeLinecap="round"
      />

      {/* Expressive companion pill eyes */}
      {isThinking ? (
        <>
          <rect x="6.3" y="10.8" width="4" height="2.2" rx="1.1" fill="currentColor" />
          <rect x="13.7" y="9.8" width="4" height="2.2" rx="1.1" fill="currentColor" />
        </>
      ) : isWaiting ? (
        <>
          <rect x="7" y="9.1" width="2.6" height="5" rx="1.3" fill="currentColor" />
          <path
            d="M13.8 11.7c.65-.95 2-.95 2.65 0"
            stroke="currentColor"
            strokeWidth="2.05"
            strokeLinecap="round"
          />
        </>
      ) : key === "@theo" ? (
        <>
          <rect x="6.7" y="8.8" width="2.9" height="5.5" rx="1.45" fill="currentColor" />
          <rect x="14.4" y="8.8" width="2.9" height="5.5" rx="1.45" fill="currentColor" />
        </>
      ) : key === "@lia" ? (
        <>
          <rect x="7" y="9.1" width="2.55" height="5" rx="1.27" fill="currentColor" />
          <path
            d="M13.8 11.7c.7-1.1 2.05-1.1 2.75 0"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </>
      ) : key === "@astra" ? (
        <>
          <circle cx="8.3" cy="11.5" r="1.75" fill="currentColor" />
          <circle cx="15.7" cy="11.5" r="1.75" fill="currentColor" />
        </>
      ) : (
        <>
          <rect x="7" y="8.9" width="2.55" height="5.4" rx="1.27" fill="currentColor" />
          <rect x="14.45" y="8.9" width="2.55" height="5.4" rx="1.27" fill="currentColor" />
        </>
      )}

      {/* Specialist micro-cue on md+ sizes so xs/sm pills stay ultra-clean */}
      {showDetailCue && key === "@ada" && (
        <path
          d="M9.3 17.3 7.9 18.6l1.4 1.3M14.7 17.3l1.4 1.3-1.4 1.3"
          stroke="currentColor"
          strokeOpacity="0.65"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {showDetailCue && key === "@theo" && (
        <path
          d="m9.7 18.5 1.45 1.45 3.15-3"
          stroke="currentColor"
          strokeOpacity="0.72"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {showDetailCue && key === "@lia" && (
        <path
          d="m12 16.5.75 1.6 1.6.75-1.6.75-.75 1.6-.75-1.6-1.6-.75 1.6-.75z"
          fill="currentColor"
          fillOpacity="0.7"
        />
      )}
      {showDetailCue && key === "@astra" && (
        <path
          d="M9 18.3h6M9 20.1h3.8"
          stroke="currentColor"
          strokeOpacity="0.62"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      )}
      {showDetailCue && key === "@lodi" && (
        <path
          d="M9.6 18.2c1.4.95 3.4.95 4.8 0"
          stroke="currentColor"
          strokeOpacity="0.72"
          strokeWidth="1.55"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function AgentesAgentAvatar({
  agentHandle,
  name,
  size = "md",
  appearance,
  busy = false,
  waiting = false,
  sleeping = false,
  presence,
  framed,
  ring = true,
  className,
}: {
  agentHandle: string;
  name?: string;
  size?: AvatarSize;
  appearance?: AgentAppearance;
  busy?: boolean;
  waiting?: boolean;
  sleeping?: boolean;
  presence?: BadgePresence;
  expression?: Expression;
  framed?: boolean;
  ring?: boolean;
  className?: string;
}) {
  const meta = agentMetaOf(agentHandle);
  const lookSpec = appearance ?? meta.appearance;
  const displayName = name ?? meta.name;
  const isFramed = framed ?? (size !== "xs" && size !== "xl");
  const state = sleeping ? "sleeping" : busy ? "thinking" : waiting ? "waiting" : "idle";

  const effectivePresence: BadgePresence | undefined =
    presence ?? (busy ? "online" : waiting ? "away" : undefined);

  return (
    <span
      className={cx(
        "ac-avatar",
        "ac-avatar--agent",
        size !== "md" && `ac-avatar--${size}`,
        isFramed && "ac-avatar--framed",
        busy && "ac-avatar--running",
        waiting && "ac-avatar--waiting",
        className,
      )}
      data-kind="agent"
      data-agent={agentHandle.toLowerCase()}
      data-state={state}
      data-accessory={
        lookSpec.accessory && lookSpec.accessory !== "none" ? lookSpec.accessory : undefined
      }
      title={`${displayName} (${agentHandle})`}
    >
      <ErgoCompanionFace handle={agentHandle} size={size} state={state} />
      {effectivePresence ? (
        <span className="ac-avatar__badge">
          <PresenceDot
            presence={effectivePresence}
            size={size === "lg" || size === "xl" ? "lg" : "sm"}
            ring={ring}
          />
        </span>
      ) : null}
    </span>
  );
}
