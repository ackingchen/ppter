import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type SettingsTabId = 'general' | 'models' | 'editor';
export type ImageProtocolType = 'openai_images' | 'chat_multimodal';

export interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
  isCustom?: boolean;
}

export interface ImageProviderPreset extends ProviderPreset {
  protocol: ImageProtocolType;
}

export const LLM_PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
  {
    id: 'siliconflow',
    label: '硅基流动',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
  },
  {
    id: 'dashscope',
    label: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
  },
  {
    id: 'gemini',
    label: 'Gemini 兼容',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-3.7-sonnet',
  },
  {
    id: 'custom',
    label: '自定义模型',
    baseUrl: '',
    defaultModel: '',
    isCustom: true,
  },
];

export const IMAGE_PROVIDER_PRESETS: ImageProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-image-1',
    protocol: 'openai_images',
  },
  {
    id: 'siliconflow',
    label: '硅基流动',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'black-forest-labs/FLUX.1-schnell',
    protocol: 'openai_images',
  },
  {
    id: 'gemini',
    label: 'Gemini 多模态',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.0-flash-exp-image-generation',
    protocol: 'chat_multimodal',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash-image-preview',
    protocol: 'chat_multimodal',
  },
  {
    id: 'custom',
    label: '自定义模型',
    baseUrl: '',
    defaultModel: '',
    protocol: 'openai_images',
    isCustom: true,
  },
];

export interface AppSettingsData {
  autoSave: boolean;
  useMockMode: boolean;
  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;
  imageBaseUrl: string;
  imageApiKey: string;
  imageModel: string;
  imageProtocol: ImageProtocolType;
  enableSnapping: boolean;
  showGridByDefault: boolean;
  exportIncludeNotes: boolean;
}

const DEFAULT_SETTINGS: AppSettingsData = {
  autoSave: true,
  useMockMode: false,
  llmBaseUrl: 'https://api.openai.com/v1',
  llmApiKey: '',
  llmModel: 'gpt-4o-mini',
  imageBaseUrl: 'https://api.openai.com/v1',
  imageApiKey: '',
  imageModel: 'gpt-image-1',
  imageProtocol: 'openai_images',
  enableSnapping: true,
  showGridByDefault: false,
  exportIncludeNotes: true,
};

interface SettingsState extends AppSettingsData {
  settingsOpen: boolean;
  settingsActiveTab: SettingsTabId;
  setSettingsOpen: (open: boolean) => void;
  setSettingsActiveTab: (tab: SettingsTabId) => void;
  openSettings: (tab?: SettingsTabId) => void;
  updateSettings: (patch: Partial<AppSettingsData>) => void;
  resetSettings: () => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      settingsOpen: false,
      settingsActiveTab: 'general',

      setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
      setSettingsActiveTab: (settingsActiveTab) => set({ settingsActiveTab }),
      openSettings: (tab = 'models') =>
        set({ settingsOpen: true, settingsActiveTab: tab }),
      updateSettings: (patch) => set((state) => ({ ...state, ...patch })),
      resetSettings: () => set((state) => ({ ...state, ...DEFAULT_SETTINGS })),
    }),
    {
      name: 'ppter-settings-v2',
      partialize: (state) => ({
        autoSave: state.autoSave,
        useMockMode: state.useMockMode,
        llmBaseUrl: state.llmBaseUrl,
        llmApiKey: state.llmApiKey,
        llmModel: state.llmModel,
        imageBaseUrl: state.imageBaseUrl,
        imageApiKey: state.imageApiKey,
        imageModel: state.imageModel,
        imageProtocol: state.imageProtocol,
        enableSnapping: state.enableSnapping,
        showGridByDefault: state.showGridByDefault,
        exportIncludeNotes: state.exportIncludeNotes,
      }),
    }
  )
);
