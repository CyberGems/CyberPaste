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
      <SettingsSection
        title={t('settings.clipboardLimitsSection', {})}
        description={t('settings.clipboardLimitsSectionDesc')}
      >
        <SettingsCard divided>
          <SettingsRow
            title={t('settings.historyLimit')}
            description={t('settings.historyLimitDesc')}
            className="flex-col items-stretch gap-3"
            controlClassName="w-full"
          >
            <div className="flex w-full items-center gap-4 rounded-xl border border-border/40 bg-accent/10 p-3">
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
          </SettingsRow>

          <SettingsRow
            title={t('settings.autoDeleteHistory')}
            description={t('settings.autoDeleteHistoryDesc')}
            className="flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between"
            controlClassName="w-full sm:w-[180px]"
          >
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
          </SettingsRow>

          <SettingsRow
            title={t('settings.clipboardTextLimit')}
            description={t('settings.clipboardTextLimitDesc')}
            className="flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between"
            controlClassName="w-full sm:w-[180px]"
          >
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
            />
          </SettingsRow>

          <SettingsRow
            title={t('settings.clipboardImageLimit')}
            description={t('settings.clipboardImageLimitDesc')}
            className="flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between"
            controlClassName="w-full sm:w-[180px]"
          >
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
            />
          </SettingsRow>

          <SettingsRow
            title={t('settings.storageQuota')}
            description={t('settings.storageQuotaDesc')}
            className="flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between"
            controlClassName="w-full sm:w-[180px]"
          >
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
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>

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
