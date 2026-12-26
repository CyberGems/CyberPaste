import { useTranslation } from 'react-i18next';
import { Folder as FolderIcon, Pencil, Plus, Trash2 } from 'lucide-react';
import Tooltip from '../Tooltip';
import { Switch } from '../ui/Switch';
import { SettingsCard, SettingsRow, SettingsSection } from './SettingsPrimitives';
import { useSettingsTabs } from './SettingsTabsContext';

export function FoldersTab() {
  const {
    settings,
    updateSetting,
    folders,
    newFolderName,
    setNewFolderName,
    handleCreateFolder,
    requestDeleteFolder,
    editingFolderId,
    setEditingFolderId,
    renameValue,
    setRenameValue,
    startRenameFolder,
    saveRenameFolder,
  } = useSettingsTabs();
  const { t } = useTranslation();
  return (
    <>
      {/* Folders Management */}
      <SettingsSection
        title={t('settings.manageFolders')}
        description={t('settings.manageFoldersDesc')}
      >
        <SettingsCard className="space-y-3 p-4">
          <div className="flex gap-2">
            <input
              type="text"
              value={newFolderName}
              aria-label={t('settings.newFolderPlaceholder')}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder={t('settings.newFolderPlaceholder')}
              className="flex-1 rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onKeyDown={(e) => e.key === 'Enter' && handleCreateFolder()}
            />
            <button
              onClick={handleCreateFolder}
              disabled={!newFolderName.trim()}
              className="btn btn-secondary flex items-center gap-1 rounded-[4px] px-3 py-1.5 text-xs"
            >
              <Plus size={14} />
              {t('settings.add')}
            </button>
          </div>

          <div className="space-y-1.5">
            {folders.filter((f) => !f.is_system).length === 0 ? (
              <p className="rounded-lg border border-dashed border-border py-3 text-center text-xs text-muted-foreground">
                {t('settings.noFolders')}
              </p>
            ) : (
              folders
                .filter((f) => !f.is_system)
                .map((folder) => (
                  <div
                    key={folder.id}
                    className="flex items-center justify-between rounded-lg border border-border/40 bg-card/30 px-3 py-1.5 text-xs transition-colors hover:border-border hover:bg-card/50"
                  >
                    {editingFolderId === folder.id ? (
                      <div className="flex flex-1 items-center gap-2">
                        <input
                          type="text"
                          value={renameValue}
                          aria-label={t('folders.rename')}
                          onChange={(e) => setRenameValue(e.target.value)}
                          className="flex-1 rounded border border-input bg-background px-2 py-0.5 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') saveRenameFolder();
                            if (e.key === 'Escape') setEditingFolderId(null);
                          }}
                        />
                        <button
                          onClick={saveRenameFolder}
                          className="text-xs font-semibold text-primary hover:underline"
                        >
                          {t('common.save')}
                        </button>
                        <button
                          onClick={() => setEditingFolderId(null)}
                          className="text-xs text-muted-foreground hover:underline"
                        >
                          {t('common.cancel')}
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <FolderIcon size={14} className="flex-shrink-0 text-info" />
                          <span className="truncate font-medium">{folder.name}</span>
                          <span className="flex-shrink-0 text-[11px] text-muted-foreground">
                            {t('folders.itemCount', { count: folder.item_count })}
                          </span>
                        </div>
                        <div className="flex flex-shrink-0 items-center gap-1">
                          <Tooltip label={t('folders.rename')} placement="top">
                            <button
                              onClick={() => startRenameFolder(folder)}
                              className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                            >
                              <Pencil size={13} />
                            </button>
                          </Tooltip>
                          <Tooltip label={t('common.delete')} placement="top">
                            <button
                              onClick={() => requestDeleteFolder(folder)}
                              className="rounded p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Trash2 size={13} />
                            </button>
                          </Tooltip>
                        </div>
                      </>
                    )}
                  </div>
                ))
            )}
          </div>
        </SettingsCard>
      </SettingsSection>

      {/* Wheel Folder Navigation Option */}
      <SettingsSection
        title={t('settings.appearanceBehavior')}
        description={t('settings.appearanceBehaviorDesc')}
      >
        <SettingsCard>
          <SettingsRow
            title={t('settings.wheelFolderNavigation')}
            description={t('settings.wheelFolderNavigationDesc')}
          >
            <Switch
              checked={settings.wheel_folder_navigation ?? false}
              onChange={(val) => updateSetting('wheel_folder_navigation', val)}
              aria-label={t('settings.wheelFolderNavigation')}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
    </>
  );
}
