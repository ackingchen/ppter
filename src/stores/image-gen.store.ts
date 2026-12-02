import { create } from 'zustand';

export type VisualArtPresetId =
  | 'match-template'
  | 'minimal-3d'
  | 'editorial-vector'
  | 'photo-cinematic'
  | 'tech-blueprint'
  | 'warm-watercolor';

export interface VisualArtPreset {
  id: VisualArtPresetId;
  label: string;
  description: string;
  promptSuffix: string;
}

export const VISUAL_ART_PRESETS: VisualArtPreset[] = [
  {
    id: 'match-template',
    label: '跟随所选模板风格 (推荐)',
    description: '自动同步当前模板的视觉画风、光影材质与配色语言',
    promptSuffix: '',
  },
  {
    id: 'minimal-3d',
    label: '极简商业 3D',
    description: '磨砂玻璃、柔和光影与克制几何体',
    promptSuffix: 'minimalist 3D isometric glassmorphism, clean studio lighting',
  },
  {
    id: 'editorial-vector',
    label: '现代扁平插画',
    description: '高对比杂志风矢量构图与清晰信息层次',
    promptSuffix: 'modern editorial vector illustration, crisp Swiss grid composition',
  },
  {
    id: 'photo-cinematic',
    label: '电影级写实摄影',
    description: '真实商业空间、景深光影与高级质感',
    promptSuffix: 'cinematic architectural photography, shallow depth of field, natural rim light',
  },
  {
    id: 'tech-blueprint',
    label: '科技蓝图数据风',
    description: '精密网格、拓扑线条与高信息密度图表视觉',
    promptSuffix: 'precision tech blueprint, clean data infographic aesthetic, subtle grid',
  },
  {
    id: 'warm-watercolor',
    label: '人文水彩手绘',
    description: '温润纸面肌理与自然有机笔触',
    promptSuffix: 'refined modern watercolor texture, organic editorial brushwork',
  },
];

interface ImageGenState {
  globalStylePreset: VisualArtPresetId;
  lockThemePalette: boolean;
  variantCount: 1 | 2 | 3;
  isBatchRunning: boolean;
  isPaused: boolean;
  abortController: AbortController | null;

  setGlobalStylePreset: (preset: VisualArtPresetId) => void;
  setLockThemePalette: (locked: boolean) => void;
  setVariantCount: (count: 1 | 2 | 3) => void;
  startBatch: (controller: AbortController) => void;
  pauseBatch: () => void;
  finishBatch: () => void;
}

export const useImageGenStore = create<ImageGenState>((set, get) => ({
  globalStylePreset: 'match-template',
  lockThemePalette: true,
  variantCount: 2,
  isBatchRunning: false,
  isPaused: false,
  abortController: null,

  setGlobalStylePreset: (globalStylePreset) => set({ globalStylePreset }),
  setLockThemePalette: (lockThemePalette) => set({ lockThemePalette }),
  setVariantCount: (variantCount) => set({ variantCount }),

  startBatch: (controller) => set({ isBatchRunning: true, isPaused: false, abortController: controller }),

  pauseBatch: () => {
    const ctrl = get().abortController;
    if (ctrl) ctrl.abort();
    set({ isBatchRunning: false, isPaused: true, abortController: null });
  },

  finishBatch: () => set({ isBatchRunning: false, isPaused: false, abortController: null }),
}));
