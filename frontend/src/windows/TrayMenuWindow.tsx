import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useTranslation } from 'react-i18next';
import {
  AppWindow,
  ArrowRight,
  Bell,
  BellOff,
  Book,
  Bug,
  ChevronLeft,
  ChevronRight,
  Clock,
  ClipboardCopy,
  Diamond,
  Heart,
  Star,
  HelpCircle,
  Info,
  Infinity as InfinityIcon,
  Gem,
  Keyboard,
  Lock,
  Unlock,
  Pause,
  Pin,
  Play,
  Power,
  RefreshCw,
  Settings,
  Tag,
} from 'lucide-react';
import { clsx } from 'clsx';
import { openUrl } from '@tauri-apps/plugin-opener';
import { BrandIcon, BrandWordmark } from '../components/BrandIcon';
import Tooltip from '../components/Tooltip';
import { resolveLanguage, useLanguage } from '../hooks/useLanguage';
import { TINT_VAR_NAMES, tintVars } from '../lib/tints';
import type { Settings as AppSettings } from '../types';
import { RECOMMENDED_SUITE_APPS, suiteShortKey, type SuiteApp } from '../data/suiteApps';
import { copyDiagnosticInfo } from '../utils/diagnostics';
import {
  CHANGELOG_URL,
  DONATE_URL,
  FAQ_URL,
  ISSUES_URL,
  SUITE_URL,
  WEBSITE_URL,
  WIKI_URL,
} from '../utils/helpLinks';

/** Resolve the effective palette class for the tray menu (mirrors useTheme). */
function trayThemeClass(theme: string | undefined): 'cyberpaste' | 'dark' | 'light' {
  const t = theme || 'cyberpaste';
  if (t === 'dark' || t === 'light') return t;
  if (t === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'cyberpaste' : 'light';
  }
  return 'cyberpaste';
}

function applyTrayTheme(theme: string | undefined, tint?: string) {
  const cls = trayThemeClass(theme);
  const root = window.document.documentElement;
  root.classList.remove('cyberpaste', 'dark', 'light', 'toast-window');
  root.classList.add(cls);
  for (const name of TINT_VAR_NAMES) {
    root.style.removeProperty(name);
  }
  const vars = tintVars(tint, cls);
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
}

export interface TrayMenuState {
  version: string;
  hotkey: string;
  is_visible: boolean;
  is_paused: boolean;
  update_available: boolean;
  language: string;
  show_app_recommendations?: boolean;
  lock_enabled?: boolean;
  locked?: boolean;
  notifications_paused?: boolean;
  notifications_pause_until?: string | null;
  notifications_pause_permanent?: boolean;
  flyout_side?: 'left' | 'right';
  vertical_align?: 'bottom' | 'top';
}

type TrayAction =
  | 'show'
  | 'toggle_pause'
  | 'settings'
  | 'about'
  | 'shortcuts'
  | 'check_updates'
  | 'quit'
  | 'lock'
  | 'unlock'
  | 'pause_notifications'
  | 'resume_notifications';
type TrayFlyoutId = 'help' | 'suite' | 'pauseNotifications';

/** Card width: room for label + Ctrl+Shift+V without clipping */
const MENU_WIDTH = 268;
/** Help flyout width: room for the longest localized Help label without clipping */
const FLYOUT_WIDTH = 360;
/** Transparent bleed around the card for the CSS box-shadow. Must match TRAY_MENU_SHADOW_PAD. */
const SHADOW_PAD = 26;

