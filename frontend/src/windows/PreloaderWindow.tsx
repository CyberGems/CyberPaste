import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useTranslation } from 'react-i18next';
import { Image as ImageIcon, Info, Settings as SettingsIcon } from 'lucide-react';
import { BrandIcon } from '../components/BrandIcon';
import i18n from '../i18n/config';
import { resolveLanguage, useLanguage } from '../hooks/useLanguage';
import { applyThemeToDocument, useTheme } from '../hooks/useTheme';

export type PreloaderTarget = 'main' | 'settings' | 'about' | 'image_viewer';

export interface PreloaderParams {
  target: PreloaderTarget;
  theme: string;
  tint: string;
  language: string;
  version: string;
}

export interface PreloaderUpdate extends PreloaderParams {
  generation: number;
}

const TARGETS: readonly PreloaderTarget[] = ['main', 'settings', 'about', 'image_viewer'];

function normalizeTarget(value: string | null): PreloaderTarget {
  return TARGETS.includes(value as PreloaderTarget) ? (value as PreloaderTarget) : 'settings';
}

export function readPreloaderParams(): PreloaderParams {
  const query = new URLSearchParams(window.location.search);
  return {
    target: normalizeTarget(query.get('target')),
    theme: query.get('theme') || 'cyberpaste',
    tint: query.get('tint') || 'cyan',
    language: query.get('lang') || 'auto',
    version: query.get('version') || '',
  };
}

const TARGET_ICONS = {
  settings: SettingsIcon,
  about: Info,
  image_viewer: ImageIcon,
};

function paramsFromUpdate(payload: PreloaderUpdate): PreloaderParams {
  return {
    target: normalizeTarget(payload.target),
    theme: payload.theme || 'cyberpaste',
    tint: payload.tint || 'cyan',
    language: payload.language || 'auto',
    version: payload.version || '',
  };
}

export function PreloaderWindow({ initial }: { initial: PreloaderParams }) {
  const [params, setParams] = useState(initial);
  const { t } = useTranslation();

  useLanguage(params.language);
  useTheme(params.theme, params.tint);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    const applyUpdate = async (payload: PreloaderUpdate) => {
      const next = paramsFromUpdate(payload);
      // Apply the theme and language before the window is revealed so the
      // card never flashes the previous face or wording.
      applyThemeToDocument(next.theme, next.tint);
      const language = resolveLanguage(next.language);
      document.documentElement.lang = language;
      if (i18n.language !== language) {
        await i18n.changeLanguage(language).catch(console.error);
      }
      flushSync(() => setParams(next));
      invoke('window_preloader_ready', { generation: payload.generation }).catch(console.error);
    };
    listen<PreloaderUpdate>('preloader-update', (event) => {
      void applyUpdate(event.payload);
    })
      .then((stop) => {
        if (disposed) {
          stop();
          return;
        }
        unlisten = stop;
        // Tell Rust the listener is live so a warm window can receive its
        // pending update and be revealed right away.
        invoke('window_preloader_mounted').catch(console.error);
      })
      .catch(console.error);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const TargetIcon = params.target === 'main' ? null : TARGET_ICONS[params.target];
  const windowName =
    params.target === 'main'
      ? t('preloader.windowMain')
      : params.target === 'about'
        ? t('preloader.windowAbout')
        : params.target === 'image_viewer'
          ? t('preloader.windowViewer')
          : t('preloader.windowSettings');
  const title = t('preloader.starting', { window: windowName });
  const body = t('preloader.preparing');

  return (
    <div className="h-screen w-screen bg-transparent">
      <div
        role="status"
        aria-busy="true"
        className="relative flex h-full w-full flex-col overflow-hidden rounded-[14px] border p-5 pb-[26px]"
        style={{
          backgroundColor: 'hsl(var(--card) / 0.98)',
          borderColor: 'hsl(var(--border))',
        }}
      >
        <div className="flex items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center text-primary">
            {TargetIcon ? (
              <TargetIcon size={38} strokeWidth={1.4} aria-hidden="true" />
            ) : (
              <BrandIcon className="h-10 w-10" />
            )}
          </div>
          <div className="min-w-0 pt-0.5">
            <div className="truncate text-[15px] font-semibold leading-tight text-foreground">
              {title}
            </div>
            <div className="mt-1 text-xs leading-snug text-muted-foreground">{body}</div>
          </div>
        </div>

        <div className="flex-1" />

        <div
          className="relative h-1 w-full overflow-hidden rounded-full"
          style={{ backgroundColor: 'hsl(var(--primary) / 0.16)' }}
        >
          <div
            className="window-preloader-bar absolute bottom-0 left-0 top-0 w-[32%] rounded-full"
            style={{ backgroundColor: 'hsl(var(--primary) / 0.86)' }}
          />
        </div>

        <div className="mt-4 flex items-center justify-center gap-1.5">
          <BrandIcon className="h-3.5 w-3.5 shrink-0 opacity-85" />
          <span className="brand-wordmark" style={{ fontSize: 12 }}>
            <span className="brand-wordmark__prefix">Cyber</span>
            <span className="brand-wordmark__suffix">Paste</span>
          </span>
          {params.version ? (
            <span className="text-[11px] font-medium text-muted-foreground">v{params.version}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
