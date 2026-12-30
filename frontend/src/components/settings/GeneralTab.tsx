import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { Languages, Palette, Pin, RotateCcw, Sparkles, Volume2, X } from 'lucide-react';
import { clsx } from 'clsx';
import { AUTO_LANGUAGE, LANGUAGES } from '../../i18n/languages';
import { TINTS, getTint } from '../../lib/tints';
import { TITLEBAR_HOTKEYS } from '../../hooks/useKeyboard';
import { DEFAULT_SHOW_HIDE_HOTKEY } from '../../lib/shortcutsSheet';
import { IS_PORTABLE_BUILD } from '../../utils/build';
import { toast } from '../../utils/toast';
import { resolveLanguage } from '../../hooks/useLanguage';
import { ThemeCard, type ThemeMode } from '../ThemeCard';
import Tooltip from '../Tooltip';
import { Select } from '../ui/Select';
import { Switch } from '../ui/Switch';
import { handleRadioGroupKeyDown } from './radioGroupKeys';
import { SettingsCard, SettingsRow, SettingsSection } from './SettingsPrimitives';
import { useSettingsTabs } from './SettingsTabsContext';

export function GeneralTab() {
  const {
    settings,
    initialSettings,
    updateSetting,
    effectiveTheme,
    changeUpdateNotifications,
    recordingTarget,
    shortcut,
    savedShortcut,
    formatHotkey,
    handleStartRecording,
    handleSaveHotkey,
    handleCancelRecording,
    handleClearHotkey,
    handleRestoreHotkey,
  } = useSettingsTabs();
  const { t, i18n } = useTranslation();

  const handleThemeChange = (newTheme: string) => {
    updateSetting('theme', newTheme);
  };

  const handleLanguageChange = (newLanguage: string) => {
    updateSetting('language', newLanguage);
    // Resolve before changing: passing `auto` straight to i18next falls back to
    // English, which flashes the wrong language until the settings round-trip.
    const target = resolveLanguage(newLanguage);
    i18n.changeLanguage(target);
    localStorage.setItem('cyberpaste_language', target);
  };

  return (
    <>
      {/* Appearance */}
      <section className="space-y-4">
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
            {t('settings.appearanceSection')}
          </h3>
          <p className="mt-1 text-[11.5px] text-muted-foreground">
            {t('settings.appearanceSectionDesc')}
          </p>
        </div>
        <div className="divide-y divide-border rounded-xl border border-border bg-card">
          {/* Row 1: Language */}
          <div className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center">
            <div className="flex gap-3">
              <Languages className="h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
              <div>
                <span className="block text-[13px] font-medium text-foreground">
                  {t('settings.languageTitle')}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {t('settings.languageDesc')}
                </span>
              </div>
            </div>
            <div className="w-full flex-shrink-0 sm:w-[200px]">
              <Select
                aria-label={t('settings.languageTitle')}
                value={settings.language || 'auto'}
                onChange={handleLanguageChange}
                options={[
                  {
                    value: AUTO_LANGUAGE,
                    label: `${t('settings.languageAuto')} (${t('settings.languageAutoDesc')})`,
                  },
                  ...LANGUAGES.map((language) => ({
                    value: language.code,
                    label: language.nativeName,
                  })),
                ]}
              />
            </div>
          </div>

          {/* Row 2: Theme */}
          <div className="flex flex-col gap-3 p-4">
            <div className="flex gap-3">
              <Palette className="h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
              <div>
                <span className="block text-[13px] font-medium text-foreground">
                  {t('settings.themeTitle')}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {t('settings.themeDesc')}
                </span>
              </div>
            </div>
            <div
              role="radiogroup"
              aria-label={t('settings.themeTitle')}
              onKeyDown={handleRadioGroupKeyDown}
              className="flex flex-shrink-0 flex-wrap gap-3 pt-1 sm:pl-8"
            >
              {(['cyberpaste', 'dark', 'light', 'system'] as ThemeMode[]).map((mode) => {
                // The theme cards advertise the tint the user picked,
                // painted on the face that theme would show.
                const face = mode === 'system' ? effectiveTheme : mode;
                const tintSet = getTint(settings.tint);
                const cardFace = face === 'light' ? tintSet.light : tintSet.cyberpaste;
                return (
                  <ThemeCard
                    key={mode}
                    mode={mode}
                    caption={
                      mode === 'cyberpaste'
                        ? 'CyberPaste'
                        : t(`settings.theme${mode.charAt(0).toUpperCase() + mode.slice(1)}`)
                    }
                    selected={settings.theme === mode}
                    tabIndex={settings.theme === mode ? 0 : -1}
                    onSelect={(m) => handleThemeChange(m)}
                    accent={`hsl(${cardFace.hsl})`}
                    accentGlow={`rgba(${cardFace.rgb}, 0.5)`}
                    lightAccent={`hsl(${tintSet.light.hsl})`}
                  />
                );
              })}
            </div>
            <div className="flex flex-col gap-3 border-t border-border/60 pt-4">
              <div className="flex gap-3">
                <Palette className="h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
                <div>
                  <span className="block text-[13px] font-medium text-foreground">
                    {t('settings.tintTitle')}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {t('settings.tintDesc')}
                  </span>
                </div>
              </div>
              <div
                role="radiogroup"
                aria-label={t('settings.tintTitle')}
                className="flex flex-wrap gap-2 sm:pl-8"
                onKeyDown={handleRadioGroupKeyDown}
              >
                {TINTS.map((tint) => (
                  <Tooltip key={tint.id} label={t(`settings.tints.${tint.id}`)} placement="top">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={(settings.tint ?? 'cyan') === tint.id}
                      aria-label={t(`settings.tints.${tint.id}`)}
                      tabIndex={(settings.tint ?? 'cyan') === tint.id ? 0 : -1}
                      onClick={() => updateSetting('tint', tint.id)}
                      className={`h-7 w-7 rounded-full border transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        (settings.tint ?? 'cyan') === tint.id
                          ? 'border-primary ring-2 ring-primary'
                          : 'border-border'
                      }`}
                      style={{
                        background:
                          effectiveTheme === 'light'
                            ? `hsl(${tint.light.hsl})`
                            : `hsl(${tint.cyberpaste.hsl})`,
                      }}
                    />
                  </Tooltip>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <SettingsCard divided>
        <SettingsRow
          title={t('settings.startupWithWindows')}
          description={t('settings.startupWithWindowsDesc')}
        >
          <Switch
            checked={settings.startup_with_windows}
            onChange={(val) => updateSetting('startup_with_windows', val)}
            aria-label={t('settings.startupWithWindows')}
          />
        </SettingsRow>

        <SettingsRow title={t('settings.hideOnBlur')} description={t('settings.hideOnBlurDesc')}>
          <Switch
            checked={settings.hide_on_blur !== false}
            onChange={(val) => updateSetting('hide_on_blur', val)}
            aria-label={t('settings.hideOnBlur')}
          />
        </SettingsRow>

        <SettingsRow
          title={t('settings.windowPosition')}
          description={t('settings.windowPositionDesc')}
          className="flex-col items-stretch sm:flex-row sm:items-center"
          controlClassName="w-full sm:w-[240px]"
        >
          <Select
            aria-label={t('settings.windowPosition')}
            value={settings.compact_view_position_mode || 'smart'}
            onChange={(value) => updateSetting('compact_view_position_mode', value)}
            options={[
              { value: 'smart', label: t('settings.positionSmart') },
              { value: 'cursor', label: t('settings.positionCursor') },
              { value: 'caret', label: t('settings.positionCaret') },
            ]}
          />
        </SettingsRow>

        <SettingsRow
          title={t('settings.titleBarAnimation')}
          description={t('settings.titleBarAnimationDesc')}
        >
          <Switch
            checked={settings.title_bar_animation_enabled ?? true}
            onChange={(val) => updateSetting('title_bar_animation_enabled', val)}
            aria-label={t('settings.titleBarAnimation')}
          />
        </SettingsRow>
      </SettingsCard>

      {/* Sounds */}
      <SettingsSection
        title={t('settings.soundsSection')}
        description={t('settings.soundsSectionDesc')}
      >
        <SettingsCard divided>
          {/* Clipboard Sound Group */}
          <div className="space-y-3 p-4">
            <SettingsRow
              title={t('settings.clipboardSound')}
              description={t('settings.clipboardSoundDesc')}
              className="p-0"
            >
              <Switch
                checked={settings.clipboard_sound_enabled ?? false}
                onChange={(val) => updateSetting('clipboard_sound_enabled', val)}
                aria-label={t('settings.clipboardSound')}
              />
            </SettingsRow>
            {(settings.clipboard_sound_enabled ?? false) && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={settings.clipboard_sound_path || ''}
                  aria-label={t('settings.clipboardSound')}
                  onChange={(e) => updateSetting('clipboard_sound_path', e.target.value)}
                  placeholder={t('settings.soundPathPlaceholder')}
                  className="h-8 flex-1 rounded-[4px] border border-border bg-input px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <button
                  onClick={async () => {
                    try {
                      const path = await invoke<string>('pick_file', {
                        filterName: 'Sound Files',
                        extensions: ['wav', 'mp3'],
                      });
                      if (path) updateSetting('clipboard_sound_path', path);
                    } catch (e) {
                      if (e !== 'No file selected') console.error(e);
                    }
                  }}
                  className="flex h-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent px-3 text-xs font-medium transition-all hover:bg-accent/80"
                >
                  {t('common.browse')}
                </button>
                <Tooltip label={t('settings.previewSound')} placement="top">
                  <button
                    onClick={async () => {
                      try {
                        await invoke('play_clipboard_sound', {
                          soundPath: settings.clipboard_sound_path || 'default_capture',
                        });
                      } catch (e) {
                        console.error('Sound preview failed:', e);
                      }
                    }}
                    className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80"
                  >
                    <Volume2 size={14} />
                  </button>
                </Tooltip>
                <Tooltip label={t('settings.restoreDefaultSound')} placement="top">
                  <button
                    type="button"
                    disabled={!settings.clipboard_sound_path}
                    onClick={() => updateSetting('clipboard_sound_path', '')}
                    className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80 hover:text-primary disabled:pointer-events-none disabled:opacity-30"
                  >
                    <RotateCcw size={14} className="shrink-0" />
                  </button>
                </Tooltip>
              </div>
            )}
          </div>

          {/* Startup Sound Group */}
          <div className="space-y-3 p-4">
            <SettingsRow
              title={t('settings.startupSound')}
              description={t('settings.startupSoundDesc')}
              className="p-0"
            >
              <Switch
                checked={settings.startup_sound_enabled ?? false}
                onChange={(val) => updateSetting('startup_sound_enabled', val)}
                aria-label={t('settings.startupSound')}
              />
            </SettingsRow>
            {(settings.startup_sound_enabled ?? false) && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={settings.startup_sound_path || ''}
                  aria-label={t('settings.startupSound')}
                  onChange={(e) => updateSetting('startup_sound_path', e.target.value)}
                  placeholder={t('settings.soundPathPlaceholder')}
                  className="h-8 flex-1 rounded-[4px] border border-border bg-input px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <button
                  onClick={async () => {
                    try {
                      const path = await invoke<string>('pick_file', {
                        filterName: 'Sound Files',
                        extensions: ['wav', 'mp3'],
                      });
                      if (path) updateSetting('startup_sound_path', path);
                    } catch (e) {
                      if (e !== 'No file selected') console.error(e);
                    }
                  }}
                  className="flex h-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent px-3 text-xs font-medium transition-all hover:bg-accent/80"
                >
                  {t('common.browse')}
                </button>
                <Tooltip label={t('settings.previewSound')} placement="top">
                  <button
                    onClick={async () => {
                      try {
                        await invoke('play_clipboard_sound', {
                          soundPath: settings.startup_sound_path || 'default_startup',
                        });
                      } catch (e) {
                        console.error('Sound preview failed:', e);
                      }
                    }}
                    className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80"
                  >
                    <Volume2 size={14} />
                  </button>
                </Tooltip>
                <Tooltip label={t('settings.restoreDefaultSound')} placement="top">
                  <button
                    type="button"
                    disabled={!settings.startup_sound_path}
                    onClick={() => updateSetting('startup_sound_path', '')}
                    className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80 hover:text-primary disabled:pointer-events-none disabled:opacity-30"
                  >
                    <RotateCcw size={14} className="shrink-0" />
                  </button>
                </Tooltip>
              </div>
            )}
          </div>
        </SettingsCard>
      </SettingsSection>

      {/* Shortcuts */}
      <section className="space-y-4">
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
            {t('settings.shortcuts')}
          </h3>
          <p className="mt-1 text-[11.5px] text-muted-foreground">{t('settings.shortcutsDesc')}</p>
        </div>
        <div className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div className="space-y-3">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.hotkey')}</span>
              <p className="text-xs text-muted-foreground">{t('settings.hotkeyDesc')}</p>
            </label>
            {recordingTarget === 'hotkey' ? (
              <div className="space-y-2">
                <div className="flex w-full items-center gap-2 rounded-[4px] border border-primary bg-input px-2.5 py-1.5 text-[12px] text-foreground ring-2 ring-primary">
                  <span className="animate-pulse font-mono text-primary">
                    {shortcut.length > 0
                      ? formatHotkey(shortcut)
                      : savedShortcut.length > 0
                        ? formatHotkey(savedShortcut)
                        : t('settings.hotkeyRecording')}
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={handleSaveHotkey}
                    disabled={savedShortcut.length === 0}
                    className="rounded bg-primary px-3 py-1 text-xs text-primary-foreground disabled:opacity-50"
                  >
                    {t('common.save')}
                  </button>
                  <button
                    onClick={handleCancelRecording}
                    className="rounded bg-muted px-3 py-1 text-xs text-muted-foreground"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleStartRecording('hotkey')}
                  className="group flex flex-1 items-center gap-2 rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground transition-colors hover:border-ring focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    className={clsx(
                      'rounded px-2 py-0.5 font-mono text-xs font-medium transition-colors',
                      settings.hotkey
                        ? 'bg-accent group-hover:text-primary'
                        : 'bg-muted italic text-muted-foreground'
                    )}
                  >
                    {settings.hotkey || t('common.none')}
                  </span>
                  <span
                    className={clsx(
                      'ml-auto text-[11px] italic text-muted-foreground transition-opacity',
                      settings.hotkey
                        ? 'opacity-0 group-hover:opacity-100'
                        : 'opacity-70 group-hover:opacity-100'
                    )}
                  >
                    {t('settings.hotkeyPlaceholder')}
                  </span>
                </button>
                <Tooltip label={t('settings.clearHotkey')} placement="top">
                  <button
                    type="button"
                    disabled={!settings.hotkey}
                    onClick={() => handleClearHotkey('hotkey')}
                    className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80 hover:text-destructive disabled:pointer-events-none disabled:opacity-30"
                  >
                    <X size={14} />
                  </button>
                </Tooltip>
                <Tooltip label={t('settings.restoreDefaultHotkey')} placement="top">
                  <button
                    type="button"
                    disabled={settings.hotkey === DEFAULT_SHOW_HIDE_HOTKEY}
                    onClick={() => handleRestoreHotkey('hotkey')}
                    className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80 hover:text-primary disabled:pointer-events-none disabled:opacity-30"
                  >
                    <RotateCcw size={14} className="shrink-0" />
                  </button>
                </Tooltip>
              </div>
            )}
          </div>
          <div className="space-y-3">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.viewModeHotkey')}</span>
              <p className="text-xs text-muted-foreground">{t('settings.viewModeHotkeyDesc')}</p>
            </label>
            {recordingTarget === 'view_mode_hotkey' ? (
              <div className="space-y-2">
                <div className="flex w-full items-center gap-2 rounded-[4px] border border-primary bg-input px-2.5 py-1.5 text-[12px] text-foreground ring-2 ring-primary">
                  <span className="animate-pulse font-mono text-primary">
                    {shortcut.length > 0
                      ? formatHotkey(shortcut)
                      : savedShortcut.length > 0
                        ? formatHotkey(savedShortcut)
                        : t('settings.hotkeyRecording')}
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={handleSaveHotkey}
                    disabled={savedShortcut.length === 0}
                    className="rounded bg-primary px-3 py-1 text-xs text-primary-foreground disabled:opacity-50"
                  >
                    {t('common.save')}
                  </button>
                  <button
                    onClick={handleCancelRecording}
                    className="rounded bg-muted px-3 py-1 text-xs text-muted-foreground"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleStartRecording('view_mode_hotkey')}
                  className="group flex flex-1 items-center gap-2 rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground transition-colors hover:border-ring focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    className={clsx(
                      'rounded px-2 py-0.5 font-mono text-xs font-medium transition-colors',
                      settings.view_mode_hotkey === ''
                        ? 'bg-muted italic text-muted-foreground'
                        : 'bg-accent group-hover:text-primary'
                    )}
                  >
                    {settings.view_mode_hotkey === ''
                      ? t('common.none')
                      : settings.view_mode_hotkey || TITLEBAR_HOTKEYS.mode}
                  </span>
                  <span
                    className={clsx(
                      'ml-auto text-[11px] italic text-muted-foreground transition-opacity',
                      settings.view_mode_hotkey === ''
                        ? 'opacity-70 group-hover:opacity-100'
                        : 'opacity-0 group-hover:opacity-100'
                    )}
                  >
                    {t('settings.hotkeyPlaceholder')}
                  </span>
                </button>
                <Tooltip label={t('settings.clearHotkey')} placement="top">
                  <button
                    type="button"
                    disabled={settings.view_mode_hotkey === ''}
                    onClick={() => handleClearHotkey('view_mode_hotkey')}
                    className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80 hover:text-destructive disabled:pointer-events-none disabled:opacity-30"
                  >
                    <X size={14} />
                  </button>
                </Tooltip>
                <Tooltip label={t('settings.restoreDefaultHotkey')} placement="top">
                  <button
                    type="button"
                    disabled={
                      settings.view_mode_hotkey === TITLEBAR_HOTKEYS.mode ||
                      settings.view_mode_hotkey === undefined
                    }
                    onClick={() => handleRestoreHotkey('view_mode_hotkey')}
                    className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80 hover:text-primary disabled:pointer-events-none disabled:opacity-30"
                  >
                    <RotateCcw size={14} className="shrink-0" />
                  </button>
                </Tooltip>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Other Section */}
      <SettingsSection
        title={t('settings.otherSection', {})}
        description={t('settings.otherSectionDesc')}
      >
        <SettingsCard divided>
          <SettingsRow
            title={t('settings.keepVisibleInTray')}
            description={t('settings.keepVisibleInTrayDesc')}
            icon={<Pin size={20} />}
          >
            <Tooltip label={t('settings.keepVisibleInTrayTooltip')} placement="top">
              <button
                type="button"
                onClick={() => invoke('open_tray_icon_settings').catch(console.error)}
                className="btn btn-primary shrink-0 rounded-[4px] px-3 py-1.5 text-xs"
              >
                {t('settings.openWindowsSettings')}
              </button>
            </Tooltip>
          </SettingsRow>

          {!IS_PORTABLE_BUILD && (
            <SettingsRow
              title={t('settings.autoCheckUpdates')}
              description={t('settings.autoCheckUpdatesDesc')}
            >
              <Switch
                checked={initialSettings.auto_check_updates ?? true}
                onChange={changeUpdateNotifications}
                aria-label={t('settings.autoCheckUpdates')}
              />
            </SettingsRow>
          )}

          <SettingsRow
            title={t('settings.showAppRecommendations')}
            description={t('settings.showAppRecommendationsDesc')}
            icon={<Sparkles size={20} />}
          >
            <Switch
              checked={settings.show_app_recommendations ?? true}
              onChange={(val) => updateSetting('show_app_recommendations', val)}
              aria-label={t('settings.showAppRecommendations')}
            />
          </SettingsRow>

          <SettingsRow title={t('onboarding.reopenTitle')} description={t('onboarding.reopenDesc')}>
            <button
              type="button"
              className="shrink-0 rounded-lg border border-border px-3 py-2 text-xs transition-colors hover:bg-accent"
              onClick={() =>
                invoke('open_onboarding').catch(() => toast.error(t('onboarding.openError')))
              }
            >
              {t('onboarding.reopen')}
            </button>
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
    </>
  );
}
