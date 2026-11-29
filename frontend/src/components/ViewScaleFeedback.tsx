import { AnimatePresence, motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import type { ViewScaleFeedbackValue } from '../hooks/useViewScaleFeedback';

export function ViewScaleFeedback({ feedback }: { feedback: ViewScaleFeedbackValue | null }) {
  const { t } = useTranslation();
  const label = feedback?.mode === 'compact' ? t('compact.density') : t('common.zoom');
  const value =
    feedback?.mode === 'compact'
      ? feedback.value <= 34
        ? t('compact.densitySmall')
        : feedback.value <= 42
          ? t('compact.densityMedium')
          : t('compact.densityLarge')
      : `${Math.round((feedback?.value ?? 1) * 100)}%`;
  return (
    <div
      className="pointer-events-none absolute inset-x-3 bottom-12 z-50 flex justify-center"
      data-el="view-scale-feedback-host"
    >
      <AnimatePresence>
        {feedback && (
          <motion.div
            key="view-scale-feedback"
            data-el="view-scale-feedback"
            data-mode={feedback.mode}
            role="status"
            aria-live="polite"
            aria-atomic="true"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.12 }}
            className="flex w-56 max-w-full items-center justify-center gap-3 rounded-xl border border-primary/25 bg-popover/95 px-4 py-2.5 text-xs text-popover-foreground shadow-lg backdrop-blur-md"
          >
            <span className="text-muted-foreground">{label}</span>
            <span className="min-w-[3.5rem] text-center font-semibold tabular-nums text-primary">
              {value}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
