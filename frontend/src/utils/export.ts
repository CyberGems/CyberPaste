import { invoke } from '@tauri-apps/api/core';
import { EXPORT_CANCELLED_ERROR } from './errors';

export async function exportClip(
  clipId: string,
  dialogTitle: string,
  suggestedFileName?: string
): Promise<string> {
  return invoke<string>('export_clip', {
    clipId,
    dialogTitle,
    suggestedFileName: suggestedFileName ?? null,
  });
}

export async function saveTextToFile(
  content: string,
  dialogTitle: string,
  suggestedFileName: string
): Promise<string> {
  return invoke<string>('save_text_to_file', {
    content,
    dialogTitle,
    suggestedFileName,
  });
}

export function isExportCancelled(error: unknown): boolean {
  return typeof error === 'string' && error === EXPORT_CANCELLED_ERROR;
}
