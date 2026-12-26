import { useTranslation } from 'react-i18next';
import { Select } from '../ui/Select';
import { Switch } from '../ui/Switch';
import { SettingsCard, SettingsRow, SettingsSection } from './SettingsPrimitives';
import { useSettingsTabs } from './SettingsTabsContext';

export function CompactTab() {
  const { settings, updateSetting } = useSettingsTabs();
  const { t } = useTranslation();
  return (
    <>
      {/* Layout & Navigation */}
      <SettingsSection
        title={t('settings.layoutNavigation')}
        description={t('settings.layoutNavigationDesc')}
      >
        <SettingsCard divided>
          <div className="space-y-3 p-4">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.compactFolderLayout')}</span>
              <p className="text-xs text-muted-foreground">
                {t('settings.compactFolderLayoutDesc')}
              </p>
            </label>
            <Select
              aria-label={t('settings.compactFolderLayout')}
              value={settings.compact_folder_layout || 'horizontal'}
              onChange={(val) => updateSetting('compact_folder_layout', val)}
              options={[
                { value: 'horizontal', label: t('settings.scrollHorizontal') },
                { value: 'vertical', label: t('settings.scrollVertical') },
              ]}
            />
          </div>

          {(settings.compact_folder_layout || 'horizontal') === 'vertical' && (
            <SettingsRow
              title={t('settings.compactSidebarCollapsed')}
              description={t('settings.compactSidebarCollapsedDesc')}
              className="pl-8"
            >
              <Switch
                checked={settings.compact_sidebar_collapsed ?? false}
                onChange={(val) => updateSetting('compact_sidebar_collapsed', val)}
                aria-label={t('settings.compactSidebarCollapsed')}
              />
            </SettingsRow>
          )}

          <SettingsRow
            title={t('settings.compactPeekEnabled')}
            description={t('settings.compactPeekEnabledDesc')}
          >
            <Switch
              checked={settings.compact_peek_enabled ?? true}
              onChange={(val) => updateSetting('compact_peek_enabled', val)}
              aria-label={t('settings.compactPeekEnabled')}
            />
          </SettingsRow>

          <div className="space-y-3 p-4">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.clipNumbering')}</span>
              <p className="text-xs text-muted-foreground">{t('settings.clipNumberingDesc')}</p>
            </label>
            <Select
              aria-label={t('settings.clipNumbering')}
              value={settings.clip_numbering || 'positional'}
              onChange={(val) => updateSetting('clip_numbering', val)}
              options={[
                {
                  value: 'positional',
                  label: t('settings.clipNumberingPositional'),
                },
                { value: 'countdown', label: t('settings.clipNumberingCountdown') },
              ]}
            />
          </div>
        </SettingsCard>
      </SettingsSection>

      {/* Visibility Toggles */}
      <SettingsSection
        title={t('settings.compactVisibility')}
        description={t('settings.compactVisibilityDesc')}
      >
        <SettingsCard divided>
          <SettingsRow
            title={t('settings.compactShowSourceIcon')}
            description={t('settings.compactShowSourceIconDesc')}
          >
            <Switch
              checked={settings.compact_show_source_icon ?? true}
              onChange={(val) => updateSetting('compact_show_source_icon', val)}
              aria-label={t('settings.compactShowSourceIcon')}
            />
          </SettingsRow>

          <SettingsRow
            title={t('settings.compactShowTime')}
            description={t('settings.compactShowTimeDesc')}
          >
            <Switch
              checked={settings.compact_show_time ?? true}
              onChange={(val) => updateSetting('compact_show_time', val)}
              aria-label={t('settings.compactShowTime')}
            />
          </SettingsRow>

          <SettingsRow
            title={t('settings.compactShowTypeIcon')}
            description={t('settings.compactShowTypeIconDesc')}
          >
            <Switch
              checked={settings.compact_show_type_icon ?? true}
              onChange={(val) => updateSetting('compact_show_type_icon', val)}
              aria-label={t('settings.compactShowTypeIcon')}
            />
          </SettingsRow>

          <SettingsRow
            title={t('settings.compactShowNumber')}
            description={t('settings.compactShowNumberDesc')}
          >
            <Switch
              checked={settings.compact_show_number ?? true}
              onChange={(val) => updateSetting('compact_show_number', val)}
              aria-label={t('settings.compactShowNumber')}
            />
          </SettingsRow>

          <SettingsRow
            title={t('settings.compactShowScrollbar')}
            description={t('settings.compactShowScrollbarDesc')}
          >
            <Switch
              checked={settings.compact_show_scrollbar ?? true}
              onChange={(val) => updateSetting('compact_show_scrollbar', val)}
              aria-label={t('settings.compactShowScrollbar')}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
    </>
  );
}
