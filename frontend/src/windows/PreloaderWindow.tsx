import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { useTranslation } from 'react-i18next';
import { Image as ImageIcon, Info, Settings as SettingsIcon } from 'lucide-react';
import { BrandIcon } from '../components/BrandIcon';
import { useLanguage } from '../hooks/useLanguage';
import { useTheme } from '../hooks/useTheme';

export type PreloaderTarget = 'settings' | 'about' | 'image_viewer';

export interface PreloaderParams {
  target: PreloaderTarget;
  theme: string;
  tint: string;
  language: string;
  version: string;
}

const TARGETS: readonly PreloaderTarget[] = ['settings', 'about', 'image_viewer'];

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

export function PreloaderWindow({ initial }: { initial: PreloaderParams }) {
  const [params, setParams] = useState(initial);
  const { t } = useTranslation();

  useLanguage(params.language);
  useTheme(params.theme, params.tint);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    listen<PreloaderParams>('preloader-update', (event) => {
      setParams({
        target: normalizeTarget(event.payload.target),
        theme: event.payload.theme || 'cyberpaste',
        tint: event.payload.tint || 'cyan',
        language: event.payload.language || 'auto',
        version: event.payload.version || '',
      });
    })
      .then((stop) => {
        if (disposed) {
          stop();
          return;
        }
        unlisten = stop;
      })
      .catch(console.error);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const Icon = TARGET_ICONS[params.target];
  const windowName =
    params.target === 'about'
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
            <Icon size={38} strokeWidth={1.4} aria-hidden="true" />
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
