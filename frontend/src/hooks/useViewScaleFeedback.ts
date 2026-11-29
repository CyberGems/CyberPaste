import { useCallback, useEffect, useRef, useState } from 'react';

export interface ViewScaleFeedbackValue {
  mode: 'full' | 'compact';
  value: number;
}

export function useViewScaleFeedback() {
  const [feedback, setFeedback] = useState<ViewScaleFeedbackValue | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    setFeedback(null);
  }, []);
  const show = useCallback((next: ViewScaleFeedbackValue) => {
    if (timer.current !== null) clearTimeout(timer.current);
    setFeedback(next);
    timer.current = setTimeout(() => {
      timer.current = null;
      setFeedback(null);
    }, 1300);
  }, []);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    []
  );
  return { feedback, show, clear };
}