export function TrayMenuWindow() {
  const { t, i18n } = useTranslation();
  useLanguage();
  const rootRef = useRef<HTMLDivElement>(null);
  const mainCardRef = useRef<HTMLDivElement>(null);
  const pauseFlyoutRef = useRef<HTMLDivElement>(null);
  const helpFlyoutRef = useRef<HTMLDivElement>(null);
  const suiteFlyoutRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<TrayMenuState | null>(null);
  const [stageVisible, setStageVisible] = useState(false);
  const [activeFlyout, setActiveFlyout] = useState<TrayFlyoutId | null>(null);
  const activeFlyoutRef = useRef<TrayFlyoutId | null>(null);
  activeFlyoutRef.current = activeFlyout;
  const flyoutTimersRef = useRef<{ open: number | null; close: number | null }>({
    open: null,
    close: null,
  });
  const closingRef = useRef(false);
  const openRef = useRef(false);
  const reportSeqRef = useRef(0);
  const reportTimersRef = useRef<{
    raf1: number | null;
    raf2: number | null;
    fallback: number | null;
  }>({
    raf1: null,
    raf2: null,
    fallback: null,
  });

  const cancelFlyoutTimers = useCallback(() => {
    if (flyoutTimersRef.current.open !== null) window.clearTimeout(flyoutTimersRef.current.open);
    if (flyoutTimersRef.current.close !== null) window.clearTimeout(flyoutTimersRef.current.close);
    flyoutTimersRef.current = { open: null, close: null };
  }, []);

  const scheduleFlyoutOpen = useCallback(
    (target: TrayFlyoutId) => {
      cancelFlyoutTimers();
      if (activeFlyoutRef.current === target) return;
      const delay = activeFlyoutRef.current !== null ? 60 : 120;
      flyoutTimersRef.current.open = window.setTimeout(() => {
        flyoutTimersRef.current.open = null;
        setActiveFlyout(target);
      }, delay);
    },
    [cancelFlyoutTimers]
  );

  const scheduleFlyoutClose = useCallback(() => {
    cancelFlyoutTimers();
    if (activeFlyoutRef.current === null) return;
    flyoutTimersRef.current.close = window.setTimeout(() => {
      flyoutTimersRef.current.close = null;
      setActiveFlyout(null);
    }, 220);
  }, [cancelFlyoutTimers]);

  const getFlyoutElement = (target: TrayFlyoutId | null) => {
    if (target === 'pauseNotifications') return pauseFlyoutRef.current;
    if (target === 'help') return helpFlyoutRef.current;
    if (target === 'suite') return suiteFlyoutRef.current;
    return null;
  };

  // Align the flyout with the row that opened it, clamped inside its slot so
  // a long flyout on a low row never spills past the stage's bottom edge.
  useLayoutEffect(() => {
    if (!activeFlyout) return;
    const panel =
      activeFlyout === 'pauseNotifications'
        ? pauseFlyoutRef.current
        : activeFlyout === 'help'
          ? helpFlyoutRef.current
          : suiteFlyoutRef.current;
    const trigger = mainCardRef.current?.querySelector<HTMLElement>(
      `[data-flyout-trigger="${activeFlyout}"]`
    );
    if (!panel || !trigger || !panel.parentElement) return;
    const slotRect = panel.parentElement.getBoundingClientRect();
    const triggerRect = trigger.getBoundingClientRect();
    const maxTop = Math.max(0, slotRect.height - panel.offsetHeight);
    const top = Math.min(Math.max(triggerRect.top - slotRect.top, 0), maxTop);
    panel.style.top = `${top}px`;
    panel.style.bottom = 'auto';
  }, [activeFlyout]);

  const openFlyoutAndFocusFirst = useCallback(
    (target: TrayFlyoutId) => {
      cancelFlyoutTimers();
      setActiveFlyout(target);
      window.requestAnimationFrame(() => {
        getFlyoutElement(target)
          ?.querySelector<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)')
          ?.focus();
      });
    },
    [cancelFlyoutTimers]
  );

  const closeFlyoutAndReturnFocus = useCallback(() => {
    const previous = activeFlyoutRef.current;
    cancelFlyoutTimers();
    setActiveFlyout(null);
    if (previous && mainCardRef.current) {
      mainCardRef.current
        .querySelector<HTMLButtonElement>(`[data-flyout-trigger="${previous}"]`)
        ?.focus();
    }
  }, [cancelFlyoutTimers]);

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

    invoke<AppSettings>('get_settings')
      .then((s) => applyTrayTheme(s.theme, s.tint))
      .catch(console.error);
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onOsTheme = () =>
      invoke<AppSettings>('get_settings')
        .then((s) => applyTrayTheme(s.theme, s.tint))
        .catch(console.error);
    media.addEventListener('change', onOsTheme);

    return () => {
      media.removeEventListener('change', onOsTheme);
    };
  }, []);

  const reportSize = useCallback(() => {
    const card = mainCardRef.current;
    if (!card) return;
    const cardRect = card.getBoundingClientRect();
    if (cardRect.width < 8 || cardRect.height < 8) return;
    const mainWidth = Math.ceil(cardRect.width + 2 * SHADOW_PAD);
    const mainHeight = Math.ceil(cardRect.height + 2 * SHADOW_PAD);

    const flyouts = [pauseFlyoutRef.current, helpFlyoutRef.current, suiteFlyoutRef.current];
    let maxFlyoutH = 0;
    for (const el of flyouts) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      maxFlyoutH = Math.max(maxFlyoutH, Math.ceil(r.height + 2 * SHADOW_PAD));
    }
    const canvasHeight = Math.max(mainHeight, maxFlyoutH);
    invoke('tray_menu_ready', {
      width: mainWidth,
      height: mainHeight,
      canvasHeight,
    }).catch(console.error);
  }, []);

  const hide = useCallback(async () => {
    if (closingRef.current || !openRef.current) return;
    closingRef.current = true;
    openRef.current = false;
    cancelFlyoutTimers();
    setActiveFlyout(null);
    try {
      await invoke('hide_tray_menu');
    } catch (e) {
      console.error('hide_tray_menu failed:', e);
    } finally {
      closingRef.current = false;
    }
  }, [cancelFlyoutTimers]);

  const runAction = useCallback(
    async (action: TrayAction, durationMinutes?: number) => {
      openRef.current = false;
      cancelFlyoutTimers();
      setActiveFlyout(null);
      try {
        await invoke('tray_menu_action', { action, durationMinutes: durationMinutes ?? null });
      } catch (e) {
        console.error('tray_menu_action failed:', e);
      }
    },
    [cancelFlyoutTimers]
  );

  const hideThenOpen = useCallback(
    async (url: string) => {
      openRef.current = false;
      cancelFlyoutTimers();
      setActiveFlyout(null);
      try {
        await invoke('hide_tray_menu');
      } catch (e) {
        console.error('hide_tray_menu failed:', e);
      }
      openUrl(url).catch(console.error);
    },
    [cancelFlyoutTimers]
  );

  const hideThenInvoke = useCallback(
    async (cmd: string) => {
      openRef.current = false;
      cancelFlyoutTimers();
      setActiveFlyout(null);
      try {
        await invoke('hide_tray_menu');
      } catch (e) {
        console.error('hide_tray_menu failed:', e);
      }
      invoke(cmd).catch(console.error);
    },
    [cancelFlyoutTimers]
  );

  const hideThenCopyDiagnostics = useCallback(async () => {
    openRef.current = false;
    cancelFlyoutTimers();
    setActiveFlyout(null);
    try {
      await invoke('hide_tray_menu');
    } catch (e) {
      console.error('hide_tray_menu failed:', e);
    }
    try {
      const settings = await invoke<AppSettings>('get_settings');
      await copyDiagnosticInfo(t, settings, state?.version);
    } catch (error) {
      console.error('Failed to copy diagnostic information:', error);
    }
  }, [cancelFlyoutTimers, state?.version, t]);

  const cancelPendingReport = useCallback(() => {
    const t = reportTimersRef.current;
    if (t.raf1 !== null) window.cancelAnimationFrame(t.raf1);
    if (t.raf2 !== null) window.cancelAnimationFrame(t.raf2);
    if (t.fallback !== null) window.clearTimeout(t.fallback);
    reportTimersRef.current = { raf1: null, raf2: null, fallback: null };
  }, []);

  const schedulePaintedReport = useCallback(() => {
    cancelPendingReport();
    const seq = ++reportSeqRef.current;
    let sent = false;
    const fire = () => {
      if (sent || seq !== reportSeqRef.current) return;
      sent = true;
      cancelPendingReport();
      reportSize();
    };
    if (rootRef.current) void rootRef.current.offsetWidth;
    reportTimersRef.current.fallback = window.setTimeout(fire, 60);
    reportTimersRef.current.raf1 = window.requestAnimationFrame(() => {
      reportTimersRef.current.raf1 = null;
      reportTimersRef.current.raf2 = window.requestAnimationFrame(() => {
        reportTimersRef.current.raf2 = null;
        fire();
      });
    });
  }, [cancelPendingReport, reportSize]);

  const flyoutSide = state?.flyout_side === 'right' ? 'right' : 'left';
  const verticalAlign = state?.vertical_align === 'top' ? 'top' : 'bottom';
  const suiteEnabled = state?.show_app_recommendations ?? true;

  useEffect(() => {
    if (!stageVisible) return;
    schedulePaintedReport();
  }, [
    stageVisible,
    state?.flyout_side,
    state?.vertical_align,
    state?.notifications_paused,
    state?.lock_enabled,
    state?.locked,
    state?.show_app_recommendations,
    i18n.language,
    schedulePaintedReport,
  ]);

  useEffect(() => {
    const unlistenState = listen<TrayMenuState>('tray-menu-state', (event) => {
      setState(event.payload);
      const targetRaw = event.payload.language;
      const target = resolveLanguage(targetRaw);
      if (target && target !== i18n.language) {
        i18n.changeLanguage(target);
      }
    });

    const unlistenShow = listen('tray-menu-show', () => {
      openRef.current = true;
      closingRef.current = false;
      cancelFlyoutTimers();
      setActiveFlyout(null);
      setStageVisible(true);
      schedulePaintedReport();
    });

    const unlistenHide = listen('tray-menu-hide', () => {
      openRef.current = false;
      reportSeqRef.current += 1;
      cancelPendingReport();
      cancelFlyoutTimers();
      setActiveFlyout(null);
      setStageVisible(false);
    });

    const unlistenSettings = listen<AppSettings>('settings-changed', (event) => {
      applyTrayTheme(event.payload.theme, event.payload.tint);
      const target = resolveLanguage(event.payload.language);
      if (target && target !== i18n.language) i18n.changeLanguage(target);
      setState((prev) =>
        prev
          ? {
              ...prev,
              language: event.payload.language ?? prev.language,
              show_app_recommendations:
                event.payload.show_app_recommendations ?? prev.show_app_recommendations,
            }
          : prev
      );
    });

    invoke<TrayMenuState>('get_tray_menu_state')
      .then((s) => {
        setState(s);
        if (s.language) {
          const target = resolveLanguage(s.language);
          if (target !== i18n.language) i18n.changeLanguage(target);
        }
        openRef.current = true;
        closingRef.current = false;
        setStageVisible(true);
        schedulePaintedReport();
      })
      .catch(console.error);

    let dprMedia: MediaQueryList | null = null;
    const onDprChange = () => {
      if (openRef.current) schedulePaintedReport();
      watchDpr();
    };
    const watchDpr = () => {
      if (dprMedia) dprMedia.removeEventListener('change', onDprChange);
      dprMedia = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      dprMedia.addEventListener('change', onDprChange, { once: true });
    };
    watchDpr();

    const onKey = (e: KeyboardEvent) => {
      const openFlyoutEl = getFlyoutElement(activeFlyoutRef.current);
      const activeEl = document.activeElement as HTMLElement | null;
      const inFlyout = Boolean(openFlyoutEl && activeEl && openFlyoutEl.contains(activeEl));
      const side = flyoutSide;
      const openKey = side === 'left' ? 'ArrowLeft' : 'ArrowRight';
      const closeKey = side === 'left' ? 'ArrowRight' : 'ArrowLeft';

      if (e.key === 'Escape') {
        e.preventDefault();
        if (activeFlyoutRef.current !== null) {
          closeFlyoutAndReturnFocus();
        } else {
          hide();
        }
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const scope = inFlyout && openFlyoutEl ? openFlyoutEl : mainCardRef.current;
        if (!scope) return;
        const buttons = Array.from(
          scope.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)')
        );
        if (buttons.length === 0) return;
        e.preventDefault();
        const idx = activeEl ? buttons.indexOf(activeEl as HTMLButtonElement) : -1;
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx =
          idx === -1
            ? delta > 0
              ? 0
              : buttons.length - 1
            : (idx + delta + buttons.length) % buttons.length;
        buttons[nextIdx]?.focus();
        return;
      }

      if (e.key === openKey || (!inFlyout && e.key === closeKey)) {
        const triggerTarget = activeEl?.dataset?.flyoutTrigger as TrayFlyoutId | undefined;
        if (!inFlyout && triggerTarget) {
          e.preventDefault();
          openFlyoutAndFocusFirst(triggerTarget);
          return;
        }
      }

      if (e.key === closeKey && activeFlyoutRef.current !== null) {
        e.preventDefault();
        closeFlyoutAndReturnFocus();
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      cancelPendingReport();
      cancelFlyoutTimers();
      if (dprMedia) dprMedia.removeEventListener('change', onDprChange);
      unlistenState.then((f) => f());
      unlistenShow.then((f) => f());
      unlistenHide.then((f) => f());
      unlistenSettings.then((f) => f());
      window.removeEventListener('keydown', onKey);
    };
  }, [
    cancelPendingReport,
    cancelFlyoutTimers,
    closeFlyoutAndReturnFocus,
    flyoutSide,
    hide,
    i18n,
    openFlyoutAndFocusFirst,
    schedulePaintedReport,
  ]);

  const showLabel = state?.is_visible ? t('tray.hide', {}) : t('tray.show', {});

  const pauseLabel = state?.is_paused
    ? t('tray.resumeMonitoring', {})
    : t('tray.pauseMonitoring', {});

  const notificationsPausedLabel = (() => {
    if (state?.notifications_pause_permanent) {
      return t('tray.pausedPermanently', {});
    }
    if (state?.notifications_pause_until) {
      const until = new Date(state.notifications_pause_until);
      if (!Number.isNaN(until.getTime())) {
        return t('tray.pausedUntil', {
          time: until.toLocaleTimeString(i18n.language || 'en', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        });
      }
    }
    return undefined;
  })();

  const cardShellStyle = {
    width: MENU_WIDTH,
    boxShadow:
      '0 8px 32px rgba(0,0,0,0.38), 0 0 14px rgba(0,0,0,0.18), inset 0 1px 0 rgba(255,255,255,0.08)',
  };

  const flyoutVisibleClass = (id: TrayFlyoutId) =>
    activeFlyout === id
      ? 'opacity-100 pointer-events-auto translate-x-0 scale-100'
      : flyoutSide === 'right'
        ? 'opacity-0 pointer-events-none -translate-x-1.5 scale-[0.985]'
        : 'opacity-0 pointer-events-none translate-x-1.5 scale-[0.985]';

  return (
    <div
      ref={rootRef}
      className="h-screen w-screen overflow-hidden bg-transparent"
      style={{ padding: SHADOW_PAD }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        const target = e.target as Node;
        if (mainCardRef.current?.contains(target)) return;
        if (getFlyoutElement(activeFlyout)?.contains(target)) return;
        void hide();
      }}
    >
      <div
        className={clsx(
          'flex h-full w-full gap-1',
          !stageVisible && 'invisible',
          flyoutSide === 'left' ? 'flex-row-reverse' : 'flex-row',
          verticalAlign === 'top' ? 'items-start' : 'items-end'
        )}
      >
        {/* Main Tray Card */}
        <div
          ref={mainCardRef}
          className="relative shrink-0 select-none overflow-hidden rounded-2xl border border-border bg-card"
          style={cardShellStyle}
          role="menu"
          onMouseLeave={() => scheduleFlyoutClose()}
        >
          <Tooltip label={t('tray.about', {})} placement="bottom">
            <button
              type="button"
              onMouseEnter={() => scheduleFlyoutClose()}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                runAction('about');
              }}
              onClick={(e) => {
                // Keyboard activation fires click with detail 0; mouse already ran on pointerdown.
                if (e.detail !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                runAction('about');
              }}
              aria-label={t('tray.about', {})}
              className="group flex w-full select-none items-center justify-center gap-[7px] px-3.5 pb-2 pt-3 text-[12px] font-medium tracking-wide"
            >
              <span className="flex items-center gap-[7px] opacity-60 transition-opacity duration-150 group-hover:opacity-100">
                <BrandIcon className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:scale-110" />
                <span className="inline-flex items-baseline gap-[5px]">
                  <BrandWordmark className="text-[12px]" />
                  <span className="text-[11px] font-medium text-muted-foreground">
                    v{state?.version ?? '…'}
                  </span>
                </span>
              </span>
              {import.meta.env.DEV && (
                <span className="rounded border border-[#ffb74d]/40 px-[5px] py-[1px] text-[11px] font-semibold leading-tight text-[#ffb74d]">
                  Dev
                </span>
              )}
              {state?.update_available ? (
                <span
                  className="h-2 w-2 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]"
                  aria-label={t('tray.updateAvailable', {})}
                />
              ) : null}
            </button>
          </Tooltip>

          <TrayDivider />

          <div className="flex flex-col gap-0.5 px-1.5 py-1">
            <TrayItem
              icon={<AppWindow size={16} strokeWidth={1.75} />}
              label={showLabel}
              shortcut={state?.hotkey}
              onMouseEnter={() => scheduleFlyoutClose()}
              onClick={() => runAction('show')}
            />
            <TrayItem
              icon={
                state?.is_paused ? (
                  <Play size={16} strokeWidth={1.75} className="fill-warning/20" />
                ) : (
                  <Pause size={16} strokeWidth={1.75} />
                )
              }
              label={pauseLabel}
              warning={Boolean(state?.is_paused)}
              onMouseEnter={() => scheduleFlyoutClose()}
              onClick={() => runAction('toggle_pause')}
            />
            {state?.notifications_paused ? (
              <TrayItem
                icon={<BellOff size={16} strokeWidth={1.75} />}
                label={t('tray.resumeNotifications', {})}
                description={notificationsPausedLabel}
                warning
                onMouseEnter={() => scheduleFlyoutClose()}
                onClick={() => runAction('resume_notifications')}
              />
            ) : (
              <TrayItem
                icon={<Bell size={16} strokeWidth={1.75} />}
                label={t('tray.pauseNotifications', {})}
                nav
                flyoutTrigger="pauseNotifications"
                navDirection={flyoutSide}
                flyoutActive={activeFlyout === 'pauseNotifications'}
                onMouseEnter={() => scheduleFlyoutOpen('pauseNotifications')}
                onClick={() => {
                  cancelFlyoutTimers();
                  setActiveFlyout((prev) =>
                    prev === 'pauseNotifications' ? null : 'pauseNotifications'
                  );
                }}
              />
            )}
            {state?.lock_enabled ? (
              state?.locked ? (
                <TrayItem
                  icon={<Unlock size={16} strokeWidth={1.75} />}
                  label={t('tray.unlock', {})}
                  onMouseEnter={() => scheduleFlyoutClose()}
                  onClick={() => runAction('unlock')}
                />
              ) : (
                <TrayItem
                  icon={<Lock size={16} strokeWidth={1.75} />}
                  label={t('tray.lock', {})}
                  onMouseEnter={() => scheduleFlyoutClose()}
                  onClick={() => runAction('lock')}
                />
              )
            ) : null}
            <TrayItem
              icon={<Settings size={16} strokeWidth={1.75} />}
              label={t('tray.settings', {})}
              onMouseEnter={() => scheduleFlyoutClose()}
              onClick={() => runAction('settings')}
            />
          </div>

          <TrayDivider />

          <div className="flex flex-col gap-0.5 px-1.5 py-1">
            <TrayItem
              icon={<HelpCircle size={16} strokeWidth={1.75} />}
              label={t('tray.help', {})}
              nav
              flyoutTrigger="help"
              navDirection={flyoutSide}
              flyoutActive={activeFlyout === 'help'}
              onMouseEnter={() => scheduleFlyoutOpen('help')}
              onClick={() => {
                cancelFlyoutTimers();
                setActiveFlyout((prev) => (prev === 'help' ? null : 'help'));
              }}
            />
            {suiteEnabled ? (
              <TrayItem
                icon={<Gem size={16} strokeWidth={1.75} />}
                label={t('tray.suite', {})}
                nav
                flyoutTrigger="suite"
                navDirection={flyoutSide}
                flyoutActive={activeFlyout === 'suite'}
                onMouseEnter={() => scheduleFlyoutOpen('suite')}
                onClick={() => {
                  cancelFlyoutTimers();
                  setActiveFlyout((prev) => (prev === 'suite' ? null : 'suite'));
                }}
              />
            ) : null}
          </div>

          <TrayDivider />

          <div className="px-1.5 pb-1.5 pt-1">
            <TrayItem
              icon={<Power size={16} strokeWidth={1.75} />}
              label={t('tray.quit', {})}
              danger
              onMouseEnter={() => scheduleFlyoutClose()}
              onClick={() => runAction('quit')}
            />
          </div>
        </div>

        {/* Side-by-side Flyout Slot */}
        <div
          className="pointer-events-none relative h-full shrink-0"
          style={{ width: FLYOUT_WIDTH }}
        >
          {/* Pause Notifications Flyout */}
          <div
            ref={pauseFlyoutRef}
            role="menu"
            aria-hidden={activeFlyout !== 'pauseNotifications'}
            style={cardShellStyle}
            onMouseEnter={() => cancelFlyoutTimers()}
            onMouseLeave={() => scheduleFlyoutClose()}
            className={clsx(
              'absolute select-none overflow-hidden rounded-2xl border border-border bg-card transition-[opacity,transform] duration-150',
              flyoutSide === 'left' ? 'right-0' : 'left-0',
              verticalAlign === 'top' ? 'top-0' : 'bottom-0',
              flyoutVisibleClass('pauseNotifications')
            )}
          >
            <div className="flex flex-col gap-0.5 px-1.5 py-1.5">
              <TrayItem
                compact
                icon={<Clock size={14} strokeWidth={1.75} />}
                label={t('tray.pause1h', {})}
                onClick={() => runAction('pause_notifications', 60)}
              />
              <TrayItem
                compact
                icon={<Clock size={14} strokeWidth={1.75} />}
                label={t('tray.pause6h', {})}
                onClick={() => runAction('pause_notifications', 360)}
              />
              <TrayItem
                compact
                icon={<Clock size={14} strokeWidth={1.75} />}
                label={t('tray.pause12h', {})}
                onClick={() => runAction('pause_notifications', 720)}
              />
              <TrayItem
                compact
                icon={<Clock size={14} strokeWidth={1.75} />}
                label={t('tray.pause24h', {})}
                description={t('tray.pause24hSuggested', {})}
                onClick={() => runAction('pause_notifications', 1440)}
              />
              <div className="mx-2 my-1 h-px bg-border/70" />
              <TrayItem
                compact
                icon={<InfinityIcon size={14} strokeWidth={1.75} />}
                label={t('tray.pausePermanent', {})}
                onClick={() => runAction('pause_notifications')}
              />
            </div>
          </div>

          {/* Help Flyout */}
          <div
            ref={helpFlyoutRef}
            role="menu"
            aria-hidden={activeFlyout !== 'help'}
            style={{ ...cardShellStyle, width: FLYOUT_WIDTH }}
            onMouseEnter={() => cancelFlyoutTimers()}
            onMouseLeave={() => scheduleFlyoutClose()}
            className={clsx(
              'absolute select-none overflow-hidden rounded-2xl border border-border bg-card transition-[opacity,transform] duration-150',
              flyoutSide === 'left' ? 'right-0' : 'left-0',
              verticalAlign === 'top' ? 'top-0' : 'bottom-0',
              flyoutVisibleClass('help')
            )}
          >
            <div className="tray-scrollbar flex max-h-[480px] flex-col gap-0.5 overflow-y-auto px-1.5 py-1.5">
              <TrayItem
                compact
                noTruncate
                helpAction="shortcuts"
                icon={<Keyboard size={14} strokeWidth={1.75} />}
                label={t('common.keyboardShortcuts')}
                onClick={() => runAction('shortcuts')}
              />
              <TrayItem
                compact
                noTruncate
                helpAction="docs"
                icon={<Book size={14} strokeWidth={1.75} />}
                label={t('tray.docs', {})}
                onClick={() => hideThenOpen(WIKI_URL)}
              />
              <TrayItem
                compact
                noTruncate
                helpAction="faq"
                icon={<HelpCircle size={14} strokeWidth={1.75} />}
                label={t('tray.faq', {})}
                onClick={() => hideThenOpen(FAQ_URL)}
              />
              <TrayItem
                compact
                noTruncate
                helpAction="changelog"
                icon={<Tag size={14} strokeWidth={1.75} />}
                label={t('tray.changelog', {})}
                onClick={() => hideThenOpen(CHANGELOG_URL)}
              />
              <TrayItem
                compact
                noTruncate
                helpAction="report-issue"
                icon={<Bug size={14} strokeWidth={1.75} />}
                label={t('tray.reportIssue', {})}
                onClick={() => hideThenOpen(ISSUES_URL)}
              />
              <TrayItem
                compact
                noTruncate
                helpAction="copy-diagnostics"
                icon={<ClipboardCopy size={14} strokeWidth={1.75} />}
                label={t('tray.copyDiagnostics', {})}
                onClick={() => {
                  void hideThenCopyDiagnostics();
                }}
              />
              <div role="separator" className="mx-2 my-1 h-px bg-border/70" />
              <TrayItem
                compact
                noTruncate
                helpAction="star"
                icon={<Star size={14} strokeWidth={1.75} />}
                label={t('githubStar.idle')}
                onClick={() => hideThenInvoke('star_repository')}
              />
              <TrayItem
                compact
                noTruncate
                helpAction="website"
                icon={<Gem size={14} strokeWidth={1.75} />}
                label={t('tray.website', {})}
                onClick={() => hideThenOpen(WEBSITE_URL)}
              />
              <TrayItem
                compact
                noTruncate
                helpAction="donate"
                icon={<Heart size={14} strokeWidth={1.75} className="text-destructive" />}
                label={t('tray.donate', {})}
                onClick={() => hideThenOpen(DONATE_URL)}
              />
              <div role="separator" className="mx-2 my-1 h-px bg-border/70" />
              <TrayItem
                compact
                noTruncate
                helpAction="pin"
                icon={<Pin size={14} strokeWidth={1.75} />}
                label={t('tray.pinTrayIcon', {})}
                onClick={() => hideThenInvoke('show_tray_pin_tip')}
              />
              <div role="separator" className="mx-2 my-1 h-px bg-border/70" />
              <TrayItem
                compact
                noTruncate
                helpAction="check-updates"
                icon={<RefreshCw size={14} strokeWidth={1.75} />}
                label={t('tray.checkUpdates', {})}
                onClick={() => runAction('check_updates')}
              />
              <TrayItem
                compact
                noTruncate
                helpAction="about"
                icon={<Info size={14} strokeWidth={1.75} />}
                label={t('tray.about', {})}
                onClick={() => runAction('about')}
              />
            </div>
          </div>

          {/* Suite Flyout */}
          {suiteEnabled ? (
            <div
              ref={suiteFlyoutRef}
              role="menu"
              aria-hidden={activeFlyout !== 'suite'}
              style={cardShellStyle}
              onMouseEnter={() => cancelFlyoutTimers()}
              onMouseLeave={() => scheduleFlyoutClose()}
              className={clsx(
                'absolute select-none overflow-hidden rounded-2xl border border-border bg-card transition-[opacity,transform] duration-150',
                flyoutSide === 'left' ? 'right-0' : 'left-0',
                verticalAlign === 'top' ? 'top-0' : 'bottom-0',
                flyoutVisibleClass('suite')
              )}
            >
              <SuiteBrandHeader
                brandAction={() => hideThenOpen(WEBSITE_URL)}
                brandLabel={t('tray.website', {})}
              />
              <TrayDivider />
              <div className="tray-scrollbar flex max-h-[310px] flex-col gap-0.5 overflow-y-auto px-1.5 py-1">
                {RECOMMENDED_SUITE_APPS.map((app) => (
                  <TrayItem
                    key={app.slug}
                    compact
                    icon={<SuiteAppIcon app={app} />}
                    label={app.name}
                    description={t(suiteShortKey(app.slug))}
                    onClick={() => hideThenOpen(app.site)}
                  />
                ))}
              </div>
              <TrayDivider />
              <div className="px-1.5 py-1.5">
                <button
                  type="button"
                  role="menuitem"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    hideThenOpen(SUITE_URL);
                  }}
                  onClick={(e) => {
                    if (e.detail !== 0) return;
                    e.preventDefault();
                    e.stopPropagation();
                    hideThenOpen(SUITE_URL);
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-primary/20 bg-primary/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-primary transition-colors hover:border-primary/50 hover:bg-primary/15 hover:text-foreground"
                >
                  <ArrowRight size={13} strokeWidth={1.75} />
                  {t('tray.suiteMore', {})}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function SuiteAppIcon({ app }: { app: SuiteApp }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <Diamond size={14} strokeWidth={1.75} aria-hidden="true" />;
  }
  return (
    <img
      src={app.icon}
      alt=""
      className="h-4 w-4 rounded-[4px] object-contain"
      onError={() => setFailed(true)}
    />
  );
}

function TrayDivider() {
  return (
    <div
      className="mx-2.5 h-px"
      style={{
        background: 'linear-gradient(90deg, transparent, hsl(var(--border)), transparent)',
      }}
    />
  );
}

function SuiteBrandHeader({
  brandAction,
  brandLabel,
}: {
  brandAction: () => void;
  brandLabel?: string;
}) {
  return (
    <div className="flex items-center justify-end px-3 pb-1.5 pt-2.5">
      <button
        type="button"
        aria-label={brandLabel ?? 'CyberGems'}
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          brandAction();
        }}
        onClick={(e) => {
          if (e.detail !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          brandAction();
        }}
        className="group flex shrink-0 items-center gap-1.5 rounded-md text-[11px] font-semibold tracking-wide text-muted-foreground transition-colors hover:text-foreground"
      >
        <picture className="inline-flex h-3.5 w-3.5">
          <source srcSet="/cybergems-logo.svg" type="image/svg+xml" />
          <img
            src="/cybergems-logo.png"
            alt=""
            className="h-full w-full object-contain transition-transform duration-150 ease-out group-hover:scale-105"
          />
        </picture>
        <span>CyberGems</span>
      </button>
    </div>
  );
}

function TrayItem({
  icon,
  label,
  description,
  shortcut,
  compact,
  nav,
  danger,
  warning,
  flyoutTrigger,
  flyoutActive,
  navDirection,
  noTruncate,
  helpAction,
  onMouseEnter,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  description?: string;
  shortcut?: string;
  compact?: boolean;
  nav?: boolean;
  danger?: boolean;
  warning?: boolean;
  flyoutTrigger?: TrayFlyoutId;
  flyoutActive?: boolean;
  navDirection?: 'left' | 'right';
  noTruncate?: boolean;
  helpAction?: string;
  onMouseEnter?: () => void;
  onClick: () => void;
}) {
  const NavChevron = navDirection === 'left' ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      role="menuitem"
      data-flyout-trigger={flyoutTrigger}
      data-help-action={helpAction}
      aria-haspopup={nav ? 'menu' : undefined}
      aria-expanded={nav ? Boolean(flyoutActive) : undefined}
      onMouseEnter={onMouseEnter}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      onClick={(e) => {
        // Keyboard activation fires click with detail 0; mouse already ran on pointerdown.
        if (e.detail !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      className={clsx(
        'group flex w-full items-center gap-2.5 rounded-[10px] text-left transition-all duration-150',
        compact && description
          ? 'min-h-[42px] px-2.5 py-1.5'
          : compact
            ? 'min-h-[32px] px-2.5 py-1'
            : 'min-h-[30px] px-2.5 py-1.5',
        warning
          ? 'bg-warning/10 text-warning hover:bg-warning/15 hover:text-warning'
          : flyoutActive
            ? 'bg-primary/15 text-foreground'
            : compact
              ? 'text-foreground/90 hover:bg-primary/10 hover:text-foreground'
              : 'text-foreground/90 hover:translate-x-0.5 hover:bg-primary/10 hover:text-foreground',
        'active:scale-[0.98]'
      )}
    >
      <span
        className={clsx(
          'flex h-4 w-4 flex-shrink-0 items-center justify-center transition-transform duration-150 group-hover:scale-110',
          danger
            ? 'text-destructive drop-shadow-[0_0_5px_rgba(239,68,68,0.5)] group-hover:text-destructive/80'
            : warning
              ? 'text-warning drop-shadow-[0_0_5px_rgba(245,158,11,0.5)] group-hover:text-warning'
              : 'text-muted-foreground group-focus-within:text-primary group-hover:text-primary'
        )}
      >
        {icon}
      </span>
      <span
        className={clsx(
          'min-w-0 flex-1 font-medium',
          warning && 'font-semibold text-warning',
          compact ? 'text-[11.5px]' : 'text-[12.5px]'
        )}
      >
        <span className={noTruncate ? 'block whitespace-nowrap' : 'block truncate'}>{label}</span>
        {description ? (
          <span className="mt-0.5 block truncate text-[9.5px] font-medium leading-tight text-muted-foreground/75">
            {description}
          </span>
        ) : null}
      </span>
      {nav ? (
        <NavChevron
          size={14}
          strokeWidth={2}
          className={clsx(
            'ml-auto transition-all duration-150',
            flyoutActive
              ? navDirection === 'left'
                ? 'translate-x-0.5 text-primary'
                : '-translate-x-0.5 text-primary'
              : navDirection === 'left'
                ? 'text-muted-foreground/70 group-hover:translate-x-0.5 group-hover:text-primary'
                : 'text-muted-foreground/70 group-hover:-translate-x-0.5 group-hover:text-primary'
          )}
        />
      ) : shortcut ? (
        <span className="ml-auto flex-shrink-0 rounded border border-border bg-primary/10 px-1.5 py-px font-mono text-[9px] font-semibold tracking-wide text-primary group-hover:border-primary/40">
          {shortcut}
        </span>
      ) : null}
    </button>
  );
}
