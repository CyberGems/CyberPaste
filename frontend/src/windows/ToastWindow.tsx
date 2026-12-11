// Toast window originally derived from CyberSnap (itself based on OddSnap by jasperdevs),
// heavily rewritten and expanded for CyberPaste by CyberGems. Licensed under GPL-3.0.
import { useEffect, useState, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen, emit } from '@tauri-apps/api/event';
import { getVersion } from '@tauri-apps/api/app';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useLanguage } from '../hooks/useLanguage';
import Tooltip from '../components/Tooltip';

/**
 * Welcome toast title. Localized through the catalog: `{{version}}` carries the
 * " vX.Y.Z" suffix, empty when the version is unknown.
 */
function getWelcomeTitle(
  t: (key: string, options?: Record<string, unknown>) => string,
  version?: string
): string {
  return t('notifications.welcomeTitle', { version: version ? ` v${version}` : '' });
}

import {
  X,
  Image as ImageIcon,
  Type as TypeIcon,
  Code as CodeIcon,
  FileText as FileTextIcon,
  FolderOpen as FolderOpenIcon,
  Link as LinkIcon,
  Scissors as ScissorsIcon,
  CheckCircle2 as CheckIcon,
  CopyCheck as DuplicateIcon,
  Settings as SettingsIcon,
  AlertTriangle as AlertIcon,
  Info as InfoIcon,
  Pin,
  ExternalLink,
  Maximize2,
  Pencil,
  Sparkles,
  AlignLeft,
  Languages,
  Code2,
  CheckSquare,
} from 'lucide-react';
import { Settings } from '../types';
import { ContextMenu } from '../components/ContextMenu';

interface ToastPayload {
  message: string;
  toast_type: 'success' | 'error' | 'info' | 'update' | 'duplicate' | 'cut';
  clip_type?: string | null;
  image_preview?: string | null; // base64 thumbnail
  clip_uuid?: string | null;
  source_app?: string | null;
  source_icon?: string | null;
  limit_bytes?: number | null;
  content_bytes?: number | null;
  limit_reason?: string | null;
  removed_count?: number | null;
  quota_bytes?: number | null;
  quota_over?: boolean | null;
  image_width?: number | null;
  image_height?: number | null;
}

function formatLimitBytes(bytes: number | null | undefined): string {
  if (!bytes) return '';
  const megabytes = bytes / (1024 * 1024);
  return `${Number.isInteger(megabytes) ? megabytes : megabytes.toFixed(1)} MB`;
}

function getClipTitle(
  clipType: string | null | undefined,
  toastType: string | undefined,
  t: any
): string {
  if (!clipType) {
    if (toastType === 'update') return t('toasts.titles.updateAvailable');
    if (toastType === 'duplicate') return t('toasts.titles.duplicate');
    if (toastType === 'success') return t('toasts.titles.success');
    if (toastType === 'error') return t('toasts.titles.error');
    if (toastType === 'cut') return t('toasts.titles.cut');
    return t('toasts.titles.info');
  }
  if (toastType === 'duplicate') {
    switch (clipType) {
      case 'image':
        return t('toasts.titles.image_duplicate');
      case 'text':
        return t('toasts.titles.text_duplicate');
      case 'code':
        return t('toasts.titles.code_duplicate');
      case 'rtf':
        return t('toasts.titles.rtf_duplicate');
      case 'file':
        return t('toasts.titles.file_duplicate');
      case 'url':
        return t('toasts.titles.url_duplicate');
      default:
        return t('toasts.titles.fallback_duplicate');
    }
  }
  if (toastType === 'cut') {
    switch (clipType) {
      case 'welcome':
        return t('toasts.titles.welcome');
      case 'image':
        return t('toasts.titles.image_cut');
      case 'text':
        return t('toasts.titles.text_cut');
      case 'code':
        return t('toasts.titles.code_cut');
      case 'rtf':
        return t('toasts.titles.rtf_cut');
      case 'file':
        return t('toasts.titles.file_cut');
      case 'url':
        return t('toasts.titles.url_cut');
      default:
        return t('toasts.titles.fallback_cut');
    }
  }
  switch (clipType) {
    case 'content_limit':
      return t('toasts.titles.contentLimitExceeded');
    case 'image_limit':
      return t('toasts.titles.imageLimitExceeded');
    case 'storage_quota':
      return t('toasts.titles.storageQuotaPruned');
    case 'welcome':
      return t('toasts.titles.welcome');
    case 'image':
      return t('toasts.titles.image_copied');
    case 'text':
      return t('toasts.titles.text_copied');
    case 'code':
      return t('toasts.titles.code_copied');
    case 'rtf':
      return t('toasts.titles.rtf_copied');
    case 'file':
      return t('toasts.titles.file_copied');
    case 'url':
      return t('toasts.titles.url_copied');
    default:
      return t('toasts.titles.fallback_copied');
  }
}

