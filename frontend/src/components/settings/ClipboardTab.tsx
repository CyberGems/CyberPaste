import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { Select } from '../ui/Select';
import { Switch } from '../ui/Switch';
import {
  AUTO_DELETE_DAYS_OPTIONS,
  CLIPBOARD_IMAGE_LIMIT_OPTIONS_MB,
  CLIPBOARD_TEXT_LIMIT_OPTIONS_MB,
  DEFAULT_CLIPBOARD_IMAGE_LIMIT_BYTES,
  DEFAULT_CLIPBOARD_TEXT_LIMIT_BYTES,
  DEFAULT_STORAGE_QUOTA_BYTES,
  STORAGE_QUOTA_OPTIONS_GB,
} from './constants';
import { SettingsCard, SettingsRow, SettingsSection } from './SettingsPrimitives';
import { useSettingsTabs } from './SettingsTabsContext';

export function ClipboardTab() {
  const { settings, updateSetting, updateSettings, isPaused, handleTogglePause } =
    useSettingsTabs();
  const { t } = useTranslation();
  return (
    <>
      {/* Limits & Storage */}
      <section className="space-y-4">
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
            {t('settings.clipboardLimitsSection', {})}
          </h3>
          <p className="mt-1 text-[11.5px] text-muted-foreground">
            {t('settings.clipboardLimitsSectionDesc')}
          </p>
        </div>
        <div className="space-y-4 rounded-xl border border-border bg-card p-4">
          {/* History limit slider */}
          <div className="space-y-3">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.historyLimit')}</span>
              <p className="text-xs text-muted-foreground">{t('settings.historyLimitDesc')}</p>
            </label>
            <div className="flex items-center gap-4 rounded-xl border border-border/40 bg-accent/10 p-3">
              <input
                type="range"
                min="50"
                max="1000"
                step="50"
                aria-label={t('settings.historyLimit')}
                value={settings.max_items || 300}
                onChange={(e) => updateSetting('max_items', parseInt(e.target.value))}
                className="h-1.5 flex-1 cursor-pointer appearance-none rounded-lg bg-accent accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <span className="min-w-[3rem] rounded-lg border border-primary/20 bg-primary/10 px-2 py-1 text-center font-mono text-sm font-bold text-primary shadow-sm">
                {settings.max_items || 300}
              </span>
            </div>
          </div>
          {/* Auto delete */}
          <div className="flex flex-col gap-3 rounded-[4px] border border-border bg-secondary p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 pr-4">
              <span className="text-[13px] font-medium">{t('settings.autoDeleteHistory')}</span>
              <p className="mt-1 text-[11.5px] text-muted-foreground">
                {t('settings.autoDeleteHistoryDesc')}
              </p>
            </div>
            <div className="w-full flex-shrink-0 sm:w-[180px]">
              <Select
                aria-label={t('settings.autoDeleteHistory')}
                value={String(settings.auto_delete_days ?? 0)}
                onChange={(value) => updateSetting('auto_delete_days', parseInt(value, 10))}
                options={(() => {
                  const currentValStr = String(settings.auto_delete_days ?? 0);
                  const baseOptions = AUTO_DELETE_DAYS_OPTIONS.map((opt) => ({
                    value: opt.value,
                    label: t(opt.labelKey),
                  }));
                  if (AUTO_DELETE_DAYS_OPTIONS.some((o) => o.value === currentValStr)) {
                    return baseOptions;
                  }
                  return [
                    ...baseOptions,
                    {
                      value: currentValStr,
                      label: t('settings.autoDeleteCustomDays', {
                        days: settings.auto_delete_days,
                      }),
                    },
                  ];
                })()}
              />
            </div>
          </div>
          {/* Text limit */}
          <div className="space-y-3">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.clipboardTextLimit')}</span>
              <p className="text-xs text-muted-foreground">
                {t('settings.clipboardTextLimitDesc')}
              </p>
            </label>
            <Select
              aria-label={t('settings.clipboardTextLimit')}
              value={String(
                Math.round(
                  (settings.max_clipboard_text_bytes ?? DEFAULT_CLIPBOARD_TEXT_LIMIT_BYTES) /
                    (1024 * 1024)
                )
              )}
              onChange={(value) =>
                updateSetting('max_clipboard_text_bytes', parseInt(value, 10) * 1024 * 1024)
              }
              options={CLIPBOARD_TEXT_LIMIT_OPTIONS_MB.map((size) => ({
                value: String(size),
                label: t('settings.clipboardTextLimitOption', { size }),
              }))}
              className="sm:max-w-[180px]"
            />
          </div>
          {/* Image limit */}
          <div className="space-y-3">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.clipboardImageLimit')}</span>
              <p className="text-xs text-muted-foreground">
                {t('settings.clipboardImageLimitDesc')}
              </p>
            </label>
            <Select
              aria-label={t('settings.clipboardImageLimit')}
              value={String(
                Math.round(
                  (settings.max_clipboard_image_bytes ?? DEFAULT_CLIPBOARD_IMAGE_LIMIT_BYTES) /
                    (1024 * 1024)
                )
              )}
              onChange={(value) =>
                updateSetting('max_clipboard_image_bytes', parseInt(value, 10) * 1024 * 1024)
              }
              options={CLIPBOARD_IMAGE_LIMIT_OPTIONS_MB.map((size) => ({
                value: String(size),
                label: t('settings.clipboardImageLimitOption', { size }),
              }))}
              className="sm:max-w-[180px]"
            />
          </div>
          {/* Storage quota */}
          <div className="space-y-3">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.storageQuota')}</span>
              <p className="text-xs text-muted-foreground">{t('settings.storageQuotaDesc')}</p>
            </label>
            <Select
              aria-label={t('settings.storageQuota')}
              value={String(
                Math.round(
                  (settings.storage_quota_bytes ?? DEFAULT_STORAGE_QUOTA_BYTES) /
                    (1024 * 1024 * 1024)
                )
              )}
              onChange={(value) =>
                updateSetting('storage_quota_bytes', parseInt(value, 10) * 1024 * 1024 * 1024)
              }
              options={STORAGE_QUOTA_OPTIONS_GB.map((size) => ({
                value: String(size),
                label: t('settings.storageQuotaOption', { size }),
              }))}
              className="sm:max-w-[180px]"
            />
          </div>
        </div>
      </section>

      {/* Behavior & Pasting */}
      <SettingsSection
        title={t('settings.clipboardBehaviorSection', {})}
        description={t('settings.clipboardBehaviorSectionDesc')}
      >
        <SettingsCard divided>
          <SettingsRow
            title={t('settings.pauseMonitoring')}
            description={t('settings.pauseMonitoringDesc')}
          >
            <Switch
              checked={isPaused}
              onChange={handleTogglePause}
              aria-label={t('settings.pauseMonitoring')}
            />
          </SettingsRow>

          <SettingsRow
            title={t('settings.singleClickPaste')}
            description={t('settings.singleClickPasteDesc')}
          >
            <Switch
              checked={settings.single_click_paste ?? true}
              onChange={(val) => updateSetting('single_click_paste', val)}
              aria-label={t('settings.singleClickPaste')}
            />
          </SettingsRow>

          <SettingsRow title={t('settings.autoPaste')} description={t('settings.autoPasteDesc')}>
            <Switch
              checked={settings.auto_paste}
              onChange={(enabled) => {
                updateSettings({
                  auto_paste: enabled,
                  ...(!enabled ? { auto_inject_paste: false } : {}),
                });
              }}
              aria-label={t('settings.autoPaste')}
            />
          </SettingsRow>

          <SettingsRow
            title={t('settings.autoInjectPaste')}
            description={t('settings.autoInjectPasteDesc')}
            className="pl-8"
          >
            <Switch
              disabled={!settings.auto_paste}
              checked={settings.auto_paste && settings.auto_inject_paste}
              onChange={(val) => updateSetting('auto_inject_paste', val)}
              aria-label={t('settings.autoInjectPaste')}
            />
          </SettingsRow>

          <SettingsRow
            title={t('settings.typeToSearch')}
            description={t('settings.typeToSearchDesc')}
          >
            <Switch
              checked={settings.type_to_search ?? true}
              onChange={(val) => updateSetting('type_to_search', val)}
              aria-label={t('settings.typeToSearch')}
            />
          </SettingsRow>

          <SettingsRow
            title={t('settings.resetViewOnPaste')}
            description={t('settings.resetViewOnPasteDesc')}
          >
            <Switch
              checked={settings.reset_view_on_paste}
              onChange={(val) => updateSetting('reset_view_on_paste', val)}
              aria-label={t('settings.resetViewOnPaste')}
            />
          </SettingsRow>

          <SettingsRow
            title={t('settings.preserveRichClipboard')}
            description={t('settings.preserveRichClipboardDesc')}
          >
            <Switch
              checked={settings.preserve_rich_clipboard}
              onChange={(val) => updateSetting('preserve_rich_clipboard', val)}
              aria-label={t('settings.preserveRichClipboard')}
            />
          </SettingsRow>

          {/* External image editor */}
          <div className="space-y-3 p-4">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.externalImageEditor')}</span>
              <p className="text-xs text-muted-foreground">
                {t('settings.externalImageEditorDesc')}
              </p>
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={settings.image_editor_path || ''}
                aria-label={t('settings.externalImageEditor')}
                onChange={(e) => updateSetting('image_editor_path', e.target.value)}
                placeholder={t('settings.externalViewerPlaceholder')}
                className="flex-1 rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <button
                onClick={async () => {
                  try {
                    const path = await invoke<string>('pick_file', {
                      filterName: 'Executables',
                      extensions: ['exe', 'app'],
                    });
                    if (path) updateSetting('image_editor_path', path);
                  } catch (e) {}
                }}
                className="rounded-[4px] bg-accent px-3 py-2 text-sm font-medium transition-all hover:bg-accent/80"
              >
                {t('common.browse')}
              </button>
            </div>
          </div>
        </SettingsCard>
      </SettingsSection>
    </>
  );
}
