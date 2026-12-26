import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { BellOff, Clock, Layout, Monitor, Send } from 'lucide-react';
import { clsx } from 'clsx';
import Tooltip from '../Tooltip';
import { Select } from '../ui/Select';
import { Switch } from '../ui/Switch';
import { QUIET_HOURS_TIME_OPTIONS } from './constants';
import { handleToastPositionKeyDown } from './radioGroupKeys';
import { SettingsCard, SettingsRow } from './SettingsPrimitives';
import { useSettingsTabs } from './SettingsTabsContext';

export function NotificationsTab() {
  const { settings, updateSetting, monitorList } = useSettingsTabs();
  const { t, i18n } = useTranslation();
  return (
    <section className="space-y-4">
      <div className="space-y-2">
        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
          {t('settings.toasts')}
        </h3>
        <p className="mt-1 text-[11.5px] text-muted-foreground">{t('settings.toastsDesc')}</p>
      </div>

      {(() => {
        const until = settings.notifications_pause_until
          ? new Date(settings.notifications_pause_until)
          : null;
        const paused =
          settings.notifications_pause_permanent ||
          (until !== null && !Number.isNaN(until.getTime()) && until.getTime() > Date.now());
        if (!paused) return null;
        const timeLabel = settings.notifications_pause_permanent
          ? t('settings.pausedPermanently')
          : t('settings.pausedUntilTime', {
              time: until?.toLocaleTimeString(i18n.language || 'en', {
                hour: '2-digit',
                minute: '2-digit',
              }),
            });
        return (
          <div className="flex items-center justify-between gap-4 rounded-[4px] border border-warning/25 bg-warning/5 p-3">
            <div className="flex items-center gap-2.5">
              <BellOff size={15} className="shrink-0 text-warning" />
              <div>
                <p className="text-xs font-medium text-foreground">
                  {t('settings.notificationsPausedBanner')}
                </p>
                <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                  {timeLabel} · {t('settings.notificationsPausedDesc')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                invoke('tray_menu_action', {
                  action: 'resume_notifications',
                }).catch(console.error)
              }
              className="btn flex-shrink-0 rounded-[4px] border border-warning/30 bg-warning/10 px-2.5 py-1 text-[11px] font-medium text-warning hover:bg-warning/20"
            >
              {t('settings.resumeNow')}
            </button>
          </div>
        );
      })()}

      <SettingsCard divided>
        <SettingsRow
          title={t('settings.enableToasts')}
          description={t('settings.enableToastsDesc')}
        >
          <Switch
            checked={settings.toast_enabled ?? true}
            onCheckedChange={(checked) => updateSetting('toast_enabled', checked)}
            ariaLabel={t('settings.enableToasts')}
          />
        </SettingsRow>

        <SettingsRow
          title={t('settings.duplicateToasts')}
          description={t('settings.duplicateToastsDesc')}
        >
          <Switch
            checked={settings.duplicate_toast_enabled ?? true}
            onCheckedChange={(checked) => updateSetting('duplicate_toast_enabled', checked)}
            ariaLabel={t('settings.duplicateToasts')}
          />
        </SettingsRow>

        <SettingsRow
          title={t('settings.showActionMessages')}
          description={t('settings.showActionMessagesDesc')}
        >
          <Switch
            checked={settings.show_action_messages ?? false}
            onCheckedChange={(checked) => updateSetting('show_action_messages', checked)}
            ariaLabel={t('settings.showActionMessages')}
          />
        </SettingsRow>

        <div className="p-4">
          <SettingsRow
            title={t('settings.quietHoursTitle')}
            description={t('settings.quietHoursDesc')}
            icon={<Clock size={20} />}
            className={clsx('p-0', !(settings.toast_enabled ?? true) && 'opacity-50')}
          >
            <Switch
              checked={Boolean(settings.quiet_hours_enabled && (settings.toast_enabled ?? true))}
              disabled={!(settings.toast_enabled ?? true)}
              onCheckedChange={(checked) => updateSetting('quiet_hours_enabled', checked)}
              ariaLabel={t('settings.quietHoursTitle')}
            />
          </SettingsRow>

          <div
            className={clsx(
              'mt-4 flex flex-col gap-4 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between',
              (!(settings.toast_enabled ?? true) || !settings.quiet_hours_enabled) && 'opacity-50'
            )}
          >
            <div className="flex gap-3">
              <Clock className="mt-0.5 h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
              <div>
                <span className="block text-sm font-medium">
                  {t('settings.quietHoursSchedule')}
                </span>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('settings.quietHoursScheduleDesc')}
                </p>
              </div>
            </div>
            <div className="flex flex-shrink-0 items-center gap-2">
              <span className="text-xs text-muted-foreground">{t('settings.quietHoursFrom')}</span>
              <div className="w-[92px]">
                <Select
                  aria-label={t('settings.quietHoursFrom')}
                  value={settings.quiet_hours_start || '22:00'}
                  onChange={(value) => updateSetting('quiet_hours_start', value)}
                  options={QUIET_HOURS_TIME_OPTIONS}
                  disabled={!(settings.toast_enabled ?? true) || !settings.quiet_hours_enabled}
                />
              </div>
              <span className="text-xs text-muted-foreground">{t('settings.quietHoursTo')}</span>
              <div className="w-[92px]">
                <Select
                  aria-label={t('settings.quietHoursTo')}
                  value={settings.quiet_hours_end || '07:00'}
                  onChange={(value) => updateSetting('quiet_hours_end', value)}
                  options={QUIET_HOURS_TIME_OPTIONS}
                  disabled={!(settings.toast_enabled ?? true) || !settings.quiet_hours_enabled}
                />
              </div>
            </div>
          </div>
        </div>

        <SettingsRow
          title={t('settings.toastClickAction')}
          description={t('settings.toastClickActionDesc')}
          className="flex-col items-stretch sm:flex-row sm:items-center"
          controlClassName="w-full sm:w-[180px]"
        >
          <Select
            aria-label={t('settings.toastClickAction')}
            value={settings.toast_click_action || 'close'}
            onChange={(val) => updateSetting('toast_click_action', val)}
            options={[
              { value: 'none', label: t('settings.toastClickActionNone') },
              { value: 'close', label: t('settings.toastClickActionClose') },
              { value: 'open', label: t('settings.toastClickActionOpen') },
              {
                value: 'system_viewer',
                label: t('settings.toastClickActionSystemViewer'),
              },
              {
                value: 'toggle_pin',
                label: t('settings.toastClickActionTogglePin'),
              },
            ]}
          />
        </SettingsRow>
      </SettingsCard>

      <div className="space-y-2">
        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
          {t('settings.locationSection')}
        </h3>
        <p className="mt-1 text-[11.5px] text-muted-foreground">
          {t('settings.locationSectionDesc')}
        </p>
      </div>

      <SettingsCard divided>
        {/* Row 1: Posición de notificación */}
        <div className="flex items-start justify-between gap-4 p-4">
          <div className="flex gap-3">
            <Layout className="mt-0.5 h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
            <div>
              <span className="block text-[13px] font-medium text-foreground">
                {t('settings.toastPositionTitle')}
              </span>
              <p className="mt-1 text-xs text-muted-foreground">
                {t('settings.toastPositionDesc')}
              </p>
            </div>
          </div>
          <div className="flex-shrink-0">
            <div className="flex h-[80px] w-[130px] flex-col justify-between rounded-lg border border-border bg-secondary/80 p-1.5 darkface:bg-secondary/40">
              <div
                role="radiogroup"
                aria-label={t('settings.toastPositionTitle')}
                onKeyDown={handleToastPositionKeyDown}
                className="grid h-full w-full grid-cols-3 grid-rows-3 gap-1"
              >
                {[
                  {
                    value: 'top-left',
                    label: t('settings.posTopLeft'),
                    dotClass: 'top-0.5 left-0.5',
                    row: 0,
                    col: 0,
                  },
                  {
                    value: 'top-center',
                    label: t('settings.posTopCenter'),
                    dotClass: 'top-0.5 left-1/2 -translate-x-1/2',
                    row: 0,
                    col: 1,
                  },
                  {
                    value: 'top-right',
                    label: t('settings.posTopRight'),
                    dotClass: 'top-0.5 right-0.5',
                    row: 0,
                    col: 2,
                  },
                  {
                    value: 'center-left',
                    label: t('settings.posCenterLeft'),
                    dotClass: 'top-1/2 -translate-y-1/2 left-0.5',
                    row: 1,
                    col: 0,
                  },
                  {
                    value: 'center',
                    label: '',
                    isCenter: true,
                    row: 1,
                    col: 1,
                  },
                  {
                    value: 'center-right',
                    label: t('settings.posCenterRight'),
                    dotClass: 'top-1/2 -translate-y-1/2 right-0.5',
                    row: 1,
                    col: 2,
                  },
                  {
                    value: 'bottom-left',
                    label: t('settings.posBottomLeft'),
                    dotClass: 'bottom-0.5 left-0.5',
                    row: 2,
                    col: 0,
                  },
                  {
                    value: 'bottom-center',
                    label: t('settings.posBottomCenter'),
                    dotClass: 'bottom-0.5 left-1/2 -translate-x-1/2',
                    row: 2,
                    col: 1,
                  },
                  {
                    value: 'bottom-right',
                    label: t('settings.posBottomRight'),
                    dotClass: 'bottom-0.5 right-0.5',
                    row: 2,
                    col: 2,
                  },
                ].map((pos, idx) => {
                  if (pos.isCenter) {
                    return (
                      <div
                        key={idx}
                        aria-hidden="true"
                        className="pointer-events-none flex items-center justify-center opacity-20"
                      >
                        <div className="h-1.5 w-1.5 rounded-[2px] bg-muted-foreground/30" />
                      </div>
                    );
                  }
                  const activePosition = settings.toast_position || 'bottom-right';
                  const isActive = activePosition === pos.value;
                  return (
                    <Tooltip key={pos.value} label={pos.label} placement="top">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={isActive}
                        aria-label={pos.label}
                        tabIndex={isActive ? 0 : -1}
                        data-row={pos.row}
                        data-col={pos.col}
                        onClick={() => updateSetting('toast_position', pos.value)}
                        className={`relative rounded-[4px] transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${isActive ? 'border border-primary bg-primary/10' : 'border border-transparent'}`}
                      >
                        <span
                          className={`absolute h-2 w-2 rounded-[2px] transition-colors ${pos.dotClass} ${isActive ? 'bg-primary shadow-[0_0_8px_var(--primary)]' : 'bg-muted-foreground/40'}`}
                        />
                      </button>
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Row 2: Monitor de notificación */}
        <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3">
            <Monitor className="h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
            <div>
              <span className="block text-[13px] font-medium text-foreground">
                {t('settings.toastMonitorTitle')}
              </span>
              <p className="mt-1 text-xs text-muted-foreground">{t('settings.toastMonitorDesc')}</p>
            </div>
          </div>
          <div className="w-[180px] flex-shrink-0">
            <Select
              aria-label={t('settings.toastMonitorTitle')}
              value={settings.toast_monitor || 'primary'}
              onChange={(val) => updateSetting('toast_monitor', val)}
              options={[
                { value: 'primary', label: t('settings.toastMonitorPrimary') },
                ...monitorList.map((m) => ({
                  value: m.index.toString(),
                  label: m.name,
                })),
              ]}
            />
          </div>
        </div>

        {/* Row 3: Duración de notificación */}
        <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3">
            <Clock className="h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
            <div>
              <span className="block text-[13px] font-medium text-foreground">
                {t('settings.toastDurationTitle')}
              </span>
              <p className="mt-1 text-xs text-muted-foreground">
                {t('settings.toastDurationDesc')}
              </p>
            </div>
          </div>
          <div className="w-[180px] flex-shrink-0">
            <Select
              aria-label={t('settings.toastDurationTitle')}
              value={(settings.toast_duration || 3000).toString()}
              onChange={(val) => updateSetting('toast_duration', parseInt(val))}
              options={[
                { value: '1500', label: t('settings.durationShort') },
                { value: '3000', label: t('settings.durationNormal') },
                { value: '5000', label: t('settings.durationLong') },
                { value: '8000', label: t('settings.durationVeryLong') },
              ]}
            />
          </div>
        </div>

        {/* Row 4: Probar notificación */}
        <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3">
            <Send className="h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
            <div>
              <span className="block text-[13px] font-medium text-foreground">
                {t('settings.testNotificationTitle')}
              </span>
              <p className="mt-1 text-xs text-muted-foreground">
                {t('settings.testNotificationDesc')}
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              import('../../utils/toast').then((m) =>
                m.systemToast.success(t('settings.testToastMsg'), {
                  bypassQuietHours: true,
                })
              );
            }}
            className="btn btn-primary shrink-0 self-start rounded-[4px] border border-border px-5 py-1.5 text-xs font-semibold sm:self-auto"
          >
            {t('settings.testToast')}
          </button>
        </div>
      </SettingsCard>
    </section>
  );
}
