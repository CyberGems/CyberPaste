import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useTranslation } from 'react-i18next';
import { Check, ChevronUp, Settings as SettingsIcon, ThumbsUp, X } from 'lucide-react';
import { BrandIcon } from '../components/BrandIcon';
import { TrayPinAnimation } from '../components/TrayPinAnimation';
import { useLanguage } from '../hooks/useLanguage';
import { useTheme } from '../hooks/useTheme';
import type { Settings } from '../types';

type TaskbarEdge = 'bottom' | 'top' | 'left' | 'right';

const CARD_WIDTH = 380;
/** Transparent bleed around the card for the CSS box-shadow. Must match SHADOW_PAD in tray_pin_tip.rs. */
const SHADOW_PAD = 44;
const TAIL = 10;
const DEFAULT_PRIMARY_FILL = '#0e7490';

function withReadableWhiteText(r: number, g: number, b: number): string {
  const linearize = (channel: number) => {
    const v = channel / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  for (let step = 100; step >= 0; step -= 1) {
    const cr = Math.round((r * step) / 100);
    const cg = Math.round((g * step) / 100);
    const cb = Math.round((b * step) / 100);
    const luminance = 0.2126 * linearize(cr) + 0.7152 * linearize(cg) + 0.0722 * linearize(cb);
    if (1.05 / (luminance + 0.05) >= 4.5) {
      return `#${[cr, cg, cb].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
    }
  }
  return '#000000';
}

function readPrimaryFill(): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--primary-rgb').trim();
  if (!raw) return DEFAULT_PRIMARY_FILL;
  const parts = raw
    .split(/[\s,]+/)
    .map((part) => Number(part))
    .filter((n) => Number.isFinite(n));
  if (parts.length < 3) return DEFAULT_PRIMARY_FILL;
  const [r, g, b] = parts;
  return withReadableWhiteText(
    Math.min(255, Math.max(0, r)),
    Math.min(255, Math.max(0, g)),
    Math.min(255, Math.max(0, b))
  );
}

function parseEdge(value: string | undefined): TaskbarEdge {
  if (value === 'top' || value === 'left' || value === 'right' || value === 'bottom') {
    return value;
  }
  return 'bottom';
}

export function TrayPinTipWindow() {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [edge, setEdge] = useState<TaskbarEdge>('bottom');
  // Checked by default, as in the rest of the suite: dismissing the tip is
  // meant to be the last time it appears, and Esc keeps the same choice.
  const [dontShowAgain, setDontShowAgain] = useState(true);
  const dontShowAgainRef = useRef(true);
  const closingRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [primaryFill, setPrimaryFill] = useState(DEFAULT_PRIMARY_FILL);

  const effectiveTheme = useTheme(settings?.theme ?? 'cyberpaste', settings?.tint);
  useLanguage(settings?.language);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setPrimaryFill(readPrimaryFill());
    });
    return () => cancelAnimationFrame(id);
  }, [effectiveTheme, settings?.theme, settings?.tint]);

  useEffect(() => {
    dontShowAgainRef.current = dontShowAgain;
  }, [dontShowAgain]);

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.margin = '0';
    document.body.style.overflow = 'hidden';
    const root = document.getElementById('root');
    if (root) {
      (root as HTMLElement).style.background = 'transparent';
      (root as HTMLElement).style.overflow = 'hidden';
    }

    invoke<Settings>('get_settings').then(setSettings).catch(console.error);
    invoke<string>('get_tray_pin_tip_edge')
      .then((value) => setEdge(parseEdge(value)))
      .catch(console.error);
  }, []);

  const reportSize = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    if (width <= 0 || height <= 0) return;
    invoke('tray_pin_tip_ready', { width, height }).catch(console.error);
  }, []);

  const dismiss = useCallback((markSeen: boolean) => {
    if (closingRef.current) return;
    closingRef.current = true;
    invoke('dismiss_tray_pin_tip', { markSeen: markSeen && dontShowAgainRef.current }).catch(
      console.error
    );
  }, []);

  useEffect(() => {
    const id = requestAnimationFrame(reportSize);
    return () => cancelAnimationFrame(id);
  }, [edge, reportSize, settings, t]);

  useEffect(() => {
    const unlistenShow = listen<{ edge: string }>('tray-pin-tip-show', (event) => {
      setEdge(parseEdge(event.payload?.edge));
    });
    const unlistenSettings = listen<Settings>('settings-changed', (event) => {
      setSettings(event.payload);
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss(true);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unlistenShow.then((f) => f());
      unlistenSettings.then((f) => f());
      window.removeEventListener('keydown', onKey);
    };
  }, [dismiss]);

  const openSettings = () => {
    invoke('open_tray_icon_settings').catch(console.error);
    dismiss(true);
  };

  const isRow = edge === 'left' || edge === 'right';
  const tailFirst = edge === 'top' || edge === 'left';
  const bodyParts = t('trayPinTip.body').split('(^)');
  const overflowLeadMatch = bodyParts[0].match(/^(.*\s)(\S+\s+\S+\s*)$/s);
  const bodyPrefix = overflowLeadMatch?.[1] ?? bodyParts[0];
  const overflowLead = overflowLeadMatch?.[2] ?? '';

  return (
    <div
      ref={rootRef}
      className="inline-block select-none bg-transparent"
      style={{ padding: SHADOW_PAD }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className={`flex items-center ${isRow ? 'flex-row' : 'flex-col'}`}
        style={{ width: isRow ? CARD_WIDTH + TAIL : CARD_WIDTH }}
      >
        {tailFirst ? <TipTail edge={edge} /> : null}
        <div
          className="tray-pin-card rounded-xl border border-border bg-background p-4"
          style={{
            width: CARD_WIDTH,
            boxShadow:
              '0 10px 32px rgba(0,0,0,0.45), 0 0 12px rgba(0,0,0,0.16), 0 0 0 1px rgba(255,255,255,0.06)',
          }}
        >
          <div className="flex items-start gap-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <BrandIcon className="h-7 w-7 shrink-0 drop-shadow-sm" />
              <h1 className="text-[14px] font-semibold leading-snug text-foreground">
                {t('trayPinTip.title')}
              </h1>
            </div>
            <button
              type="button"
              onClick={() => dismiss(true)}
              title={t('trayPinTip.dismiss')}
              aria-label={t('trayPinTip.dismiss')}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X size={12} strokeWidth={2} />
            </button>
          </div>
          <p className="mt-2.5 text-[12.5px] leading-[18px] text-muted-foreground">
            {bodyParts.length > 1 ? (
              <>
                {bodyPrefix}
                <span className="whitespace-nowrap">
                  {overflowLead}
                  <TrayOverflowIcon />
                </span>
                {bodyParts.slice(1).join('(^)')}
              </>
            ) : (
              bodyParts[0]
            )}
          </p>
          <div className="mt-3">
            <TrayPinAnimation iconSrc="/logo.png" />
          </div>
          <label className="group mt-3 inline-flex cursor-pointer items-center gap-2 text-[12px] text-muted-foreground transition-colors hover:text-foreground">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              style={
                dontShowAgain
                  ? { backgroundColor: primaryFill, borderColor: primaryFill, color: '#ffffff' }
                  : undefined
              }
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background ${
                dontShowAgain
                  ? ''
                  : 'border-muted-foreground/50 bg-background group-hover:border-primary/70'
              }`}
            >
              <Check
                size={12}
                strokeWidth={3}
                className={`transition-[opacity,transform] duration-150 ${
                  dontShowAgain ? 'scale-100 opacity-100' : 'scale-75 opacity-0'
                }`}
              />
            </span>
            {t('trayPinTip.dontShowAgain')}
          </label>
          <div className="mt-3.5 flex flex-nowrap justify-end gap-2">
            <button
              type="button"
              onClick={openSettings}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-card px-3 py-1.5 text-[12px] font-medium text-foreground hover:bg-accent"
            >
              <SettingsIcon size={12} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />
              {t('trayPinTip.openWindowsSettings')}
            </button>
            <button
              type="button"
              onClick={() => dismiss(true)}
              style={{ backgroundColor: primaryFill, borderColor: primaryFill, color: '#ffffff' }}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-[12px] font-semibold transition-opacity hover:opacity-90"
            >
              <ThumbsUp size={12} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />
              {t('trayPinTip.gotIt')}
            </button>
          </div>
        </div>
        {!tailFirst ? <TipTail edge={edge} /> : null}
      </div>
    </div>
  );
}

function TrayOverflowIcon() {
  return (
    <span
      aria-hidden="true"
      className="mx-0.5 inline-flex h-[1.2em] w-[1.2em] -translate-y-[0.04em] items-center justify-center rounded-[4px] border border-foreground/20 bg-foreground/[0.07] align-middle text-foreground/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
    >
      <ChevronUp size={11} strokeWidth={2.5} />
    </span>
  );
}

function TipTail({ edge }: { edge: TaskbarEdge }) {
  const points =
    edge === 'top'
      ? '0,10 9,0 18,10'
      : edge === 'left'
        ? '10,0 0,9 10,18'
        : edge === 'right'
          ? '0,0 10,9 0,18'
          : '0,0 9,10 18,0';
  const size =
    edge === 'left' || edge === 'right' ? { width: TAIL, height: 18 } : { width: 18, height: TAIL };
  return (
    <svg
      width={size.width}
      height={size.height}
      viewBox={edge === 'left' || edge === 'right' ? '0 0 10 18' : '0 0 18 10'}
      className="shrink-0 text-background"
      aria-hidden
    >
      <polygon points={points} fill="currentColor" />
    </svg>
  );
}
