import { formatNumber } from './numberFormat';

/**
 * Format a byte count with the active locale's separators and a binary unit
 * (B, KB, MB). Returns an empty string for zero or invalid values.
 */
export function formatBytes(bytes: number, locale?: string): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${formatNumber(bytes, locale)} B`;
  if (bytes < 1024 * 1024) {
    return `${formatNumber(Number((bytes / 1024).toFixed(1)), locale)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${formatNumber(Number((bytes / (1024 * 1024)).toFixed(1)), locale)} MB`;
  }
  return `${formatNumber(Number((bytes / (1024 * 1024 * 1024)).toFixed(2)), locale)} GB`;
}