function getHeaderClipIcon(
  clipType: string | null | undefined,
  toastType: string | undefined,
  color: string,
  isLight = false
): React.ReactNode {
  const cls = 'h-3.5 w-3.5';
  const pink = isLight ? '#C026D3' : '#FF00D0';
  const duplicateColor = isLight ? '#D97706' : '#F6C453';

  if (toastType === 'duplicate') {
    return <DuplicateIcon className={cls} style={{ color: duplicateColor }} />;
  }
  if (toastType === 'cut') {
    return <ScissorsIcon className={cls} style={{ color: pink }} />;
  }
  if (!clipType) {
    if (toastType === 'success') return <CheckIcon className={cls} style={{ color }} />;
    if (toastType === 'error') return <AlertIcon className={cls} style={{ color: pink }} />;
    return <InfoIcon className={cls} style={{ color }} />;
  }
  switch (clipType) {
    case 'content_limit':
    case 'image_limit':
      return <AlertIcon className={cls} style={{ color: pink }} />;
    case 'storage_quota':
      return <InfoIcon className={cls} style={{ color }} />;
    case 'welcome':
      return <CheckIcon className={cls} style={{ color }} />;
    case 'image':
      return <ImageIcon className={cls} style={{ color }} />;
    case 'text':
      return <TypeIcon className={cls} style={{ color }} />;
    case 'code':
      return <CodeIcon className={cls} style={{ color }} />;
    case 'rtf':
      return <FileTextIcon className={cls} style={{ color }} />;
    case 'file':
      return <FolderOpenIcon className={cls} style={{ color }} />;
    case 'url':
      return <LinkIcon className={cls} style={{ color }} />;
    default:
      return <CheckIcon className={cls} style={{ color }} />;
  }
}

function resolveToastTheme(settings: Settings | null): 'cyberpaste' | 'dark' | 'light' {
  const t = settings?.theme || 'cyberpaste';
  if (t === 'dark' || t === 'light') return t;
  // system follows OS; cyberpaste is the signature (dark) look.
  if (t === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'cyberpaste' : 'light';
  }
  return 'cyberpaste';
}

interface ToastThemeVars {
  container: string;
  title: string;
  body: string;
  closeBtn: string;
  track: string;
  progressColor: string; // CSS color (hex/gradient), used via style for the gradient
  iconColor: string;
  previewBg: string;
  previewBorder: string;
  headerBorder: string;
  headerText: string;
  sourceAppText: string;
  imageBorder: string;
}

function toastThemeVars(theme: 'cyberpaste' | 'dark' | 'light', gradient: string): ToastThemeVars {
  if (theme === 'light') {
    return {
      container:
        'bg-[#E0E9EB] border border-[#CAD9DD] text-neutral-900 shadow-[0_4px_20px_rgba(0,0,0,0.14)]',
      title: 'text-neutral-900',
      body: 'text-neutral-700',
      closeBtn: 'text-neutral-500 hover:bg-[#D7E2E5] hover:text-neutral-800',
      track: 'bg-[#CAD9DD]/50',
      // The light face is cyan now, so the progress bar and the icon follow the
      // same family instead of the old Windows blue.
      progressColor: 'linear-gradient(90deg, #0B6A84, #0891B2, #0E7490)',
      iconColor: '#0B6A84',
      previewBg: 'bg-[#EEF5F7]',
      previewBorder: 'border-[#CAD9DD]',
      headerBorder: 'border-[#CAD9DD]/60',
      headerText: 'text-neutral-600',
      sourceAppText: 'text-neutral-800',
      imageBorder: 'border-[#CAD9DD]',
    };
  }
  if (theme === 'dark') {
    return {
      container:
        'bg-[#16181B] border border-white/10 text-neutral-100 shadow-[0_3px_18px_rgba(0,0,0,0.4)]',
      title: 'text-neutral-100',
      body: 'text-neutral-300',
      closeBtn: 'text-neutral-500 hover:bg-white/10 hover:text-white',
      track: 'bg-white/5',
      progressColor: '#B8BEC6',
      iconColor: '#B8BEC6',
      previewBg: 'bg-black/35',
      previewBorder: 'border-white/5',
      headerBorder: 'border-white/5',
      headerText: 'text-neutral-400',
      sourceAppText: 'text-neutral-200',
      imageBorder: 'border-white/10',
    };
  }
  // cyberpaste — current signature look
  return {
    container:
      'bg-[#1A1B1F] border border-[rgba(0,200,215,0.627)] text-white shadow-[0_3px_18px_rgba(0,0,0,0.32)]',
    title: 'text-white',
    body: 'text-neutral-300',
    closeBtn: 'text-neutral-500 hover:bg-white/10 hover:text-white',
    track: 'bg-white/5',
    progressColor: gradient,
    iconColor: '#00F2FF',
    previewBg: 'bg-black/35',
    previewBorder: 'border-white/5',
    headerBorder: 'border-white/5',
    headerText: 'text-neutral-400',
    sourceAppText: 'text-neutral-200',
    imageBorder: 'border-white/10',
  };
}

