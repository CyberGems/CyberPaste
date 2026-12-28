import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, RotateCcw, type LucideIcon } from 'lucide-react';
import { clsx } from 'clsx';
import { ModalIcon } from '../ModalIcon';
import Tooltip from '../Tooltip';

export function PromptEditor({
  label,
  value,
  titleValue,
  placeholder,
  onSave,
  onSaveTitle,
  icon: Icon,
}: {
  label: string;
  value: string;
  titleValue?: string;
  placeholder: string;
  onSave: (val: string) => void;
  onSaveTitle?: (val: string) => void;
  icon: LucideIcon;
}) {
  const { t } = useTranslation();
  const isDefaultTitle = (v?: string) =>
    !v || ['Summarize', 'Translate', 'Explain Code', 'Fix Grammar'].includes(v);
  const resolvedTitle = isDefaultTitle(titleValue) ? label : titleValue!;
  const [localValue, setLocalValue] = useState(value);
  const [localTitle, setLocalTitle] = useState(resolvedTitle);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setLocalValue(value);
  }, [value]);

  useEffect(() => {
    setLocalTitle(isDefaultTitle(titleValue) ? label : titleValue!);
  }, [titleValue, label]);

  const isCustom = localValue.trim().length > 0 || localTitle !== label;
  const preview = (localValue.trim() || placeholder).replace(/\s+/g, ' ');

  const commitTitle = () => {
    const next = localTitle.trim() || label;
    setLocalTitle(next);
    if (onSaveTitle && next !== resolvedTitle) {
      onSaveTitle(next);
    }
  };

  return (
    <div className={clsx('transition-colors', open && 'bg-primary/[0.04]')}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
        className="flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left outline-none focus-visible:bg-accent/40"
      >
        <ModalIcon className="mt-0.5">
          <Icon size={14} />
        </ModalIcon>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Tooltip label={t('settings.clickToRename')} placement="top">
              <input
                type="text"
                value={localTitle}
                onChange={(e) => setLocalTitle(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                onBlur={commitTitle}
                className="min-w-0 flex-1 bg-transparent text-sm font-medium text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:text-primary"
                aria-label={t('settings.clickToRename')}
              />
            </Tooltip>
            <span
              className={clsx(
                'shrink-0 rounded-full px-1.5 py-px text-[11px] font-semibold tracking-wide',
                isCustom ? 'bg-primary/15 text-primary' : 'bg-muted/60 text-muted-foreground'
              )}
            >
              {isCustom ? t('settings.promptCustom') : t('settings.promptDefault')}
            </span>
          </div>
          {!open && (
            <p className="mt-0.5 truncate font-mono text-[11.5px] text-muted-foreground/80">
              {preview}
            </p>
          )}
        </div>
        <ChevronDown
          size={14}
          className={clsx(
            'mt-1.5 shrink-0 text-muted-foreground transition-transform duration-200',
            open && 'rotate-180 text-primary'
          )}
        />
      </div>
      {open && (
        <div className="space-y-2 px-4 pb-4 pl-[3.75rem]">
          <textarea
            value={localValue}
            onChange={(e) => setLocalValue(e.target.value)}
            onBlur={() => {
              if (localValue !== value) {
                onSave(localValue);
              }
            }}
            placeholder={placeholder}
            aria-label={label}
            rows={3}
            className="scrollbar-plain min-h-[72px] w-full resize-y rounded-lg border border-border bg-input px-2.5 py-2 font-mono text-[12px] leading-relaxed text-foreground transition-all placeholder:text-muted-foreground/70 focus:border-primary/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {isCustom && (
            <button
              type="button"
              onClick={() => {
                setLocalValue('');
                onSave('');
                if (onSaveTitle && localTitle !== label) {
                  setLocalTitle(label);
                  onSaveTitle('');
                }
              }}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-primary"
            >
              <RotateCcw size={11} />
              {t('settings.resetPrompt')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
