interface BrandMarkProps {
  className?: string;
  size?: number | string;
  label?: string;
  decorative?: boolean;
}

export function ErgoIconMark({
  className,
  size = 24,
  label = 'Dopa',
  decorative = true,
}: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      fill="none"
      className={['brand-mark-svg', className].filter(Boolean).join(' ')}
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
      focusable="false"
    >
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M5 4.5h10.4c6.6 0 11.4 4.8 11.4 11.5S22 27.5 15.4 27.5H5V4.5Zm4.8 4.6v13.8h5.3c3.9 0 6.5-2.8 6.5-6.9s-2.6-6.9-6.5-6.9H9.8Z"
      />
      <circle cx="25.5" cy="25.5" r="2.7" fill="currentColor" opacity="0.72" />
    </svg>
  );
}

export const DopaIconMark = ErgoIconMark;

interface WordmarkProps {
  variant?: 'wordmark' | 'lockup';
  className?: string;
  height?: number;
  label?: string;
  decorative?: boolean;
}

export function ErgoWordmark({
  variant = 'wordmark',
  className,
  height = 24,
  label = 'Dopa Markets',
  decorative = false,
}: WordmarkProps) {
  return (
    <span
      className={['brand-wordmark-svg', className].filter(Boolean).join(' ')}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        height,
        fontWeight: 600,
        fontSize: Math.max(15, Math.round(Number(height) * 0.72)),
        letterSpacing: '-0.03em',
        lineHeight: 1,
      }}
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
    >
      <ErgoIconMark size={Math.max(18, Math.round(Number(height) * 0.9))} decorative />
      <span>{variant === 'lockup' ? 'dopa markets' : 'dopa'}</span>
    </span>
  );
}

export const DopaWordmark = ErgoWordmark;
