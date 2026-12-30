import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { emit } from '@tauri-apps/api/event';
import { Eye, FolderOpen, HardDrive, History, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { isImportCancelled } from '../../utils/errors';
import { formatBackupDate } from '../../utils/backup';
import { formatBytes } from '../../utils/formatBytes';
import { isExportCancelled } from '../../utils/export';
import { toast } from '../../utils/toast';
import Tooltip from '../Tooltip';
import { Select } from '../ui/Select';
import { Switch } from '../ui/Switch';
import { DEFAULT_STORAGE_QUOTA_BYTES } from './constants';
import { SettingsCard, SettingsRow, SettingsSection } from './SettingsPrimitives';
import { useSettingsTabs } from './SettingsTabsContext';

export function MaintenanceTab() {
  const {
    settings,
    updateSetting,
    storageUsage,
    dbSizeBytes,
    defaultAutoBackupFolder,
    autoBackupStatus,
    autoBackups,
    autoBackupsStatus,
    openDataDir,
    selectAutoBackupFolder,
    openAutomaticBackupFolder,
    handleRunAutomaticBackup,
    refreshAutoBackups,
    requestRestoreAutoBackup,
    confirmClearHistory,
    openConfirm,
  } = useSettingsTabs();
  const { t, i18n } = useTranslation();
  const formatDbSize = (bytes: number) => formatBytes(bytes, i18n.language) || '0 B';
  return (
    <div className="space-y-6 duration-500 animate-in fade-in slide-in-from-bottom-4">
      <SettingsSection title={t('settings.systemDebug')}>
        <SettingsCard divided>
          <SettingsRow
            title={t('settings.storageUsage')}
            description={t('settings.storageUsageDesc')}
            icon={<HardDrive className="h-5 w-5 text-primary/80" />}
          >
            <span className="font-mono text-sm font-semibold tabular-nums text-primary sm:text-right">
              {storageUsage == null
                ? '—'
                : `${formatDbSize(storageUsage.total_bytes)} / ${formatDbSize(
                    settings.storage_quota_bytes ?? DEFAULT_STORAGE_QUOTA_BYTES
                  )}`}
            </span>
          </SettingsRow>

          <SettingsRow
            title={t('common.databaseSize')}
            description={t('settings.databaseSizeDesc')}
            icon={<HardDrive className="h-5 w-5 text-warning/80" />}
          >
            <span className="font-mono text-sm font-semibold tabular-nums text-warning sm:text-right">
              {dbSizeBytes == null ? '—' : formatDbSize(dbSizeBytes)}
            </span>
          </SettingsRow>

          <SettingsRow
            title={t('settings.storageImages')}
            description={t('settings.storageImagesDesc')}
            icon={<HardDrive className="h-5 w-5 text-info/80" />}
          >
            <span className="font-mono text-sm font-semibold tabular-nums text-info sm:text-right">
              {storageUsage == null ? '—' : formatDbSize(storageUsage.image_bytes)}
            </span>
          </SettingsRow>

          <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11.5px] leading-relaxed text-muted-foreground/80">
              {t('settings.systemDebugDesc')}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={openDataDir}
                className="flex items-center gap-2 rounded-[4px] border border-border bg-input px-3 py-2 text-xs font-medium transition-all hover:bg-accent"
              >
                <FolderOpen size={16} />
                <span>{t('settings.dataDirectory')}</span>
              </button>
            </div>
          </div>
        </SettingsCard>
      </SettingsSection>

      <SettingsSection
        title={t('settings.dataManagement')}
        description={t('settings.dataManagementDesc')}
      >
        <SettingsCard className="border-destructive/20 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              onClick={confirmClearHistory}
              className="btn w-full rounded-[4px] border border-destructive/20 bg-destructive/10 text-destructive hover:bg-destructive/20"
            >
              <Trash2 size={16} className="mr-2" />
              <span>{t('settings.clearHistory')}</span>
            </button>
            <button
              onClick={() => {
                openConfirm({
                  title: t('settings.loadDemoClipsTitle', {}),
                  message: t('settings.loadDemoClipsMessage'),
                  action: async () => {
                    await emit('load-demo-data');
                    toast.success(t('settings.demoClipsLoaded'));
                  },
                });
              }}
              className="btn w-full rounded-[4px] border border-primary/20 bg-primary/10 text-primary hover:bg-primary/20"
            >
              <Eye size={16} className="mr-2" />
              <span>{t('settings.loadDemoClips')}</span>
            </button>
          </div>
        </SettingsCard>
      </SettingsSection>

      <SettingsSection
        title={t('settings.backupRestore')}
        description={t('settings.backupRestoreDesc')}
      >
        <SettingsCard divided>
          <div className="p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                onClick={async () => {
                  const id = toast.loading(t('settings.generatingBackup'));
                  try {
                    await invoke('export_backup_to_file', {
                      dialogTitle: t('settings.exportBackup'),
                    });
                    toast.success(t('settings.backupSaved'), { id });
                  } catch (error) {
                    if (isExportCancelled(error)) {
                      toast.dismiss(id);
                    } else {
                      toast.error(t('settings.exportFailed', { error }), { id });
                    }
                  }
                }}
                className="btn rounded-[4px] border border-primary/20 bg-primary/10 text-primary hover:bg-primary/20"
              >
                <FolderOpen size={16} className="mr-2" />
                <span>{t('settings.exportBackup')}</span>
              </button>

              <button
                onClick={() => {
                  openConfirm({
                    title: t('settings.importBackupTitle'),
                    message: t('settings.importBackupMessage'),
                    action: async () => {
                      const id = toast.loading(t('settings.generatingBackup'));
                      try {
                        await invoke('import_backup_from_file', {
                          dialogTitle: t('settings.importBackup'),
                        });
                        toast.success(t('settings.restoreComplete'), {
                          id,
                        });
                        setTimeout(() => window.location.reload(), 1500);
                      } catch (error) {
                        if (isImportCancelled(error)) {
                          toast.dismiss(id);
                        } else {
                          toast.error(t('settings.importFailed', { error }), { id });
                        }
                      }
                    },
                  });
                }}
                className="btn rounded-[4px] border border-warning/25 bg-warning/10 text-warning hover:bg-warning/20"
              >
                <Plus size={16} className="mr-2" />
                <span>{t('settings.importBackup')}</span>
              </button>
            </div>
            <p className="mt-3 text-[11px] text-muted-foreground">{t('settings.backupDesc')}</p>
          </div>

          <SettingsRow
            title={t('settings.autoBackupTitle')}
            description={t('settings.autoBackupDesc')}
          >
            <Switch
              checked={settings.auto_backup_enabled ?? true}
              onCheckedChange={(checked) => updateSetting('auto_backup_enabled', checked)}
              ariaLabel={t('settings.autoBackupTitle')}
            />
          </SettingsRow>

          <SettingsRow
            title={t('settings.autoBackupFolder')}
            description={
              <Tooltip
                label={settings.auto_backup_folder || defaultAutoBackupFolder}
                placement="top"
              >
                <span className="block cursor-default truncate">
                  {settings.auto_backup_folder || defaultAutoBackupFolder}
                </span>
              </Tooltip>
            }
            className="flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between"
            controlClassName="flex-wrap gap-2"
          >
            <button
              onClick={openAutomaticBackupFolder}
              className="btn rounded-[4px] border border-border bg-input px-3 py-1.5 text-xs font-medium hover:bg-accent"
            >
              <FolderOpen size={14} className="mr-1.5 inline-block" />
              {t('settings.openAutoBackupFolder')}
            </button>
            <button
              onClick={selectAutoBackupFolder}
              className="btn rounded-[4px] border border-border bg-input px-3 py-1.5 text-xs font-medium hover:bg-accent"
            >
              {t('settings.chooseAutoBackupFolder')}
            </button>
          </SettingsRow>

          <SettingsRow
            title={t('settings.autoBackupRetention')}
            description={t('settings.autoBackupRetentionDesc')}
            className="flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between"
            controlClassName="w-full sm:w-[170px]"
          >
            <Select
              aria-label={t('settings.autoBackupRetention')}
              value={String(settings.auto_backup_retention ?? 3)}
              onChange={(value) =>
                updateSetting(
                  'auto_backup_retention',
                  Math.max(1, Math.min(20, parseInt(value, 10) || 3))
                )
              }
              options={[1, 2, 3, 5, 10, 20].map((count) => ({
                value: String(count),
                label: t('settings.autoBackupRetentionOption', { count }),
              }))}
            />
          </SettingsRow>

          <div className="space-y-3 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                {t('settings.autoBackupNowDesc')}
              </p>
              <button
                onClick={handleRunAutomaticBackup}
                disabled={autoBackupStatus.state === 'working'}
                aria-busy={autoBackupStatus.state === 'working'}
                className="btn flex-shrink-0 rounded-[4px] border border-primary/20 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20 disabled:cursor-wait disabled:opacity-60"
              >
                <span>
                  {autoBackupStatus.state === 'working'
                    ? t('settings.autoBackupInProgress')
                    : t('settings.autoBackupNow')}
                </span>
              </button>
            </div>
            {autoBackupStatus.state !== 'idle' && (
              <div
                role="status"
                className={`rounded-md border px-3 py-2 text-xs ${
                  autoBackupStatus.state === 'success'
                    ? 'border-success/30 bg-success/10 text-success'
                    : autoBackupStatus.state === 'error'
                      ? 'border-destructive/30 bg-destructive/10 text-destructive'
                      : 'border-primary/20 bg-primary/10 text-primary'
                }`}
              >
                <span>{autoBackupStatus.message}</span>
                {autoBackupStatus.fileName && (
                  <span className="mt-1 block truncate font-mono text-[11px] opacity-80">
                    {autoBackupStatus.fileName}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="p-4">
            <SettingsRow
              title={t('settings.autoBackupListTitle')}
              description={t('settings.autoBackupListDesc')}
              icon={<History className="h-5 w-5 text-primary/80" />}
              className="flex-col items-stretch gap-3 p-0 sm:flex-row sm:items-center sm:justify-between"
              controlClassName="gap-2"
            >
              <Tooltip label={t('settings.autoBackupRefresh')} placement="top">
                <button
                  type="button"
                  onClick={refreshAutoBackups}
                  aria-label={t('settings.autoBackupRefresh')}
                  disabled={autoBackupsStatus === 'loading'}
                  className="btn rounded-[4px] border border-border bg-input p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:cursor-wait disabled:opacity-60"
                >
                  <RefreshCw
                    size={14}
                    className={autoBackupsStatus === 'loading' ? 'animate-spin' : undefined}
                  />
                </button>
              </Tooltip>
            </SettingsRow>

            <div className="mt-3">
              {autoBackupsStatus === 'error' ? (
                <p
                  role="alert"
                  className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  {t('settings.autoBackupListError')}
                </p>
              ) : autoBackupsStatus === 'loading' && autoBackups.length === 0 ? (
                <p role="status" className="text-xs text-muted-foreground">
                  {t('settings.autoBackupListLoading')}
                </p>
              ) : autoBackups.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('settings.autoBackupListEmpty')}</p>
              ) : (
                <ul className="space-y-1.5">
                  {autoBackups.map((entry) => (
                    <li
                      key={entry.file_name}
                      className="flex items-center justify-between gap-3 rounded-md border border-border/60 bg-input/40 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <span className="block text-xs font-medium tabular-nums text-foreground">
                          {formatBackupDate(entry.created_at, i18n.language)}
                        </span>
                        <span className="block break-all font-mono text-[11px] text-muted-foreground">
                          {entry.file_name}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {formatBytes(entry.size_bytes, i18n.language) || '0 B'}
                        </span>
                        <button
                          type="button"
                          onClick={() => requestRestoreAutoBackup(entry)}
                          className="btn rounded-[4px] border border-warning/25 bg-warning/10 px-3 py-1.5 text-xs font-medium text-warning hover:bg-warning/20"
                        >
                          {t('settings.autoBackupRestore')}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </SettingsCard>
      </SettingsSection>
    </div>
  );
}
