export const QUIET_HOURS_TIME_OPTIONS = Array.from({ length: 48 }, (_, index) => {
  const minutes = index * 30;
  const value = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(
    minutes % 60
  ).padStart(2, '0')}`;
  return { value, label: value };
});

export const CLIPBOARD_TEXT_LIMIT_OPTIONS_MB = [1, 5, 10, 25, 50, 100];
export const DEFAULT_CLIPBOARD_TEXT_LIMIT_BYTES = 5 * 1024 * 1024;
export const CLIPBOARD_IMAGE_LIMIT_OPTIONS_MB = [10, 25, 50, 100];
export const DEFAULT_CLIPBOARD_IMAGE_LIMIT_BYTES = 25 * 1024 * 1024;
export const STORAGE_QUOTA_OPTIONS_GB = [1, 2, 5, 10, 25, 50, 100];
export const DEFAULT_STORAGE_QUOTA_BYTES = 10 * 1024 * 1024 * 1024;
export const AUTO_DELETE_DAYS_OPTIONS = [
  { value: '0', labelKey: 'settings.autoDeleteNever' },
  { value: '1', labelKey: 'settings.autoDelete1Day' },
  { value: '3', labelKey: 'settings.autoDelete3Days' },
  { value: '7', labelKey: 'settings.autoDelete7Days' },
  { value: '14', labelKey: 'settings.autoDelete14Days' },
  { value: '30', labelKey: 'settings.autoDelete30Days' },
  { value: '90', labelKey: 'settings.autoDelete90Days' },
  { value: '180', labelKey: 'settings.autoDelete180Days' },
  { value: '365', labelKey: 'settings.autoDelete365Days' },
];
