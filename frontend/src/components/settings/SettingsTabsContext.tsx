import { createContext, useContext } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { AppLockStatus, AutomaticBackupEntry, FolderItem, Settings } from '../../types';

export type AutoBackupStatus = 'idle' | 'working' | 'success' | 'error';

export interface StorageUsage {
  database_bytes: number;
  image_bytes: number;
  total_bytes: number;
}

export interface ConfirmRequest {
  title: string;
  message: string;
  action: () => void | Promise<void>;
}

export interface MonitorChoice {
  index: number;
  friendly_name: string | null;
  width: number;
  height: number;
  is_primary: boolean;
}

export interface SettingsTabsContextValue {
  settings: Settings;
  initialSettings: Settings;
  updateSetting: (key: keyof Settings, value: any) => void;
  updateSettings: (updates: Partial<Settings>) => void;
  openConfirm: (request: ConfirmRequest) => void;
  effectiveTheme: string;
  changeUpdateNotifications: (enabled: boolean) => Promise<void>;
  // General: shortcuts
  recordingTarget: 'hotkey' | 'view_mode_hotkey' | null;
  shortcut: string[];
  savedShortcut: string[];
  formatHotkey: (keys: string[]) => string;
  handleStartRecording: (target: 'hotkey' | 'view_mode_hotkey') => void;
  handleSaveHotkey: () => Promise<void>;
  handleCancelRecording: () => void;
  handleClearHotkey: (target: 'hotkey' | 'view_mode_hotkey') => void;
  handleRestoreHotkey: (target: 'hotkey' | 'view_mode_hotkey') => void;
  // Clipboard
  isPaused: boolean;
  handleTogglePause: () => void;
  // Security: app lock and excluded apps
  lockStatus: AppLockStatus | null;
  lockMode: 'pin' | 'password';
  setLockMode: Dispatch<SetStateAction<'pin' | 'password'>>;
  lockSecret: string;
  setLockSecret: Dispatch<SetStateAction<string>>;
  lockConfirm: string;
  setLockConfirm: Dispatch<SetStateAction<string>>;
  lockCurrent: string;
  setLockCurrent: Dispatch<SetStateAction<string>>;
  lockMismatch: boolean;
  lockBusy: boolean;
  showChangeSecret: boolean;
  setShowChangeSecret: Dispatch<SetStateAction<boolean>>;
  handleEnableLock: () => Promise<void>;
  handleDisableLock: () => Promise<void>;
  handleChangeLockSecret: () => Promise<void>;
  handleRotateRecoveryKey: () => Promise<void>;
  ignoredApps: string[];
  newIgnoredApp: string;
  setNewIgnoredApp: Dispatch<SetStateAction<string>>;
  handleAddIgnoredApp: () => Promise<void>;
  handleBrowseFile: () => Promise<void>;
  requestRemoveIgnoredApp: (app: string) => void;
  // Folders
  folders: FolderItem[];
  newFolderName: string;
  setNewFolderName: Dispatch<SetStateAction<string>>;
  handleCreateFolder: () => Promise<void>;
  requestDeleteFolder: (folder: FolderItem) => void;
  editingFolderId: string | null;
  setEditingFolderId: Dispatch<SetStateAction<string | null>>;
  renameValue: string;
  setRenameValue: Dispatch<SetStateAction<string>>;
  startRenameFolder: (folder: FolderItem) => void;
  saveRenameFolder: () => Promise<void>;
  // AI
  showApiKey: boolean;
  setShowApiKey: Dispatch<SetStateAction<boolean>>;
  apiKeyDirty: boolean;
  setApiKeyDirty: Dispatch<SetStateAction<boolean>>;
  localApiKey: string;
  setLocalApiKey: Dispatch<SetStateAction<string>>;
  localBaseUrl: string;
  setLocalBaseUrl: Dispatch<SetStateAction<string>>;
  localModel: string;
  setLocalModel: Dispatch<SetStateAction<string>>;
  isCustomModel: boolean;
  setIsCustomModel: Dispatch<SetStateAction<boolean>>;
  // Notifications
  monitorList: MonitorChoice[];
  monitorsLoaded: boolean;
  // Maintenance
  storageUsage: StorageUsage | null;
  dbSizeBytes: number | null;
  dataDirectory: string | null;
  defaultAutoBackupFolder: string;
  autoBackupStatus: { state: AutoBackupStatus; message: string; fileName?: string };
  autoBackups: AutomaticBackupEntry[];
  autoBackupsStatus: 'loading' | 'ready' | 'error';
  openDataDir: () => Promise<void>;
  selectAutoBackupFolder: () => Promise<void>;
  openAutomaticBackupFolder: () => Promise<void>;
  handleRunAutomaticBackup: () => Promise<void>;
  refreshAutoBackups: () => Promise<void>;
  requestRestoreAutoBackup: (entry: AutomaticBackupEntry) => void;
  confirmClearHistory: () => void;
  // Achievements
  handleResetAchievementProgress: () => void;
}

export const SettingsTabsContext = createContext<SettingsTabsContextValue | null>(null);

export function useSettingsTabs(): SettingsTabsContextValue {
  const value = useContext(SettingsTabsContext);
  if (!value) {
    throw new Error('useSettingsTabs must be used inside SettingsTabsContext');
  }
  return value;
}
