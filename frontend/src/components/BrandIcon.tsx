import { clsx } from 'clsx';

export function BrandIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 847 847"
      fillRule="evenodd"
      clipRule="evenodd"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <rect x="102" y="39" width="628" height="750" fill="var(--brand-base, #11161f)" />
      <path
        fill="var(--brand-mid, #249bb3)"
        d="M112 703l0 -560c0,-27 5,-51 18,-65 24,-28 86,-22 128,-22l0 14c0,54 45,93 99,93l129 0c54,0 99,-39 99,-93l0 -14c42,0 104,-6 128,22 13,14 19,39 19,65l0 560c0,44 -35,87 -80,87l-471 0c-46,0 -69,-43 -69,-87zm214 -623l0 -24 191 0c0,22 6,55 -29,55l-132 0c-16,0 -30,-15 -30,-31zm-270 46l0 594c0,64 61,125 126,125l480 0c49,0 91,-33 112,-74 6,-12 13,-32 13,-50l0 -595c0,-64 -61,-125 -125,-125l-480 0c-35,0 -69,21 -87,38 -18,18 -39,52 -39,87z"
      />
      <path
        fill="var(--brand-line, #e6e8ec)"
        d="M369 541l0 57 -57 0c-8,0 -12,4 -12,11 1,4 5,5 13,12 26,24 83,76 93,86 6,6 8,9 16,8 6,0 10,-4 15,-8 32,-28 63,-56 94,-83 6,-6 12,-9 12,-17 0,-5 -5,-9 -11,-9l-57 0 0 -57c0,-14 -14,-18 -26,-18l-54 0c-12,0 -26,4 -26,18z"
      />
      <path
        fill="var(--brand-bright, #5fd4e8)"
        d="M230 400c0,18 19,30 38,30l298 0c47,0 55,-59 -6,-59l-286 0c-24,0 -44,11 -44,29z"
      />
      <path
        fill="var(--brand-bright, #5fd4e8)"
        d="M233 266c0,18 19,30 38,30l298 0c47,0 55,-59 -5,-59l-287 0c-24,0 -44,11 -44,29z"
      />
    </svg>
  );
}

export function BrandWordmark({ className }: { className?: string }) {
  return (
    <span className={clsx('brand-wordmark', className)}>
      <span className="brand-wordmark__prefix">Cyber</span>
      <span className="brand-wordmark__suffix">Paste</span>
    </span>
  );
}
