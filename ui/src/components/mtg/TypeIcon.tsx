import type { TypeIconPaths } from './typeIconPaths';

/** A type's icon (typeIconPaths), the size of a lucide icon in a pill. */
export function TypeIcon({ paths, className }: { paths: TypeIconPaths; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`size-4 shrink-0 ${className ?? ''}`}
    >
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
