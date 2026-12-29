import { useLayoutEffect, useRef } from 'react';

/**
 * Shared titlebar scan-line sweep used by the Full control bar and the
 * COMPACT title bar.
 *
 * Both bars must move at the same physical speed regardless of their width,
 * so the duration is derived from the measured bar width instead of being a
 * fixed value. The moving band is 25% of the bar wide and travels from
 * -100% to 400% of its own width, covering 1.25 bar widths per pass.
 */
const TITLEBAR_SWEEP_SPEED_PX_PER_SEC = 56;
const SWEEP_TRAVEL_RATIO = 1.25;

interface TitlebarSweepProps {
  active?: boolean;
}

export function TitlebarSweep({ active = true }: TitlebarSweepProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const update = () => {
      const width = wrapper.clientWidth;
      if (!width) return;
      const duration = (width * SWEEP_TRAVEL_RATIO) / TITLEBAR_SWEEP_SPEED_PX_PER_SEC;
      wrapper.style.setProperty('--titlebar-sweep-duration', `${duration.toFixed(2)}s`);
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <style>{`
        @keyframes titlebar-scan {
          0%   { transform: translateX(-100%); }
          100% { transform: translateX(400%); }
        }
      `}</style>
      <div ref={wrapperRef} className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute inset-y-0 w-[25%]"
          style={{
            background:
              'linear-gradient(90deg, transparent, rgba(var(--primary-rgb),0.025), transparent)',
            animation: active
              ? 'titlebar-scan var(--titlebar-sweep-duration, 20s) ease-in-out infinite alternate'
              : 'none',
          }}
        />
      </div>
    </>
  );
}
