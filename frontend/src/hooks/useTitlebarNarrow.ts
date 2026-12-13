import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/**
 * True only when the titlebar groups genuinely overflow the bar.
 *
 * Widths measured while expanded are remembered, so hiding the secondary
 * actions doesn't make the bar suddenly look like everything fits, and a
 * hysteresis band keeps the state from oscillating around the threshold.
 * `padding` is the bar's own horizontal padding (both sides).
 */
export function useTitlebarNarrow(
  barRef: RefObject<HTMLElement | null>,
  groupARef: RefObject<HTMLElement | null>,
  groupBRef: RefObject<HTMLElement | null>,
  padding = 24,
  hysteresis = 48
) {
  const [narrow, setNarrow] = useState(false);
  const narrowRef = useRef(false);
  const storedWidthsRef = useRef<number[]>([0, 0]);

  useLayoutEffect(() => {
    const bar = barRef.current;
    const groups = [groupARef.current, groupBRef.current];
    if (!bar) return;

    const measure = () => {
      let needed = padding;
      groups.forEach((el, index) => {
        if (!el) return;
        const width = el.offsetWidth;
        if (!narrowRef.current) storedWidthsRef.current[index] = width;
        needed += Math.max(width, storedWidthsRef.current[index] ?? 0);
      });
      const next = narrowRef.current
        ? needed + hysteresis >= bar.clientWidth
        : needed > bar.clientWidth;
      if (next !== narrowRef.current) {
        narrowRef.current = next;
        setNarrow(next);
      }
    };

    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    for (const group of groups) {
      if (group) observer.observe(group);
    }
    return () => observer.disconnect();
  }, [barRef, groupARef, groupBRef, padding, hysteresis]);

  return narrow;
}
