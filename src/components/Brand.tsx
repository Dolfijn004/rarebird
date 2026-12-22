interface BirdMarkProps {
  size?: number;
  className?: string;
}

/** The Rarebird mark: a cream feather on a vermilion tile. */
export function BirdMark({ size = 36, className }: BirdMarkProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role="img"
      aria-label="Rarebird feather mark"
      focusable="false"
    >
      <rect x="2" y="2" width="44" height="44" rx="12" fill="#cf4520" stroke="#1d1b17" strokeWidth="3" />
      <path
        d="M38 9C26 8 15 17 13 31l-3 8 6-3c13-1 23-11 22-27Z"
        fill="#fbf7ee"
        stroke="#1d1b17"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path
        d="M12 38q10-11 23-25M22 27l-1-6M28 21l-1-6"
        fill="none"
        stroke="#1d1b17"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface CrowdDotsProps {
  matches: number;
  valid: boolean;
  size?: number;
  total?: number;
}

/**
 * Eight dots: one per simulated crowd member.
 * Filled dots said the same valid answer as the player.
 */
export function CrowdDots({ matches, valid, size = 8, total = 8 }: CrowdDotsProps) {
  const dots = Array.from({ length: total }, (_, i) => i);
  return (
    <span
      className={`crowd-dots ${valid ? '' : 'crowd-dots-invalid'}`}
      role="img"
      aria-label={
        valid
          ? `${matches} of ${total} crowd members gave the same answer`
          : `No match: the answer was not valid`
      }
      style={{ ['--dot-size' as string]: `${size}px` }}
    >
      {dots.map((i) => (
        <span key={i} className={`crowd-dot ${valid && i < matches ? 'is-matched' : ''}`} />
      ))}
    </span>
  );
}
