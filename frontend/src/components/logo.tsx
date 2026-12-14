/**
 * The Boutique POS mark: a shopping bag under a shop awning, ticked off as
 * sold. Drawn on a tile in the brand colour, so it follows a shop's own
 * colour wherever that is set.
 */
export function Logo({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} role="img" aria-label="Boutique POS">
      <rect width="64" height="64" rx="16" fill="var(--color-brand)" />
      {/* handle */}
      <path d="M24 27 v-4 a8 8 0 0 1 16 0 v4" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" />
      {/* bag */}
      <path d="M16 27 h32 l2.5 20 a5 5 0 0 1 -5 5.6 h-27 a5 5 0 0 1 -5 -5.6 Z" fill="#fff" />
      {/* awning scallops along the top of the bag */}
      <path
        d="M16 27 h32 v3 a4 4 0 0 1 -8 0 a4 4 0 0 1 -8 0 a4 4 0 0 1 -8 0 a4 4 0 0 1 -8 0 Z"
        fill="var(--color-brand)"
        fillOpacity="0.28"
      />
      {/* sold */}
      <path d="M25 42 l5 5 l10 -10" fill="none" stroke="var(--color-brand)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
