/**
 * Archmage's own card back, for face-down permanents (morph, manifest, disguise…) and hidden cards.
 * Deliberately original: a night-violet field, a double gilt frame and an eight-point star sigil.
 */
import clsx from 'clsx';

export function CardBack({ className }: { className?: string }) {
  return (
    <div
      className={clsx(
        'absolute inset-0 overflow-hidden bg-[radial-gradient(ellipse_75%_60%_at_50%_45%,#3b2f68_0%,#1c1734_55%,#0c0a17_100%)]',
        className,
      )}
    >
      <div className="absolute inset-[5%] rounded-[4%/3%] border border-accent/40" />
      <div className="absolute inset-[9%] rounded-[3%/2%] border border-accent/15 bg-[repeating-linear-gradient(45deg,rgb(255_255_255/0.03)_0_5px,transparent_5px_10px)]" />
      <svg
        viewBox="0 0 64 64"
        aria-hidden
        className="absolute top-1/2 left-1/2 w-[46%] -translate-x-1/2 -translate-y-1/2 text-accent drop-shadow-[0_0_8px_rgb(226_179_86/0.35)]"
      >
        <circle
          cx="32"
          cy="32"
          r="27"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.35"
          strokeWidth="1.2"
        />
        <circle
          cx="32"
          cy="32"
          r="22"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.2"
          strokeWidth="0.8"
        />
        <path
          d="M32 6 L36 26 L52 12 L38 28 L58 32 L38 36 L52 52 L36 38 L32 58 L28 38 L12 52 L26 36 L6 32 L26 28 L12 12 L28 26 Z"
          fill="currentColor"
          fillOpacity="0.85"
        />
        <circle cx="32" cy="32" r="4" fill="#1c1734" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    </div>
  );
}
