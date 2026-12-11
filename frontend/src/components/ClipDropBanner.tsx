import { useEffect } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export interface ClipDropNotice {
  key:
    | 'clipDrop.copied'
    | 'clipDrop.copyFailed'
    | 'clipDrop.rollbackFailed'
    | 'clipDrop.failed'
    | 'toasts.duplicateMessage';
  error: boolean;
  id: number;
}

export function ClipDropBanner({
  notice,
  onDismiss,
}: {
  notice: ClipDropNotice | null;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = setTimeout(onDismiss, 4000);
    return () => clearTimeout(timer);
  }, [notice, onDismiss]);
  if (!notice) return null;
  const Icon = notice.error ? AlertCircle : CheckCircle2;
  return (
    <div
      data-el="clip-drop-banner"
      role={notice.error ? 'alert' : 'status'}
      aria-live={notice.error ? 'assertive' : 'polite'}
      aria-atomic="true"
      className="absolute inset-x-3 top-12 z-50 flex items-center gap-2 rounded-xl border border-primary/25 bg-popover/95 px-3 py-2 text-xs text-popover-foreground shadow-lg backdrop-blur-md"
    >
      <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1">{t(notice.key)}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t('common.close')}
        className="shrink-0 rounded-md p-1 hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
