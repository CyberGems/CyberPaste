import { useTranslation } from 'react-i18next';
import { AlignLeft, CheckSquare, Code2, Eye, EyeOff, Languages } from 'lucide-react';
import type { Settings } from '../../types';
import { toast } from '../../utils/toast';
import { Select } from '../ui/Select';
import { PromptEditor } from './PromptEditor';
import { PROVIDER_MODELS } from './providerModels';
import { SettingsCard, SettingsSection } from './SettingsPrimitives';
import { useSettingsTabs } from './SettingsTabsContext';

export function AiTab() {
  const {
    settings,
    updateSetting,
    updateSettings,
    showApiKey,
    setShowApiKey,
    apiKeyDirty,
    setApiKeyDirty,
    localApiKey,
    setLocalApiKey,
    localBaseUrl,
    setLocalBaseUrl,
    localModel,
    setLocalModel,
    isCustomModel,
    setIsCustomModel,
    openConfirm,
  } = useSettingsTabs();
  const { t } = useTranslation();

  const currentProvider = settings.ai_provider || 'openai';
  const modelsForProvider = [
    ...(PROVIDER_MODELS[currentProvider] || []),
    { value: 'custom', label: t('settings.customModel') },
  ];
  const isPredefinedModel = modelsForProvider.some((m) => m.value === settings.ai_model);
  const selectedModelValue = isPredefinedModel ? settings.ai_model || '' : 'custom';

  const PROVIDER_DEFAULTS: Record<string, { baseUrl: string; model: string }> = {
    openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-5.6-luna' },
    deepseek: {
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-v4-flash',
    },
    kimi: { baseUrl: 'https://api.moonshot.ai/v1', model: 'kimi-k2.6' },
    gemini: {
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-3.5-flash',
    },
    grok: { baseUrl: 'https://api.x.ai/v1', model: 'grok-4.6' },
    meta: { baseUrl: 'https://api.meta.ai/v1', model: 'muse-spark-1.3' },
  };

  const applyProviderChange = (newProvider: string) => {
    const updates: Partial<Settings> = { ai_provider: newProvider };
    const defaults = PROVIDER_DEFAULTS[newProvider];
    if (defaults) {
      updates.ai_base_url = defaults.baseUrl;
      updates.ai_model = defaults.model;
      setLocalBaseUrl(defaults.baseUrl);
      setLocalModel(defaults.model);
      setIsCustomModel(false);
    } else {
      setIsCustomModel(true);
    }
    updateSettings(updates);
  };

  const handleProviderChange = (newProvider: string) => {
    if (newProvider === currentProvider) return;
    const currentDefaults = PROVIDER_DEFAULTS[currentProvider];
    const hasCustomModel =
      isCustomModel ||
      Boolean(
        settings.ai_model &&
        !(PROVIDER_MODELS[currentProvider] || []).some((m) => m.value === settings.ai_model)
      );
    const hasCustomBaseUrl =
      localBaseUrl.trim() !== '' &&
      Boolean(currentDefaults) &&
      localBaseUrl.trim() !== currentDefaults!.baseUrl;
    if (hasCustomModel || hasCustomBaseUrl) {
      openConfirm({
        title: t('settings.providerChangeTitle'),
        message: t('settings.providerChangeDesc'),
        action: async () => {
          applyProviderChange(newProvider);
        },
      });
    } else {
      applyProviderChange(newProvider);
    }
  };

  return (
    <>
      <SettingsSection
        title={t('settings.aiConfiguration')}
        description={t('settings.aiConfigurationDesc')}
      >
        <SettingsCard className="space-y-4 p-4">
          <div className="space-y-3">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.provider')}</span>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                {t('settings.providerDesc')}
              </p>
            </label>
            <Select
              aria-label={t('settings.provider')}
              value={settings.ai_provider || 'openai'}
              onChange={handleProviderChange}
              options={[
                { value: 'openai', label: t('settings.providerOpenAI') },
                { value: 'deepseek', label: t('settings.providerDeepSeek') },
                { value: 'kimi', label: t('settings.providerKimi') },
                { value: 'gemini', label: t('settings.providerGemini') },
                { value: 'grok', label: t('settings.providerGrok') },
                { value: 'meta', label: t('settings.providerMeta') },
                { value: 'custom', label: t('settings.providerCustom') },
              ]}
            />
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.apiKey')}</span>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                {t('settings.apiKeyDesc')}
              </p>
            </label>
            <div className="relative">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={localApiKey}
                onChange={(e) => {
                  setApiKeyDirty(true);
                  setLocalApiKey(e.target.value);
                }}
                onBlur={() => {
                  if (!apiKeyDirty) return;
                  const trimmed = localApiKey.trim();
                  setLocalApiKey(trimmed);
                  updateSetting('ai_api_key', trimmed ? trimmed : '__CYBERPASTE_API_KEY_CLEAR__');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                placeholder={
                  settings.ai_api_key_configured && !apiKeyDirty
                    ? t('settings.apiKeySaved')
                    : t('settings.apiKeyPlaceholder')
                }
                aria-label={t('settings.apiKey')}
                className="w-full rounded-[4px] border border-border bg-input py-1.5 pl-2.5 pr-10 text-[12px] text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <button
                type="button"
                onClick={() => setShowApiKey(!showApiKey)}
                aria-label={showApiKey ? t('appLock.hideSecret') : t('appLock.showSecret')}
                aria-pressed={showApiKey}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
              >
                {showApiKey ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {settings.ai_api_key_configured && (
              <button
                type="button"
                className="text-[11.5px] text-muted-foreground underline-offset-2 hover:text-destructive hover:underline"
                onClick={() =>
                  openConfirm({
                    title: t('settings.apiKeyClear'),
                    message: t('settings.deleteApiKeyDesc'),
                    action: async () => {
                      setLocalApiKey('');
                      setApiKeyDirty(false);
                      updateSetting('ai_api_key', '__CYBERPASTE_API_KEY_CLEAR__');
                      toast.success(t('settings.apiKeyCleared'));
                    },
                  })
                }
              >
                {t('settings.apiKeyClear')}
              </button>
            )}
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.model')}</span>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                {t('settings.modelDesc')}
              </p>
            </label>
            <Select
              aria-label={t('settings.model')}
              value={isCustomModel ? 'custom' : selectedModelValue}
              onChange={(val) => {
                if (val === 'custom') {
                  setIsCustomModel(true);
                } else {
                  setIsCustomModel(false);
                  updateSetting('ai_model', val);
                  setLocalModel(val);
                }
              }}
              options={modelsForProvider}
            />
            {(isCustomModel || currentProvider === 'custom') && (
              <input
                type="text"
                value={localModel}
                onChange={(e) => setLocalModel(e.target.value)}
                onBlur={() => updateSetting('ai_model', localModel)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                placeholder={t('settings.modelPlaceholder')}
                aria-label={t('settings.model')}
                className="mt-2 w-full rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            )}
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="text-[13px] font-medium">{t('settings.baseUrl')}</span>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                {t('settings.baseUrlDesc')}
              </p>
            </label>
            <input
              type="text"
              value={localBaseUrl}
              onChange={(e) => setLocalBaseUrl(e.target.value)}
              onBlur={() => updateSetting('ai_base_url', localBaseUrl)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
              placeholder={t('settings.baseUrlPlaceholder')}
              aria-label={t('settings.baseUrl')}
              className="w-full rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </SettingsCard>
      </SettingsSection>

      <SettingsSection
        title={t('settings.customPrompts')}
        description={t('settings.customPromptsDesc')}
      >
        <SettingsCard divided className="overflow-hidden">
          <PromptEditor
            icon={AlignLeft}
            label={t('settings.aiSummarize')}
            value={settings.ai_prompt_summarize || ''}
            titleValue={settings.ai_title_summarize}
            onSave={(val) => updateSetting('ai_prompt_summarize', val)}
            onSaveTitle={(val) => updateSetting('ai_title_summarize', val)}
            placeholder={t('settings.aiSummarizePlaceholder')}
          />

          <PromptEditor
            icon={Languages}
            label={t('settings.aiTranslate')}
            value={settings.ai_prompt_translate || ''}
            titleValue={settings.ai_title_translate}
            onSave={(val) => updateSetting('ai_prompt_translate', val)}
            onSaveTitle={(val) => updateSetting('ai_title_translate', val)}
            placeholder={t('settings.aiTranslatePlaceholder')}
          />

          <PromptEditor
            icon={Code2}
            label={t('settings.aiExplainCode')}
            value={settings.ai_prompt_explain_code || ''}
            titleValue={settings.ai_title_explain_code}
            onSave={(val) => updateSetting('ai_prompt_explain_code', val)}
            onSaveTitle={(val) => updateSetting('ai_title_explain_code', val)}
            placeholder={t('settings.aiExplainCodePlaceholder')}
          />

          <PromptEditor
            icon={CheckSquare}
            label={t('settings.aiFixGrammar')}
            value={settings.ai_prompt_fix_grammar || ''}
            titleValue={settings.ai_title_fix_grammar}
            onSave={(val) => updateSetting('ai_prompt_fix_grammar', val)}
            onSaveTitle={(val) => updateSetting('ai_title_fix_grammar', val)}
            placeholder={t('settings.aiFixGrammarPlaceholder')}
          />
        </SettingsCard>
      </SettingsSection>
    </>
  );
}
