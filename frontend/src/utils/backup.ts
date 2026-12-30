/**
 * Localized date and time for an automatic backup's filename timestamp.
 * The backend returns a naive local timestamp, which `Date` parses as local.
 */
export function formatBackupDate(createdAt: string, locale?: string): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return createdAt;
  return new Intl.DateTimeFormat(locale || undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}
