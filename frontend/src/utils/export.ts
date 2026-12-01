import { invoke } from '@tauri-apps/api/core';
import { EXPORT_CANCELLED_ERROR } from './errors';

/**
 * Filter labels shown inside the native save dialogs.
 *
 * Windows renders them, so the backend cannot translate them: the renderer
 * passes the already-translated strings with each call.
 */
export interface ExportFilterLabels {
  allFiles: string;
  png: string;
  text: string;
  html: string;
  rtf: string;
  textFile: string;
}

/** Filter labels from the active catalog. */
export function exportFilterLabels(
  t: (key: string, options?: Record<string, unknown>) => string
): ExportFilterLabels {
  return {
    allFiles: t('export.filters.allFiles'),
    png: t('export.filters.png'),
    text: t('export.filters.text'),
    html: t('export.filters.html'),
    rtf: t('export.filters.rtf'),
    textFile: t('export.filters.textFile'),
  };
}

export async function exportClip(
  clipId: string,
  dialogTitle: string,
  filters: ExportFilterLabels,
  suggestedFileName?: string
): Promise<string> {
  return invoke<string>('export_clip', {
    clipId,
    dialogTitle,
    suggestedFileName: suggestedFileName ?? null,
    filterAllFiles: filters.allFiles,
    filterPng: filters.png,
    filterText: filters.text,
  });
}

export async function saveTextToFile(
  content: string,
  dialogTitle: string,
  suggestedFileName: string,
  filters: ExportFilterLabels
): Promise<string> {
  return invoke<string>('save_text_to_file', {
    content,
    dialogTitle,
    suggestedFileName,
    filterHtml: filters.html,
    filterRtf: filters.rtf,
    filterText: filters.textFile,
  });
}

export function isExportCancelled(error: unknown): boolean {
  return typeof error === 'string' && error === EXPORT_CANCELLED_ERROR;
}
