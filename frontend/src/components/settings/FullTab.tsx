import { useTranslation } from 'react-i18next';
import { Select } from '../ui/Select';
import { Switch } from '../ui/Switch';
import { SettingsCard, SettingsRow, SettingsSection } from './SettingsPrimitives';
import { useSettingsTabs } from './SettingsTabsContext';

export function FullTab() {
  const { settings, updateSetting } = useSettingsTabs();
  const { t } = useTranslation();
  return (
    <>
      <section className="space-y-4">
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
            {t('settings.fullLayout')}
          </h3>
          <p className="mt-1 text-[11.5px] text-muted-foreground">{t('settings.fullLayoutDesc')}</p>
        </div>
        <div className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div className="space-y-3">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.fullGridScale')}</span>
              <p className="text-xs text-muted-foreground">{t('settings.fullGridScaleDesc')}</p>
            </label>
            <Select
              aria-label={t('settings.fullGridScale')}
              value={String(settings.full_grid_scale ?? 1)}
              onChange={(value) => updateSetting('full_grid_scale', Number(value))}
              options={[
                { value: '0.6', label: '60%' },
                { value: '0.75', label: '75%' },
                { value: '1', label: '100%' },
                { value: '1.25', label: '125%' },
                { value: '1.5', label: '150%' },
                { value: '1.75', label: '175%' },
              ]}
            />
          </div>
          <div className="space-y-3">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.fullCardFormat')}</span>
              <p className="text-xs text-muted-foreground">{t('settings.fullCardFormatDesc')}</p>
            </label>
            <Select
              aria-label={t('settings.fullCardFormat')}
              value={settings.full_card_format ?? 'square'}
              onChange={(value) => updateSetting('full_card_format', value)}
              options={[
                { value: 'square', label: t('settings.fullCardFormatSquare') },
                {
                  value: 'panoramic',
                  label: t('settings.fullCardFormatPanoramic'),
                },
              ]}
            />
          </div>
          <div className="space-y-3">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.fullGridColumns')}</span>
              <p className="text-xs text-muted-foreground">{t('settings.fullGridColumnsDesc')}</p>
            </label>
            <Select
              aria-label={t('settings.fullGridColumns')}
              value={String(settings.full_grid_columns ?? 0)}
              onChange={(value) => updateSetting('full_grid_columns', Number(value))}
              options={[
                { value: '0', label: t('settings.fullGridColumnsAuto') },
                ...[2, 3, 4, 5, 6, 7, 8].map((count) => ({
                  value: String(count),
                  label: t('settings.fullGridColumnsCount', { count }),
                })),
              ]}
            />
          </div>
        </div>
      </section>

      <SettingsSection
        title={t('settings.fullVisibility')}
        description={t('settings.fullVisibilityDesc')}
      >
        <SettingsCard divided>
          {(
            [
              ['full_peek_enabled', 'fullPeekEnabled'],
              ['full_show_hud', 'fullShowHud'],
              ['full_show_source_icon', 'fullShowSourceIcon'],
              ['full_show_time', 'fullShowTime'],
              ['full_show_type_icon', 'fullShowTypeIcon'],
              ['full_show_number', 'fullShowNumber'],
              ['full_show_scrollbar', 'fullShowScrollbar'],
            ] as const
          ).map(([key, translationKey]) => (
            <SettingsRow
              key={key}
              title={t(`settings.${translationKey}`)}
              description={t(`settings.${translationKey}Desc`)}
            >
              <Switch
                checked={settings[key] ?? true}
                onChange={(val) => updateSetting(key, val)}
                aria-label={t(`settings.${translationKey}`)}
              />
            </SettingsRow>
          ))}
        </SettingsCard>
      </SettingsSection>
    </>
  );
}
