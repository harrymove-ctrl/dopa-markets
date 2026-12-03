interface PixelAvatarProps {
  id: string;
  name: string;
  kind?: 'human' | 'agent' | 'guest';
  role?: string;
  size?: number;
  className?: string;
}

interface HumanSpriteSpec {
  skin: string;
  skinShade: string;
  hair: string;
  shirt: string;
  accent: string;
  hairStyle: 0 | 1 | 2 | 3 | 4;
  glasses: boolean;
  smile: boolean;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const PRESET_HUMANS: Record<string, Partial<HumanSpriteSpec>> = {
  usr_daniel: {
    hairStyle: 1,
    glasses: true,
    smile: true,
    shirt: '#1d2738',
    accent: '#5aa8ff',
    hair: '#14171f',
    skin: '#ecd0b9',
    skinShade: '#d5b296',
  },
  usr_tyr: {
    hairStyle: 2,
    glasses: false,
    smile: true,
    shirt: '#202632',
    accent: '#78b8ff',
    hair: '#221d1a',
    skin: '#f0d5be',
    skinShade: '#d8b69a',
  },
  usr_harry: {
    hairStyle: 0,
    glasses: true,
    smile: true,
    shirt: '#163154',
    accent: '#5aa8ff',
    hair: '#151820',
    skin: '#edd1ba',
    skinShade: '#d4b296',
  },
  usr_henry: {
    hairStyle: 3,
    glasses: false,
    smile: true,
    shirt: '#232a36',
    accent: '#4d94e8',
    hair: '#1b1f27',
    skin: '#ead0bb',
    skinShade: '#d1af95',
  },
  usr_guest: {
    hairStyle: 4,
    glasses: false,
    smile: false,
    shirt: '#2f3540',
    accent: '#8a94a6',
    hair: '#4f5765',
    skin: '#c7cedb',
    skinShade: '#aeb6c4',
  },
};

const HAIR_PALETTE = ['#14171f', '#1f232c', '#2b2420', '#332b24', '#1a2230'];
const SKIN_PALETTE: Array<[string, string]> = [
  ['#f2d8c3', '#dbb99e'],
  ['#ecd0b9', '#d5b296'],
  ['#e4c2a6', '#cba486'],
  ['#f4decb', '#ddc0a8'],
];
const SHIRT_PALETTE = ['#1b2331', '#222834', '#1a2e4a', '#262b36', '#1d2738'];
const ACCENT_PALETTE = ['#5aa8ff', '#408ee6', '#7cbcff', '#93c8ff'];

function resolveHumanSpec(id: string, name: string, kind?: string, role?: string): HumanSpriteSpec {
  const seed = hashSeed(`${id}:${name}`);
  const [skin, skinShade] = SKIN_PALETTE[seed % SKIN_PALETTE.length];
  const preset = PRESET_HUMANS[id] ?? (role === 'guest' || kind === 'guest' ? PRESET_HUMANS.usr_guest : {});

  return {
    skin: preset.skin ?? skin,
    skinShade: preset.skinShade ?? skinShade,
    hair: preset.hair ?? HAIR_PALETTE[(seed >>> 3) % HAIR_PALETTE.length],
    shirt: preset.shirt ?? SHIRT_PALETTE[(seed >>> 6) % SHIRT_PALETTE.length],
    accent: preset.accent ?? ACCENT_PALETTE[(seed >>> 9) % ACCENT_PALETTE.length],
    hairStyle: preset.hairStyle ?? (((seed >>> 12) % 4) as 0 | 1 | 2 | 3),
    glasses: preset.glasses ?? ((seed >>> 15) % 3 === 0),
    smile: preset.smile ?? true,
  };
}

function AgentPixelGlyph({ id, size, className }: { id: string; size: number; className?: string }) {
  const key = id.toLowerCase();
  const isAda = key.includes('ada');
  const isTheo = key.includes('theo');
  const isLia = key.includes('lia');

  return (
    <svg
      viewBox="0 0 12 12"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect width="12" height="12" rx="2" fill="#101824" />
      <rect x="1" y="1" width="10" height="10" fill="#132136" />
      <rect x="2" y="2" width="8" height="8" fill="#0f151f" />
      {isAda && (
        <>
          <rect x="5" y="2" width="2" height="1" fill="#5aa8ff" />
          <rect x="4" y="3" width="4" height="1" fill="#5aa8ff" />
          <rect x="3" y="4" width="2" height="4" fill="#5aa8ff" />
          <rect x="7" y="4" width="2" height="4" fill="#5aa8ff" />
          <rect x="4" y="6" width="4" height="1" fill="#9bcaff" />
          <rect x="3" y="8" width="2" height="2" fill="#5aa8ff" />
          <rect x="7" y="8" width="2" height="2" fill="#5aa8ff" />
        </>
      )}
      {isTheo && (
        <>
          <rect x="2" y="3" width="8" height="2" fill="#5aa8ff" />
          <rect x="5" y="5" width="2" height="5" fill="#5aa8ff" />
          <rect x="3" y="6" width="2" height="1" fill="#9bcaff" />
          <rect x="7" y="6" width="2" height="1" fill="#9bcaff" />
          <rect x="4" y="9" width="4" height="1" fill="#3a7dca" />
        </>
      )}
      {isLia && (
        <>
          <rect x="3" y="2" width="2" height="7" fill="#5aa8ff" />
          <rect x="3" y="8" width="6" height="2" fill="#5aa8ff" />
          <rect x="6" y="3" width="3" height="3" fill="#9bcaff" />
          <rect x="7" y="4" width="1" height="1" fill="#0f151f" />
        </>
      )}
      {!isAda && !isTheo && !isLia && (
        <>
          <rect x="5" y="2" width="2" height="8" fill="#5aa8ff" />
          <rect x="2" y="5" width="8" height="2" fill="#5aa8ff" />
          <rect x="3" y="3" width="2" height="2" fill="#9bcaff" />
          <rect x="7" y="3" width="2" height="2" fill="#9bcaff" />
          <rect x="3" y="7" width="2" height="2" fill="#9bcaff" />
          <rect x="7" y="7" width="2" height="2" fill="#9bcaff" />
        </>
      )}
    </svg>
  );
}

export function PixelAvatar({
  id,
  name,
  kind = 'human',
  role,
  size = 40,
  className,
}: PixelAvatarProps) {
  if (kind === 'agent' || id.startsWith('agent_') || name.startsWith('@')) {
    return <AgentPixelGlyph id={id || name} size={size} className={className} />;
  }

  const spec = resolveHumanSpec(id, name, kind, role);
  const bg = (hashSeed(id) % 2 === 0) ? '#151922' : '#181d28';

  return (
    <svg
      viewBox="0 0 12 12"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect width="12" height="12" rx="2" fill={bg} />
      <rect x="1" y="1" width="10" height="10" fill={bg} />

      {/* Shoulders & Collar */}
      <rect x="2" y="9" width="8" height="3" fill={spec.shirt} />
      <rect x="1" y="10" width="1" height="2" fill={spec.shirt} />
      <rect x="10" y="10" width="1" height="2" fill={spec.shirt} />
      <rect x="5" y="9" width="2" height="2" fill={spec.accent} />
      <rect x="5" y="8" width="2" height="1" fill={spec.skinShade} />

      {/* Face base */}
      <rect x="3" y="3" width="6" height="5" fill={spec.skin} />
      <rect x="4" y="8" width="4" height="1" fill={spec.skinShade} />
      <rect x="3" y="6" width="1" height="2" fill={spec.skinShade} />
      <rect x="8" y="6" width="1" height="2" fill={spec.skinShade} />

      {/* Hair variants */}
      {spec.hairStyle === 0 && (
        <>
          <rect x="3" y="1" width="6" height="2" fill={spec.hair} />
          <rect x="2" y="2" width="1" height="3" fill={spec.hair} />
          <rect x="9" y="2" width="1" height="3" fill={spec.hair} />
          <rect x="4" y="3" width="3" height="1" fill={spec.hair} />
        </>
      )}
      {spec.hairStyle === 1 && (
        <>
          <rect x="3" y="1" width="6" height="2" fill={spec.hair} />
          <rect x="2" y="2" width="1" height="2" fill={spec.hair} />
          <rect x="9" y="2" width="1" height="2" fill={spec.hair} />
          <rect x="3" y="3" width="2" height="1" fill={spec.hair} />
          <rect x="7" y="3" width="2" height="1" fill={spec.hair} />
        </>
      )}
      {spec.hairStyle === 2 && (
        <>
          <rect x="2" y="1" width="7" height="2" fill={spec.hair} />
          <rect x="2" y="3" width="2" height="1" fill={spec.hair} />
          <rect x="9" y="2" width="1" height="2" fill={spec.hair} />
        </>
      )}
      {spec.hairStyle === 3 && (
        <>
          <rect x="3" y="2" width="6" height="1" fill={spec.hair} />
          <rect x="4" y="1" width="4" height="1" fill={spec.hair} />
          <rect x="3" y="3" width="1" height="1" fill={spec.hair} />
          <rect x="8" y="3" width="1" height="1" fill={spec.hair} />
        </>
      )}
      {spec.hairStyle === 4 && (
        <>
          <rect x="3" y="1" width="6" height="2" fill={spec.hair} />
          <rect x="2" y="2" width="1" height="2" fill={spec.hair} />
          <rect x="9" y="2" width="1" height="2" fill={spec.hair} />
        </>
      )}

      {/* Eyes */}
      <rect x="4" y="5" width="1" height="1" fill="#12151c" />
      <rect x="7" y="5" width="1" height="1" fill="#12151c" />

      {/* Optional glasses */}
      {spec.glasses && (
        <>
          <rect x="3" y="4" width="3" height="1" fill="#2c3340" />
          <rect x="6" y="4" width="3" height="1" fill="#2c3340" />
          <rect x="5" y="5" width="2" height="1" fill="#2c3340" />
        </>
      )}

      {/* Expression */}
      {spec.smile ? (
        <rect x="5" y="7" width="2" height="1" fill="#8b5d47" />
      ) : (
        <rect x="5" y="7" width="2" height="1" fill="#5e6573" />
      )}
    </svg>
  );
}