function computeAdaptiveToastWidth(
  toast: ToastPayload | null,
  title: string,
  fromAppLabel: string
): number {
  if (!toast) return 300;
  if (toast.clip_type === 'welcome') return 340;

  const MIN_WIDTH = 300;
  const MAX_WIDTH = 420;

  if (!toast.source_app) {
    if (title && title.length > 25) {
      const needed = 20 + title.length * 7.5 + 48 + 24;
      return Math.min(Math.max(Math.ceil(needed), MIN_WIDTH), MAX_WIDTH);
    }
    return MIN_WIDTH;
  }

  let titlePx = title.length * 6.8;
  let appPx = toast.source_app.length * 7.2;
  let fromPx = fromAppLabel.length * 6.2;

  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.font =
        '500 11px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      titlePx = ctx.measureText(title).width;
      appPx = ctx.measureText(toast.source_app).width;
      ctx.font =
        '400 10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      fromPx = ctx.measureText(fromAppLabel).width;
    }
  } catch {
    // fallback
  }

  const neededWidth = Math.ceil(136 + titlePx + fromPx + appPx + 16);
  return Math.min(Math.max(neededWidth, MIN_WIDTH), MAX_WIDTH);
}

export function ToastWindow() {
  const [toast, setToast] = useState<ToastPayload | null>(null);
  const toastRef = useRef<ToastPayload | null>(null);
  toastRef.current = toast;
  const [isClosing, setIsClosing] = useState(false);
  const isClosingRef = useRef(false);
  const pendingNextToastRef = useRef<ToastPayload | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [version, setVersion] = useState<string>('');
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const contextMenuRef = useRef<{ x: number; y: number } | null>(null);
  contextMenuRef.current = contextMenu;
  const [isPinned, setIsPinnedState] = useState(false);
  const isPinnedRef = useRef(false);
  const toastCardRef = useRef<HTMLDivElement>(null);
  const { t } = useLanguage(settings?.language);

  const setIsPinned = (val: boolean) => {
    isPinnedRef.current = val;
    setIsPinnedState(val);
  };

  const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeAnimTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusBlurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastEpochRef = useRef(0);
  const hasShownToastRef = useRef(false);
  const isMouseInsideRef = useRef(false);
  const TOAST_BLEED = 8;
  const TOAST_VERTICAL_BLEED = 12;
  const normalWidthRef = useRef(300);
  const normalHeightRef = useRef(110 + TOAST_VERTICAL_BLEED);

  useEffect(() => {
    if (!toast) {
      if (hasShownToastRef.current && !isClosingRef.current) {
        invoke('hide_toast').catch(console.error);
      }
      return;
    }

    hasShownToastRef.current = true;

    const measureAndResize = async () => {
      if (toastCardRef.current && toastRef.current) {
        const rect = toastCardRef.current.getBoundingClientRect();
        const measuredHeight = Math.ceil(rect.height);
        if (measuredHeight > 0) {
          const currentTitle = getClipTitle(toast.clip_type, toast.toast_type, t);
          const width = computeAdaptiveToastWidth(toast, currentTitle, t('toasts.fromApp'));
          const windowHeight = measuredHeight + TOAST_VERTICAL_BLEED;
          normalWidthRef.current = width;
          normalHeightRef.current = windowHeight;
          await invoke('set_toast_position', {
            width: width + TOAST_BLEED * 2,
            height: windowHeight,
          }).catch(console.error);
        }
      }
    };

    const frameId = requestAnimationFrame(() => {
      measureAndResize();
    });
    return () => cancelAnimationFrame(frameId);
  }, [toast, t]);
  const displayMessage = (() => {
    if (!toast) return '';
    if (toast.clip_type === 'content_limit') {
      return t('toasts.contentLimitExceeded', { limit: formatLimitBytes(toast.limit_bytes) });
    }
    if (toast.clip_type === 'image_limit') {
      return toast.limit_reason === 'pixel_count'
        ? t('toasts.imagePixelLimitExceeded', {
            width: toast.image_width ?? 0,
            height: toast.image_height ?? 0,
          })
        : t('toasts.imageLimitExceeded', {
            size: formatLimitBytes(toast.content_bytes),
            limit: formatLimitBytes(toast.limit_bytes),
          });
    }
    if (toast.clip_type === 'storage_quota') {
      return toast.quota_over
        ? t('toasts.storageQuotaUnmet')
        : t('toasts.storageQuotaPruned', { count: toast.removed_count ?? 0 });
    }
    // The startup hint carries the saved hotkey, so it is localized here like
    // the limit toasts instead of being assembled in Rust as an EN/ES pair.
    if (toast.clip_type === 'welcome') {
      return t('toasts.welcomeHint', { hotkey: toast.message });
    }
    return toast.message;
  })();

  const closeToast = () => {
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }
    if (closeAnimTimerRef.current) {
      clearTimeout(closeAnimTimerRef.current);
      closeAnimTimerRef.current = null;
    }
    setIsClosing(true);
    isClosingRef.current = true;
    setIsPinned(false);
    setContextMenu(null);
    contextMenuRef.current = null;
    const epochAtClose = toastEpochRef.current;
    closeAnimTimerRef.current = setTimeout(() => {
      closeAnimTimerRef.current = null;
      if (epochAtClose !== toastEpochRef.current) {
        return;
      }
      if (pendingNextToastRef.current) {
        const nextToast = pendingNextToastRef.current;
        pendingNextToastRef.current = null;
        handleToastUpdate(nextToast);
      } else {
        isMouseInsideRef.current = false;
        setToast(null);
        toastRef.current = null;
        setIsClosing(false);
        isClosingRef.current = false;
        invoke('hide_toast').catch(console.error);
      }
    }, 300);
  };

  const openNotificationSettings = () => {
    invoke('open_settings', { tab: 'notifications' }).catch(console.error);
    closeToast();
  };

  const startCloseTimer = () => {
    if (isMouseInsideRef.current || contextMenu || isPinnedRef.current) {
      return;
    }
    if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);

    const duration = settings?.toast_duration || 3000;
    const bar = document.getElementById('toast-progress-bar');
    if (bar) {
      bar.style.transition = 'none';
      bar.style.transform = '';
      bar.style.animation = 'none';
      void bar.offsetWidth;
      bar.style.animation = `toast-shrink ${duration}ms linear forwards`;
      bar.style.animationPlayState = 'running';
    }

    hideTimeoutRef.current = setTimeout(() => {
      closeToast();
    }, duration);
  };

  const handleToastUpdate = async (payload: ToastPayload) => {
    // If a welcome toast is active and an update toast arrives, queue the update toast
    // so the welcome banner finishes its natural timing first before showing the update banner.
    const isCurrentWelcome = toastRef.current?.clip_type === 'welcome';
    const isIncomingUpdate = payload.toast_type === 'update';
    if (isCurrentWelcome && isIncomingUpdate && !isClosingRef.current) {
      pendingNextToastRef.current = payload;
      return;
    }

    if (closeAnimTimerRef.current) {
      clearTimeout(closeAnimTimerRef.current);
      closeAnimTimerRef.current = null;
    }
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }

    const epoch = ++toastEpochRef.current;

    if (!isIncomingUpdate) {
      pendingNextToastRef.current = null;
    }

    const freshSettings = await invoke<Settings>('get_settings').catch(() => null);
    if (epoch !== toastEpochRef.current) return;
    if (freshSettings) setSettings(freshSettings);

    setIsPinned(false); // Reset pin state synchronously to prevent carryover

    const initialTitle = getClipTitle(payload.clip_type, payload.toast_type, t);
    const width = computeAdaptiveToastWidth(payload, initialTitle, t('toasts.fromApp'));
    const isDupImage = payload.clip_type === 'image' && payload.toast_type === 'duplicate';
    const height = payload.clip_type === 'welcome' ? 80 : isDupImage ? 120 : 110;
    const windowHeight = height + TOAST_VERTICAL_BLEED;
    normalWidthRef.current = width;
    normalHeightRef.current = windowHeight;
    await invoke('set_toast_position', {
      width: width + TOAST_BLEED * 2,
      height: windowHeight,
    }).catch(console.error);
    if (epoch !== toastEpochRef.current) return;

    setToast(payload);
    toastRef.current = payload;
    setIsClosing(false);
    isClosingRef.current = false;
    isMouseInsideRef.current = false;
    setContextMenu(null);
    contextMenuRef.current = null;

    let isClipPinned = false;
    if (payload.clip_uuid) {
      try {
        const clip = await invoke<any>('get_clip', { clipId: payload.clip_uuid });
        if (clip) {
          isClipPinned = clip.is_pinned;
          setIsPinned(isClipPinned);
        }
      } catch (err) {
        console.error(err);
      }
    } else {
      setIsPinned(false);
    }

    if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);

    const duration = freshSettings?.toast_duration || settings?.toast_duration || 3000;

    requestAnimationFrame(() => {
      const bar = document.getElementById('toast-progress-bar');
      if (bar) {
        bar.style.animation = 'none';
        void bar.offsetWidth;
        if (isClipPinned) {
          bar.style.transition = 'none';
          bar.style.transform = 'scaleX(1)';
        } else {
          bar.style.animation = `toast-shrink ${duration}ms linear forwards`;
          bar.style.transition = 'none';
          bar.style.transform = '';
          bar.style.animationPlayState = 'running';
        }
      }
    });

    if (!isClipPinned) {
      hideTimeoutRef.current = setTimeout(() => {
        closeToast();
      }, duration);
    }
  };

  const handleMouseEnter = () => {
    isMouseInsideRef.current = true;
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }
    const bar = document.getElementById('toast-progress-bar');
    if (bar) {
      const duration = settings?.toast_duration || 3000;
      const refillDuration = duration / 3;
      bar.style.animation = 'none';
      bar.style.transition = `transform ${refillDuration}ms linear`;
      bar.style.transform = 'scaleX(1)';
    }
  };

  const handleMouseLeave = () => {
    isMouseInsideRef.current = false;
    if (!contextMenu) {
      startCloseTimer();
    }
  };

  const closeContextMenu = async () => {
    const hadMenu = contextMenuRef.current !== null;
    setContextMenu(null);
    contextMenuRef.current = null;

    if (!toastRef.current) {
      invoke('hide_toast').catch(console.error);
      return;
    }
    if (hadMenu) {
      await invoke('set_toast_position', {
        width: normalWidthRef.current + TOAST_BLEED * 2,
        height: normalHeightRef.current,
      }).catch(console.error);
    }

    if (!isMouseInsideRef.current && !isPinnedRef.current && !isClosingRef.current) {
      const bar = document.getElementById('toast-progress-bar');
      if (bar) {
        bar.style.animationPlayState = 'running';
      }
      startCloseTimer();
    }
  };

  // Latest-value ref: the mount subscription registers once but must call the
  // current toast handlers.
  const toastActionsRef = useRef({ closeContextMenu, handleToastUpdate, startCloseTimer });
  toastActionsRef.current = { closeContextMenu, handleToastUpdate, startCloseTimer };

  useEffect(() => {
    document.documentElement.classList.add('toast-window');

    const preventDefaultMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    window.addEventListener('contextmenu', preventDefaultMenu);

    getVersion().then(setVersion).catch(console.error);
    invoke<Settings>('get_settings').then(setSettings).catch(console.error);

    const unlisten = listen<ToastPayload>('update-toast', (event) => {
      void toastActionsRef.current.handleToastUpdate(event.payload);
    });

    // Re-theme the toast live when settings change from another window
    const unlistenSettings = listen<Settings>('settings-changed', (event) => {
      setSettings(event.payload);
    });

    // Re-evaluate "system" theme live when the OS dark/light preference flips
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onOsTheme = () => setSettings((s) => (s ? { ...s } : s));
    media.addEventListener('change', onOsTheme);

    const win = getCurrentWindow();
    const unlistenFocus = win.onFocusChanged(({ payload: focused }) => {
      if (!focused) {
        if (focusBlurTimerRef.current) {
          clearTimeout(focusBlurTimerRef.current);
        }
        focusBlurTimerRef.current = window.setTimeout(() => {
          focusBlurTimerRef.current = null;
          if (contextMenuRef.current) {
            void toastActionsRef.current.closeContextMenu();
          } else if (toastRef.current && isMouseInsideRef.current && !isPinnedRef.current) {
            isMouseInsideRef.current = false;
            toastActionsRef.current.startCloseTimer();
          } else if (!toastRef.current && hasShownToastRef.current && !isClosingRef.current) {
            invoke('hide_toast').catch(console.error);
          }
        }, 80);
      }
    });

    // Notify backend that toast window is ready, and request any pending toast payload
    invoke<ToastPayload | null>('toast_ready', {
      width: window.innerWidth,
      height: window.innerHeight,
    })
      .then((pending) => {
        if (pending) {
          void toastActionsRef.current.handleToastUpdate(pending);
        }
      })
      .catch(console.error);

    return () => {
      unlisten.then((f) => f());
      unlistenSettings.then((f) => f());
      unlistenFocus.then((f) => f());
      media.removeEventListener('change', onOsTheme);
      window.removeEventListener('contextmenu', preventDefaultMenu);
      if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
      if (closeAnimTimerRef.current) clearTimeout(closeAnimTimerRef.current);
      if (focusBlurTimerRef.current) clearTimeout(focusBlurTimerRef.current);
    };
  }, []);

  if (!toast) return null;

  const hasImagePreview = toast.clip_type === 'image' && toast.image_preview;
  const isWelcome = toast.clip_type === 'welcome';
  const title = getClipTitle(toast.clip_type, toast.toast_type, t);
  const themeId = resolveToastTheme(settings);
  // Cyan-leaning half of the CyberGems ramp: keeps the suite palette while staying
  // distinguishable from CyberSnap's toast, which owns the purple->magenta half.
  const gradient =
    toast.toast_type === 'duplicate'
      ? themeId === 'light'
        ? 'linear-gradient(90deg, #D97706, #EA580C, #0B6A84)'
        : 'linear-gradient(90deg, #F6C453, #FF9F43, #00C2C7)'
      : 'linear-gradient(90deg, #00F2FF, #00A8FF, #7A00FF)';
  const tv = toastThemeVars(themeId, gradient);

  const containerClasses = tv.container;

  const clickAction = settings?.toast_click_action || 'close';
  const isClickable = clickAction !== 'none';

  const handleToastClick = () => {
    if (toast?.toast_type === 'update') {
      invoke('open_about').catch(console.error);
      closeToast();
      return;
    }
    if (clickAction === 'none') {
      return;
    }
    if (clickAction === 'close') {
      closeToast();
      return;
    }
    if (clickAction === 'open' && toast && toast.clip_uuid) {
      invoke('click_toast', { clipUuid: toast.clip_uuid }).catch(console.error);
      return;
    }
    if (clickAction === 'system_viewer' && toast && toast.clip_uuid) {
      const isImage = toast.clip_type === 'image';
      const isText = toast.clip_type && ['text', 'code', 'rtf', 'url'].includes(toast.clip_type);
      if (isImage || isText) {
        invoke<any>('get_clip', { clipId: toast.clip_uuid })
          .then(async (clip) => {
            if (isImage) {
              await invoke('open_with', {
                appPath: '',
                filePath: clip.image_path || '',
              });
            } else {
              await invoke('open_text_in_system_viewer', {
                text: clip.content || '',
              });
            }
            closeToast();
          })
          .catch(console.error);
      } else {
        closeToast();
      }
      return;
    }
    if (clickAction === 'toggle_pin' && toast && toast.clip_uuid) {
      invoke<boolean>('toggle_clip_pin', { uuid: toast.clip_uuid })
        .then((newPinnedState) => {
          setIsPinned(newPinnedState);
          if (newPinnedState) {
            if (hideTimeoutRef.current) {
              clearTimeout(hideTimeoutRef.current);
              hideTimeoutRef.current = null;
            }
            const bar = document.getElementById('toast-progress-bar');
            if (bar) {
              bar.style.animation = 'none';
              bar.style.transition = 'none';
              bar.style.transform = 'scaleX(1)';
            }
          } else {
            startCloseTimer();
          }
        })
        .catch(console.error);
      return;
    }
  };

  const handleContextMenu = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }
    const bar = document.getElementById('toast-progress-bar');
    if (bar) {
      bar.style.animationPlayState = 'paused';
    }

    const isBottomEdge = settings?.toast_position?.startsWith('bottom-') ?? true;
    const hasAiActions = Boolean(
      toast?.clip_uuid && toast.clip_type !== 'image' && toast.clip_type !== 'file'
    );
    const menuHeight = hasAiActions ? 420 : 260;

    // Keep the toast non-activating so menu interactions never steal foreground focus.
    await invoke('set_toast_position', {
      width: normalWidthRef.current + TOAST_BLEED * 2,
      height: normalHeightRef.current + menuHeight,
    }).catch(console.error);

    const adjustedY = e.clientY + (isBottomEdge ? menuHeight : 0);
    setContextMenu({ x: e.clientX, y: adjustedY });
  };

  const isTopEdge = settings?.toast_position?.startsWith('top-') ?? false;
  const isCentered =
    settings?.toast_position === 'top-center' || settings?.toast_position === 'bottom-center';
  const originClass = isCentered ? 'origin-center' : 'origin-left';

  const isBottomEdge = settings?.toast_position?.startsWith('bottom-') ?? !isTopEdge;
  const alignmentClass = isBottomEdge ? 'items-end' : isTopEdge ? 'items-start' : 'items-center';

  const contextMenuOptions = [];
  const aiLabel = (custom: string | undefined, englishDefault: string, key: string) =>
    custom && custom.trim() && custom.trim() !== englishDefault ? custom.trim() : t(key);

  if (toast.clip_uuid) {
    contextMenuOptions.push({
      label: isPinned ? t('contextMenu.unpin') : t('contextMenu.pin'),
      icon: <Pin className="h-3.5 w-3.5" />,
      onClick: () => {
        invoke<boolean>('toggle_clip_pin', { uuid: toast.clip_uuid })
          .then((newPinnedState) => {
            setIsPinned(newPinnedState);
            if (newPinnedState) {
              if (hideTimeoutRef.current) {
                clearTimeout(hideTimeoutRef.current);
                hideTimeoutRef.current = null;
              }
              const bar = document.getElementById('toast-progress-bar');
              if (bar) {
                bar.style.animation = 'none';
                bar.style.transition = 'none';
                bar.style.transform = 'scaleX(1)';
              }
            } else {
              startCloseTimer();
            }
          })
          .catch(console.error);
      },
    });

    const isImage = toast.clip_type === 'image';
    const isText = toast.clip_type && ['text', 'code', 'rtf', 'url'].includes(toast.clip_type);

    if (isImage || isText) {
      contextMenuOptions.push({
        label: t('contextMenu.openInSystemViewer'),
        icon: <ExternalLink className="h-3.5 w-3.5" />,
        onClick: async () => {
          try {
            const clip = await invoke<any>('get_clip', { clipId: toast.clip_uuid });
            if (isImage) {
              await invoke('open_with', {
                appPath: '',
                filePath: clip.image_path || '',
              });
            } else {
              await invoke('open_text_in_system_viewer', {
                text: clip.content || '',
              });
            }
          } catch (err) {
            console.error('Failed to open system viewer:', err);
          }
        },
      });
    }

    if (toast.clip_type !== 'image') {
      contextMenuOptions.push({
        label: toast.clip_type
          ? t('contextMenu.editType', {
              type: t(`clipType.${toast.clip_type}`, { defaultValue: t('clipType.text') }),
            })
          : t('contextMenu.edit'),
        icon: <Pencil className="h-3.5 w-3.5" />,
        onClick: () => {
          emit('edit-clip', toast.clip_uuid).catch(console.error);
          closeToast();
        },
      });
    }

    if (toast.clip_type !== 'image' && toast.clip_type !== 'file') {
      contextMenuOptions.push({
        label: t('contextMenu.aiActions'),
        icon: <Sparkles className="h-3.5 w-3.5" />,
        subMenu: [
          {
            label: aiLabel(settings?.ai_title_summarize, 'Summarize', 'contextMenu.summarize'),
            icon: <AlignLeft className="h-3.5 w-3.5" />,
            onClick: () => {
              emit('ai-action-from-toast', {
                clipId: toast.clip_uuid,
                action: 'summarize',
                title: t('ai.summary'),
              }).catch(console.error);
              closeToast();
            },
          },
          {
            label: aiLabel(settings?.ai_title_translate, 'Translate', 'contextMenu.translate'),
            icon: <Languages className="h-3.5 w-3.5" />,
            onClick: () => {
              emit('ai-action-from-toast', {
                clipId: toast.clip_uuid,
                action: 'translate',
                title: t('ai.translation'),
              }).catch(console.error);
              closeToast();
            },
          },
          {
            label: aiLabel(
              settings?.ai_title_explain_code,
              'Explain Code',
              'contextMenu.explainCode'
            ),
            icon: <Code2 className="h-3.5 w-3.5" />,
            onClick: () => {
              emit('ai-action-from-toast', {
                clipId: toast.clip_uuid,
                action: 'explain_code',
                title: t('ai.codeExplanation'),
              }).catch(console.error);
              closeToast();
            },
          },
          {
            label: aiLabel(settings?.ai_title_fix_grammar, 'Fix Grammar', 'contextMenu.fixGrammar'),
            icon: <CheckSquare className="h-3.5 w-3.5" />,
            onClick: () => {
              emit('ai-action-from-toast', {
                clipId: toast.clip_uuid,
                action: 'fix_grammar',
                title: t('ai.grammarCheck'),
              }).catch(console.error);
              closeToast();
            },
          },
        ],
      });
    }

    contextMenuOptions.push({
      label: t('contextMenu.openWindow'),
      icon: <Maximize2 className="h-3.5 w-3.5" />,
      onClick: () => {
        invoke('click_toast', { clipUuid: toast.clip_uuid }).catch(console.error);
      },
    });
  }

  contextMenuOptions.push({
    label: t('contextMenu.closeToast'),
    icon: <X className="h-3.5 w-3.5" />,
    onClick: () => {
      closeToast();
    },
  });

  return (
    <>
      <div
        onContextMenu={(e) => e.preventDefault()}
        className={`pointer-events-none flex h-full w-full px-2 py-1.5 ${alignmentClass}`}
      >
        <div
          ref={toastCardRef}
          onClick={handleToastClick}
          onContextMenu={handleContextMenu}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          className={`pointer-events-auto relative w-full select-none overflow-hidden rounded-xl transition-all duration-300 ${containerClasses} ${isClickable ? 'cursor-pointer' : 'cursor-default'} ${isClosing ? 'translate-y-2 scale-95 opacity-0' : 'translate-y-0 scale-100 opacity-100'}`}
          data-tauri-drag-region
        >
          {isWelcome ? (
            <div className="flex h-full w-full select-none items-center px-3.5 py-2.5">
              {/* CyberSnap-like layout with the app logo on the left */}
              <div className="mr-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 p-1">
                <img src="/logo.png" alt="CyberPaste Logo" className="h-8 w-8 object-contain" />
              </div>

              <div className="flex min-w-0 flex-1 flex-col justify-center pr-6">
                <h4
                  className={`truncate text-[12.75px] font-semibold leading-tight ${tv.title}`}
                  style={{ fontFamily: "'Segoe UI Variable Text', -apple-system, sans-serif" }}
                >
                  {getWelcomeTitle(t, version)}
                </h4>
                <p
                  className={`mt-0.5 text-[11.5px] font-normal leading-normal ${tv.body}`}
                  style={{
                    fontFamily: "'Segoe UI Variable Text', -apple-system, sans-serif",
                    opacity: 0.72,
                  }}
                >
                  {displayMessage}
                </p>
              </div>

              <div className="absolute right-2 top-2 flex items-center gap-0.5">
                <Tooltip label={t('toasts.configureNotifications')} placement="bottom">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      openNotificationSettings();
                    }}
                    className={`flex h-5 w-5 items-center justify-center rounded-md p-0 transition-colors ${tv.closeBtn}`}
                    aria-label={t('toasts.configureNotifications')}
                  >
                    <SettingsIcon className="h-3 w-3" />
                  </button>
                </Tooltip>
                <Tooltip label={t('toasts.tooltipClose')} placement="bottom">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      closeToast();
                    }}
                    className={`flex h-5 w-5 items-center justify-center rounded-md p-0 transition-colors ${tv.closeBtn}`}
                    aria-label={t('toasts.tooltipClose')}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </Tooltip>
              </div>
            </div>
          ) : (
            <div className="flex flex-col p-2.5 pb-3">
              {/* Header Row: Source Program info or general Title */}
              {toast.source_app ? (
                <div
                  className={`mb-2 flex min-w-0 items-center gap-1.5 border-b pb-1.5 pr-12 text-xs font-semibold ${tv.headerBorder} ${tv.headerText}`}
                >
                  <div className="flex shrink-0 items-center">
                    {getHeaderClipIcon(
                      toast.clip_type,
                      toast.toast_type,
                      tv.iconColor,
                      themeId === 'light'
                    )}
                  </div>
                  <span className="truncate text-[11px] font-medium">{title}</span>
                  <span className="shrink-0 px-0.5 text-[10px] font-normal lowercase text-neutral-500">
                    {t('toasts.fromApp')}
                  </span>
                  {toast.source_icon ? (
                    <img
                      src={`data:image/png;base64,${toast.source_icon}`}
                      alt=""
                      className="h-3.5 w-3.5 shrink-0 rounded-sm object-contain"
                      onError={(e) => {
                        (e.target as HTMLElement).style.display = 'none';
                      }}
                    />
                  ) : null}
                  <span
                    className={`min-w-0 max-w-[220px] truncate text-[11px] ${tv.sourceAppText}`}
                  >
                    {toast.source_app}
                  </span>
                </div>
              ) : (
                <div className="mb-2 flex items-center gap-1.5 pr-12">
                  <div className="flex shrink-0 items-center">
                    {getHeaderClipIcon(
                      toast.clip_type,
                      toast.toast_type,
                      tv.iconColor,
                      themeId === 'light'
                    )}
                  </div>
                  <h4 className={`truncate text-sm font-semibold ${tv.title}`}>{title}</h4>
                </div>
              )}

              {/* Content Row: Preview & Details */}
              {toast.toast_type === 'duplicate' && (
                <p
                  className={`mb-1.5 text-[9.5px] font-semibold ${themeId === 'light' ? 'text-amber-800' : 'text-amber-300'}`}
                >
                  {toast.source_app || toast.clip_type
                    ? t('toasts.duplicateInHistory')
                    : t('toasts.duplicateInFolder')}
                </p>
              )}
              {hasImagePreview ? (
                <div className="flex w-full justify-center">
                  <img
                    src={`data:image/png;base64,${toast.image_preview}`}
                    alt=""
                    className={`max-h-12 max-w-[180px] rounded-md border object-contain shadow-md transition-transform duration-200 hover:scale-105 ${tv.imageBorder}`}
                  />
                </div>
              ) : (
                <div className="w-full min-w-0">
                  {toast.source_app
                    ? // When we have a source app, the message is the actual copied content.
                      // We style it as a preview card to separate it clearly from the header info.
                      displayMessage && (
                        <div
                          className={`line-clamp-2 whitespace-pre-wrap break-all rounded-lg border px-2.5 py-1.5 font-mono text-xs ${tv.previewBg} ${tv.previewBorder} ${tv.body}`}
                        >
                          {displayMessage}
                        </div>
                      )
                    : // When there is no source app, just render the message normally (e.g. system notification)
                      displayMessage && (
                        <p
                          className={`mt-0.5 break-words text-sm font-medium leading-snug ${tv.body}`}
                        >
                          {displayMessage}
                        </p>
                      )}
                </div>
              )}

              <div className="absolute right-2.5 top-2.5 flex items-center gap-0.5">
                <Tooltip label={t('toasts.configureNotifications')} placement="bottom">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      openNotificationSettings();
                    }}
                    className={`flex h-5 w-5 items-center justify-center rounded-md p-0 transition-colors ${tv.closeBtn}`}
                    aria-label={t('toasts.configureNotifications')}
                  >
                    <SettingsIcon className="h-3 w-3" />
                  </button>
                </Tooltip>
                <Tooltip label={t('toasts.tooltipClose')} placement="bottom">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      closeToast();
                    }}
                    className={`flex h-5 w-5 items-center justify-center rounded-md p-0 transition-colors ${tv.closeBtn}`}
                    aria-label={t('toasts.tooltipClose')}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </Tooltip>
              </div>
            </div>
          )}

          {/* Progress Bar */}
          <div
            className={`absolute ${isTopEdge ? 'top-0' : 'bottom-0'} left-0 h-[3px] w-full ${tv.track}`}
          >
            <div
              id="toast-progress-bar"
              className={`h-full w-full ${originClass}`}
              style={{
                background: tv.progressColor,
              }}
            />
          </div>
        </div>
      </div>
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          options={contextMenuOptions}
          subMenuPlacement="below"
          onClose={closeContextMenu}
        />
      )}
    </>
  );
}
