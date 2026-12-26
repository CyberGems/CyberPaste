export const PROVIDER_MODELS: Record<string, { value: string; label: string }[]> = {
  openai: [
    { value: 'gpt-5.6-luna', label: 'GPT-5.6 Luna (Fast & cheap)' },
    { value: 'gpt-5.6-terra', label: 'GPT-5.6 Terra (Balanced)' },
    { value: 'gpt-5.6-sol', label: 'GPT-5.6 Sol (Flagship)' },
    { value: 'gpt-6-astra', label: 'GPT-6 Astra (Most capable)' },
  ],
  deepseek: [
    { value: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash' },
    { value: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
  ],
  kimi: [
    { value: 'kimi-k2.6', label: 'Kimi K2.6' },
    { value: 'kimi-k2.5', label: 'Kimi K2.5' },
    { value: 'kimi-k3', label: 'Kimi K3 (Flagship)' },
  ],
  gemini: [
    { value: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite' },
    { value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
    { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
    { value: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro' },
  ],
  grok: [
    { value: 'grok-4.6', label: 'Grok 4.6' },
    { value: 'grok-4.5', label: 'Grok 4.5' },
    { value: 'grok-4.3', label: 'Grok 4.3' },
  ],
  meta: [
    { value: 'muse-spark-1.3', label: 'Muse Spark 1.3 (Latest)' },
    { value: 'muse-spark-1.2', label: 'Muse Spark 1.2' },
    { value: 'muse-spark-1.1', label: 'Muse Spark 1.1' },
  ],
  custom: [],
};
