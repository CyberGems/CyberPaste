import { AchievementProgressPanel } from '../AchievementProgressPanel';
import { useSettingsTabs } from './SettingsTabsContext';

export function AchievementsTab() {
  const { settings, updateSetting, handleResetAchievementProgress } = useSettingsTabs();
  return (
    <AchievementProgressPanel
      settings={settings}
      onUpdate={(key, value) => updateSetting(key, value)}
      onRequestReset={handleResetAchievementProgress}
    />
  );
}
