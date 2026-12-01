/**
 * Stable error codes returned by the Rust backend.
 *
 * The renderer must branch on these instead of matching English or Spanish
 * text: the message a user sees is a translated toast, so sniffing the wording
 * broke whenever a backend string changed.
 */
export const DUPLICATE_CLIP_ERROR = 'duplicate_clip_in_folder';

/** Stable token for "the user cancelled the save dialog". */
export const EXPORT_CANCELLED_ERROR = 'export_cancelled';

/** Stable token for "the user cancelled the open dialog". */
export const IMPORT_CANCELLED_ERROR = 'import_cancelled';

/** Stable token for "an automatic backup is already running". */
export const BACKUP_IN_PROGRESS_ERROR = 'backup_already_in_progress';

/** True when the backend rejected a clip because it already exists in the folder. */
export function isDuplicateClipError(error: unknown): boolean {
  return typeof error === 'string' && error === DUPLICATE_CLIP_ERROR;
}

/** True when the user cancelled an import dialog. */
export function isImportCancelled(error: unknown): boolean {
  return typeof error === 'string' && error === IMPORT_CANCELLED_ERROR;
}

/** True when an automatic backup is already running. */
export function isBackupInProgress(error: unknown): boolean {
  return typeof error === 'string' && error === BACKUP_IN_PROGRESS_ERROR;
}
