/**
 * Format a number with the active locale's grouping separators
 * (1,234 in English, 1.234 in Spanish, 1 234 in French).
 */
export function formatNumber(value: number, locale?: string): string {
  try {
    return new Intl.NumberFormat(locale || undefined).format(value);
  } catch {
    return new Intl.NumberFormat().format(value);
  }
}
