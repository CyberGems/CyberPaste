import { clsx } from 'clsx';

export function ClipDropIndicator({
  position,
  vertical = false,
  blocked = false,
}: {
  position: 'before' | 'after';
  vertical?: boolean;
  blocked?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      data-el="clip-drop-indicator"
      data-blocked={blocked}
      data-position={position}
      className={clsx(
        'clip-drop-indicator pointer-events-none absolute z-40 rounded-full',
        vertical
          ? ['bottom-0 top-0 w-1.5', position === 'before' ? '-left-1' : '-right-1']
          : ['left-2 right-2 h-1', position === 'before' ? '-top-0.5' : '-bottom-0.5']
      )}
    />
  );
}
