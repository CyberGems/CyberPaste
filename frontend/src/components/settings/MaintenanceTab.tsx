import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { emit } from '@tauri-apps/api/event';
import { Eye, FolderOpen, HardDrive, Plus, Trash2 } from 'lucide-react';
import { isImportCancelled } from '../../utils/errors';
import { isExportCancelled } from '../../utils/export';
import { toast } from '../../utils/toast';
import Tooltip from '../Tooltip';
import { Select } from '../ui/Select';
import { Switch } from '../ui/Switch';
import { DEFAULT_STORAGE_QUOTA_BYTES } from './constants';
import { useSettingsTabs } from './SettingsTabsContext';

function formatDbSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MaintenanceTab() {
  const {
    settings,
    updateSetting,
    storageUsage,
    dbSizeBytes,
    defaultAutoBackupFolder,
    autoBackupStatus,
    openDataDir,
    selectAutoBackupFolder,
    openAutomaticBackupFolder,
    handleRunAutomaticBackup,
    confirmClearHistory,
    openConfirm,
  } = useSettingsTabs();
  const { t } = useTranslation();
  return (
    <div className="space-y-6 duration-500 animate-in fade-in slide-in-from-bottom-4">
      {/* System & Storage */}
      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
          {t('settings.systemDebug')}
        </h3>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex gap-3">
                <HardDrive className="h-5 w-5 flex-shrink-0 text-primary/80" />
                <div>
                  <span className="block text-[13px] font-medium text-foreground">
                    {t('settings.storageUsage')}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {t('settings.storageUsageDesc')}
                  </span>
                </div>
              </div>
              <span className="font-mono text-sm font-semibold tabular-nums text-primary sm:text-right">
                {storageUsage == null
                  ? '—'
                  : `${formatDbSize(storageUsage.total_bytes)} / ${formatDbSize(
                      settings.storage_quota_bytes ?? DEFAULT_STORAGE_QUOTA_BYTES
                    )}`}
              </span>
            </div>
            <div className="h-px bg-border" />
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex gap-3">
                <HardDrive className="h-5 w-5 flex-shrink-0 text-warning/80" />
                <div>
                  <span className="block text-[13px] font-medium text-foreground">
                    {t('common.databaseSize')}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {t('settings.databaseSizeDesc')}
                  </span>
                </div>
              </div>
              <span className="font-mono text-sm font-semibold tabular-nums text-warning sm:text-right">
                {dbSizeBytes == null ? '—' : formatDbSize(dbSizeBytes)}
              </span>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex gap-3">
                <HardDrive className="h-5 w-5 flex-shrink-0 text-info/80" />
                <div>
                  <span className="block text-[13px] font-medium text-foreground">
                    {t('settings.storageImages')}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {t('settings.storageImagesDesc')}
                  </span>
                </div>
              </div>
              <span className="font-mono text-sm font-semibold tabular-nums text-info sm:text-right">
                {storageUsage == null ? '—' : formatDbSize(storageUsage.image_bytes)}
              </span>
            </div>
            <div className="h-px bg-border" />
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm leading-relaxed text-muted-foreground/80">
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
          </div>
        </div>
      </section>

      {/* Data Management */}
      <section className="space-y-3">
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-destructive">
            {t('settings.dataManagement')}
          </h3>
          <p className="mt-1 text-[11.5px] text-muted-foreground">
            {t('settings.dataManagementDesc')}
          </p>
        </div>
        <div className="rounded-xl border border-destructive/20 bg-card p-4">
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
        </div>
      </section>

      {/* Backup & Restore */}
      <section className="space-y-3">
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
            {t('settings.backupRestore')}
          </h3>
          <p className="mt-1 text-[11.5px] text-muted-foreground">
            {t('settings.backupRestoreDesc')}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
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
          <div className="mt-4 space-y-3 rounded-lg border border-primary/15 bg-primary/[0.04] p-3">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <span className="block text-[13px] font-medium text-foreground">
                  {t('settings.autoBackupTitle')}
                </span>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {t('settings.autoBackupDesc')}
                </p>
              </div>
              <Switch
                checked={settings.auto_backup_enabled ?? true}
                onCheckedChange={(checked) => updateSetting('auto_backup_enabled', checked)}
                ariaLabel={t('settings.autoBackupTitle')}
              />
            </div>
            <div className="h-px bg-border/60" />
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <span className="block text-[13px] font-medium text-foreground">
                  {t('settings.autoBackupFolder')}
                </span>
                <Tooltip
                  label={settings.auto_backup_folder || defaultAutoBackupFolder}
                  placement="top"
                >
                  <p className="mt-1 cursor-default truncate text-xs text-muted-foreground">
                    {settings.auto_backup_folder || defaultAutoBackupFolder}
                  </p>
                </Tooltip>
              </div>
              <div className="flex flex-shrink-0 gap-2">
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
              </div>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <span className="block text-[13px] font-medium text-foreground">
                  {t('settings.autoBackupRetention')}
                </span>
                <p className="mt-1 text-[11.5px] text-muted-foreground">
                  {t('settings.autoBackupRetentionDesc')}
                </p>
              </div>
              <div className="w-full flex-shrink-0 sm:w-[170px]">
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
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
              <p className="text-xs text-muted-foreground">{t('settings.autoBackupNowDesc')}</p>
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
        </div>
      </section>
    </div>
  );
}
