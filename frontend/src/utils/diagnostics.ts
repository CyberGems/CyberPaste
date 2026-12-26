import { getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import type { TFunction } from 'i18next';
import type { Settings } from '../types';
import { IS_PORTABLE_BUILD } from './build';

/** Builds the same diagnostic report used by the About window and Help menus. */
export function formatDiagnosticInfo(
  t: TFunction,
  settings: Pick<Settings, 'language' | 'theme'> | null,
  version: string
): string {
  return t('settings.aboutDiagnosticInfo', {
    version: version || 'unknown',
    platform: navigator.platform || 'unknown',
    userAgent: navigator.userAgent,
    language: settings?.language || 'system',
    theme: settings?.theme || 'unknown',
    portable: IS_PORTABLE_BUILD ? t('common.yes') : t('common.no'),
    dpr: window.devicePixelRatio,
  });
}

/** Copies the diagnostic report through the native clipboard command. */
export async function copyDiagnosticInfo(
  t: TFunction,
  settings: Pick<Settings, 'language' | 'theme'> | null,
  version?: string
): Promise<void> {
  const appVersion = version || (await getVersion().catch(() => 'unknown'));
  const diagnosticInfo = formatDiagnosticInfo(t, settings, appVersion);
  await invoke('write_clipboard_text', { text: diagnosticInfo });
}
