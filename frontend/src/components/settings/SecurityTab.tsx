import { useTranslation } from 'react-i18next';
import { FolderOpen, ShieldAlert, X } from 'lucide-react';
import Tooltip from '../Tooltip';
import { Select } from '../ui/Select';
import { Switch } from '../ui/Switch';
import { useSettingsTabs } from './SettingsTabsContext';

export function SecurityTab() {
  const {
    settings,
    updateSetting,
    lockStatus,
    lockMode,
    setLockMode,
    lockSecret,
    setLockSecret,
    lockConfirm,
    setLockConfirm,
    lockCurrent,
    setLockCurrent,
    lockMismatch,
    lockBusy,
    showChangeSecret,
    setShowChangeSecret,
    handleEnableLock,
    handleDisableLock,
    handleChangeLockSecret,
    handleRotateRecoveryKey,
    ignoredApps,
    newIgnoredApp,
    setNewIgnoredApp,
    handleAddIgnoredApp,
    handleBrowseFile,
    requestRemoveIgnoredApp,
  } = useSettingsTabs();
  const { t } = useTranslation();
  return (
    <>
      <section className="space-y-4">
        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
          {t('settings.appLock')}
        </h3>
        <div className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="text-[13px] font-medium">{t('settings.appLock')}</span>
              <p className="mt-1 text-[11.5px] text-muted-foreground">
                {t('settings.appLockDesc')}
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
            <ShieldAlert size={14} className="mt-0.5 shrink-0 text-warning" />
            <span>{t('settings.appLockWarning')}</span>
          </div>
          <p className="rounded-lg border border-border bg-background/50 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
            {t('settings.appLockRecovery')}
          </p>
          <p className="px-1 text-[11px] leading-relaxed text-muted-foreground/80">
            {t('settings.appLockRecoveryLastResort')}
          </p>

          {lockStatus?.enabled ? (
            <div className="space-y-3">
              <label className="block">
                <span className="text-xs font-medium">
                  {t('settings.appLockDisableNeedSecret')}
                </span>
                <input
                  type="password"
                  value={lockCurrent}
                  aria-label={t('settings.appLockDisableNeedSecret')}
                  onChange={(e) => setLockCurrent(e.target.value)}
                  className="mt-1 w-full rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
              <button
                type="button"
                disabled={lockBusy || !lockCurrent.trim()}
                onClick={() => void handleDisableLock()}
                className="rounded-[4px] bg-destructive px-3 py-1.5 text-xs font-semibold text-destructive-foreground disabled:opacity-50"
              >
                {t('settings.appLockDisable')}
              </button>

              <label className="flex items-center justify-between gap-3 pt-1">
                <span>
                  <span className="block text-sm">{t('settings.appLockOnHide')}</span>
                  <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                    {t('settings.appLockOnHideDesc')}
                  </span>
                </span>
                <Switch
                  checked={settings.app_lock_on_hide ?? true}
                  onChange={(val) => updateSetting('app_lock_on_hide', val)}
                  aria-label={t('settings.appLockOnHide')}
                />
              </label>
              <label className="flex items-center justify-between gap-3">
                <span>
                  <span className="block text-sm">{t('settings.appLockOnWindowsLock')}</span>
                  <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                    {t('settings.appLockOnWindowsLockDesc')}
                  </span>
                </span>
                <Switch
                  checked={settings.app_lock_on_windows_lock ?? true}
                  onChange={(val) => updateSetting('app_lock_on_windows_lock', val)}
                  aria-label={t('settings.appLockOnWindowsLock')}
                />
              </label>
              <label className="block">
                <span className="text-sm">{t('settings.appLockIdle')}</span>
                <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                  {t('settings.appLockIdleDesc')}
                </span>
                <div className="mt-1">
                  <Select
                    aria-label={t('settings.appLockIdle')}
                    value={String(settings.app_lock_idle_seconds ?? 0)}
                    onChange={(val) => updateSetting('app_lock_idle_seconds', parseInt(val, 10))}
                    options={[
                      { value: '0', label: t('settings.appLockIdleOff') },
                      { value: '60', label: t('settings.appLockIdle1m') },
                      { value: '300', label: t('settings.appLockIdle5m') },
                      { value: '900', label: t('settings.appLockIdle15m') },
                      { value: '1800', label: t('settings.appLockIdle30m') },
                      { value: '3600', label: t('settings.appLockIdle1h') },
                      { value: '7200', label: t('settings.appLockIdle2h') },
                      { value: '14400', label: t('settings.appLockIdle4h') },
                      { value: '28800', label: t('settings.appLockIdle8h') },
                      { value: '43200', label: t('settings.appLockIdle12h') },
                    ]}
                  />
                </div>
              </label>
              <label className="flex items-center justify-between gap-3">
                <span>
                  <span className="block text-sm">{t('settings.appLockPauseCapture')}</span>
                  <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                    {t('settings.appLockPauseCaptureDesc')}
                  </span>
                </span>
                <Switch
                  checked={settings.app_lock_pause_capture ?? false}
                  onChange={(val) => updateSetting('app_lock_pause_capture', val)}
                  aria-label={t('settings.appLockPauseCapture')}
                />
              </label>
              <label className="flex items-center justify-between gap-3">
                <span>
                  <span className="block text-sm">{t('settings.appLockHideToasts')}</span>
                  <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                    {t('settings.appLockHideToastsDesc')}
                  </span>
                </span>
                <Switch
                  checked={settings.app_lock_hide_toasts ?? false}
                  onChange={(val) => updateSetting('app_lock_hide_toasts', val)}
                  aria-label={t('settings.appLockHideToasts')}
                />
              </label>

              <button
                type="button"
                className="text-[11.5px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                onClick={() => setShowChangeSecret((v) => !v)}
              >
                {t('settings.appLockChangeSecret')}
              </button>
              {!lockStatus.has_recovery_key && (
                <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                  {t('settings.appLockRecoveryKeyMissing')}
                </p>
              )}
              <button
                type="button"
                disabled={lockBusy}
                className="text-[11.5px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
                onClick={() => void handleRotateRecoveryKey()}
              >
                {lockStatus.has_recovery_key
                  ? t('settings.appLockRecoveryKeyRotate')
                  : t('settings.appLockRecoveryKeyCreate')}
              </button>
              {showChangeSecret && (
                <div className="space-y-2 rounded-lg border border-border/70 p-3">
                  <Select
                    aria-label={t('settings.appLockMode')}
                    value={lockMode}
                    onChange={(val) => setLockMode(val === 'password' ? 'password' : 'pin')}
                    options={[
                      { value: 'pin', label: t('settings.appLockModePin') },
                      {
                        value: 'password',
                        label: t('settings.appLockModePassword'),
                      },
                    ]}
                  />
                  <input
                    type="password"
                    value={lockSecret}
                    onChange={(e) =>
                      setLockSecret(
                        lockMode === 'pin'
                          ? e.target.value.replace(/\D/g, '').slice(0, 8)
                          : e.target.value
                      )
                    }
                    placeholder={t('settings.appLockNewSecret')}
                    aria-label={t('settings.appLockNewSecret')}
                    className="w-full rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <input
                    type="password"
                    value={lockConfirm}
                    onChange={(e) => setLockConfirm(e.target.value)}
                    placeholder={t('settings.appLockConfirmSecret')}
                    aria-label={t('settings.appLockConfirmSecret')}
                    aria-invalid={lockMismatch}
                    aria-describedby={lockMismatch ? 'app-lock-mismatch' : undefined}
                    className={`w-full rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${lockMismatch ? 'border-destructive' : ''}`}
                  />
                  {lockMismatch && (
                    <p id="app-lock-mismatch" role="alert" className="text-[11px] text-destructive">
                      {t('appLock.errors.mismatch')}
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={
                      lockBusy ||
                      !lockCurrent.trim() ||
                      !lockSecret.trim() ||
                      !lockConfirm.trim() ||
                      lockMismatch
                    }
                    onClick={() => void handleChangeLockSecret()}
                    className="rounded-[4px] bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                  >
                    {t('common.save')}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <span className="text-xs font-medium">{t('settings.appLockMode')}</span>
              <Select
                aria-label={t('settings.appLockMode')}
                value={lockMode}
                onChange={(val) => setLockMode(val === 'password' ? 'password' : 'pin')}
                options={[
                  { value: 'pin', label: t('settings.appLockModePin') },
                  { value: 'password', label: t('settings.appLockModePassword') },
                ]}
              />
              <input
                type="password"
                inputMode={lockMode === 'pin' ? 'numeric' : 'text'}
                value={lockSecret}
                onChange={(e) =>
                  setLockSecret(
                    lockMode === 'pin'
                      ? e.target.value.replace(/\D/g, '').slice(0, 8)
                      : e.target.value
                  )
                }
                placeholder={
                  lockMode === 'pin'
                    ? t('appLock.pinPlaceholder')
                    : t('appLock.passwordPlaceholder')
                }
                aria-label={
                  lockMode === 'pin'
                    ? t('appLock.pinPlaceholder')
                    : t('appLock.passwordPlaceholder')
                }
                className="w-full rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <input
                type="password"
                value={lockConfirm}
                onChange={(e) => setLockConfirm(e.target.value)}
                placeholder={t('settings.appLockConfirmSecret')}
                aria-label={t('settings.appLockConfirmSecret')}
                aria-invalid={lockMismatch}
                aria-describedby={lockMismatch ? 'app-lock-mismatch' : undefined}
                className={`w-full rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${lockMismatch ? 'border-destructive' : ''}`}
              />
              {lockMismatch && (
                <p id="app-lock-mismatch" role="alert" className="text-[11px] text-destructive">
                  {t('appLock.errors.mismatch')}
                </p>
              )}
              <button
                type="button"
                disabled={lockBusy || !lockSecret.trim() || lockSecret !== lockConfirm}
                onClick={() => void handleEnableLock()}
                className="rounded-[4px] bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
              >
                {t('settings.appLockEnable')}
              </button>
            </div>
          )}
        </div>
      </section>

      <section className="space-y-4">
        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
          {t('settings.excludedApps')}
        </h3>
        <div className="space-y-4 rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">{t('settings.ignoredAppsDesc')}</p>

          <div className="flex items-stretch gap-2">
            <input
              type="text"
              value={newIgnoredApp}
              aria-label={t('settings.ignoredAppPlaceholder')}
              onChange={(e) => setNewIgnoredApp(e.target.value)}
              placeholder={t('settings.ignoredAppPlaceholder')}
              className="h-8 flex-1 rounded-[4px] border border-border bg-input px-2.5 text-[12px] text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onKeyDown={(e) => e.key === 'Enter' && handleAddIgnoredApp()}
            />
            <Tooltip label={t('settings.browseExecutable')} placement="top">
              <button
                type="button"
                onClick={handleBrowseFile}
                aria-label={t('settings.browseExecutable')}
                className="flex w-8 shrink-0 items-center justify-center rounded-[4px] border border-border bg-input text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <FolderOpen size={14} />
              </button>
            </Tooltip>
          </div>

          <div className="space-y-1">
            {ignoredApps.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-4 text-center">
                <p className="mt-1 text-[11.5px] text-muted-foreground">
                  {t('settings.noIgnoredApps')}
                </p>
              </div>
            ) : (
              ignoredApps.map((app) => (
                <div
                  key={app}
                  className="group flex items-center justify-between rounded-md border border-transparent bg-accent/30 px-3 py-2 text-sm hover:border-border hover:bg-accent/50"
                >
                  <span className="font-mono text-xs">{app}</span>
                  <button
                    onClick={() => requestRemoveIgnoredApp(app)}
                    aria-label={t('settings.removeIgnoredAppTitle', { app })}
                    className="text-muted-foreground opacity-0 transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </>
  );
}
