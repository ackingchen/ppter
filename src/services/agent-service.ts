import {
  createPastedMaterialSource,
  refineOutlineWithAI as refineMockOutline,
  relayoutSlideWithAI as relayoutMockSlide,
  streamBatchImageGeneration as streamMockBatchImages,
  streamDeckLayoutGeneration as streamMockDeckLayout,
  streamOutlineGeneration as streamMockOutline,
  type BatchImageSlotTarget,
} from '@/mocks/mock-agent-engine';
import { generateMockAssetKit } from './asset-kit-service';
import { generateRealDeckAssetKit, regenerateSingleKitAsset } from './asset-kit-runner';
import { parseUploadedMaterial } from './file-parser';
import { generateMockVisualCandidate } from '@/mocks/mock-image-generator';
import type { VisualArtPresetId } from '@/stores/image-gen.store';
import { useSettingsStore } from '@/stores/settings.store';
import type {
  AssetKitSlotKey,
  DeckAssetKit,
  DeckVisualDirection,
  ImageCandidate,
  PresentationDeck,
  Slide,
  SlicedKitAsset,
  ThemeConfig,
} from '@/types/deck';
import type { DeckOutline, SlideOutlineItem } from '@/types/outline';
import type { DesignMode, GenerationPreferences, MaterialSource } from '@/types/project';
import {
  executeAgentTool,
  getToolDisplayLabel,
  type AgentToolCallLog,
} from './agent-tools';
import {
  executeRealEditorInstruction,
  fetchAvailableModels,
  hasValidImageConfig,
  hasValidLlmConfig,
  refineRealOutlineWithAI,
  relayoutRealSlideWithAI,
  streamRealBatchImageGeneration,
  streamRealDeckLayoutGeneration,
  streamRealOutlineGeneration,
  testImageModelConnection,
  testLlmConnection,
  generateRealImageCandidates,
} from './real-agent-engine';

export {
  createPastedMaterialSource,
  parseUploadedMaterial,
  hasValidLlmConfig,
  hasValidImageConfig,
  fetchAvailableModels,
  testImageModelConnection,
  testLlmConnection,
};
export type { BatchImageSlotTarget };

export async function generateOutlineStream(
  materials: MaterialSource[],
  preferences: GenerationPreferences,
  onSlide: (deckTitle: string, narrativeSummary: string, slide: SlideOutlineItem) => void,
  signal?: AbortSignal,
  theme?: ThemeConfig,
  onVisualDirection?: (vd: DeckVisualDirection) => void
): Promise<void> {
  if (useSettingsStore.getState().useMockMode) {
    return streamMockOutline(materials, preferences, onSlide, signal, theme, onVisualDirection);
  }
  return streamRealOutlineGeneration(
    materials,
    preferences,
    onSlide,
    signal,
    theme,
    onVisualDirection
  );
}

export async function generateDeckAssetKit(
  direction: DeckVisualDirection,
  theme: ThemeConfig,
  callbacks: {
    onProgress?: (msg: string) => void;
    onAssetReady?: (
      key: AssetKitSlotKey,
      asset: SlicedKitAsset,
      rawSheets?: { artTitle?: string; uiSheet?: string }
    ) => void;
  },
  signal?: AbortSignal
): Promise<DeckAssetKit> {
  if (useSettingsStore.getState().useMockMode) {
    callbacks.onProgress?.(`Mock 模式：正在合成「${direction.artTitleText}」透明艺术字与国赛边框图集...`);
    await new Promise((r) => setTimeout(r, 420));
    const mockKit = generateMockAssetKit(direction);
    for (const [k, asset] of Object.entries(mockKit.assets) as Array<[AssetKitSlotKey, SlicedKitAsset]>) {
      callbacks.onAssetReady?.(k, asset);
    }
    return mockKit;
  }
  return generateRealDeckAssetKit(direction, theme, callbacks, signal);
}

export async function regenerateKitAssetItem(
  key: AssetKitSlotKey,
  direction: DeckVisualDirection,
  theme: ThemeConfig,
  customPrompt?: string,
  signal?: AbortSignal
): Promise<SlicedKitAsset> {
  if (useSettingsStore.getState().useMockMode) {
    await new Promise((r) => setTimeout(r, 360));
    const mockKit = generateMockAssetKit(direction);
    const asset = mockKit.assets[key];
    if (!asset) {
      throw new Error(`未找到 Mock 资产项: ${key}`);
    }
    return { ...asset, updatedAt: new Date().toISOString() };
  }
  return regenerateSingleKitAsset(key, direction, theme, customPrompt, signal);
}

export async function refineOutline(
  outline: DeckOutline,
  instruction: string,
  targetSlideId?: string
): Promise<DeckOutline> {
  if (useSettingsStore.getState().useMockMode) {
    return refineMockOutline(outline, instruction, targetSlideId);
  }
  return refineRealOutlineWithAI(outline, instruction, targetSlideId);
}

export async function generateDeckLayoutStream(
  outline: DeckOutline,
  theme: ThemeConfig,
  materials: MaterialSource[],
  onSlideReady: (slide: Slide, index: number, total: number) => void,
  signal?: AbortSignal,
  onToolEvent?: (log: AgentToolCallLog) => void,
  options?: {
    designMode?: DesignMode;
    assetKit?: DeckAssetKit;
    visualDirection?: DeckVisualDirection;
  }
): Promise<void> {
  if (useSettingsStore.getState().useMockMode) {
    return streamMockDeckLayout(outline, theme, materials, onSlideReady, signal, options);
  }
  return streamRealDeckLayoutGeneration(
    outline,
    theme,
    materials,
    onSlideReady,
    signal,
    onToolEvent,
    options
  );
}

export async function relayoutSlide(slide: Slide, theme: ThemeConfig): Promise<Slide> {
  if (useSettingsStore.getState().useMockMode) {
    return relayoutMockSlide(slide);
  }
  return relayoutRealSlideWithAI(slide, theme);
}

export async function runEditorChatInstruction(
  slide: Slide,
  instruction: string,
  deck: PresentationDeck,
  materials: MaterialSource[] = [],
  onToolEvent?: (log: AgentToolCallLog) => void
): Promise<{ slide: Slide; summary: string }> {
  if (useSettingsStore.getState().useMockMode) {
    // Mock 模式下也用本地内置工具演示真实叠层 / 加矢量 / 加配图 / 体检能力
    let workingSlide = slide;
    const ctx = {
      materials,
      theme: deck.theme,
      get currentSlide() {
        return workingSlide;
      },
      onSlideMutated: (next: Slide) => {
        workingSlide = next;
      },
    };
    const emitTool = (toolName: string, args: Record<string, unknown>) => {
      const id = `mock_tc_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      const res = executeAgentTool(toolName, args, ctx);
      onToolEvent?.({
        id,
        toolName,
        label: getToolDisplayLabel(toolName),
        summary: res.summary,
        status: 'done',
      });
      return res;
    };

    if (/点阵|底纹|圆环|箭头|叠层|配图|图|徽章/.test(instruction)) {
      const addElements: Array<Record<string, unknown>> = [];
      if (/点阵|底纹|背景|叠层/.test(instruction)) {
        const bgRes = emitTool('build_svg_widget', { kind: 'dot_grid_bg' });
        const bgWidget = bgRes.output as { svgCode: string; recommendedZIndex: number; recommendedOpacity: number };
        addElements.push({
          type: 'svg',
          name: '底层点阵装饰',
          x: 920,
          y: 136,
          width: 316,
          height: 210,
          zIndex: bgWidget.recommendedZIndex,
          opacity: bgWidget.recommendedOpacity,
          svgCode: bgWidget.svgCode,
        });
      }
      if (/箭头|上升|趋势/.test(instruction)) {
        const arrRes = emitTool('build_svg_widget', { kind: 'curved_up_arrow' });
        const arrWidget = arrRes.output as { svgCode: string; recommendedZIndex: number };
        addElements.push({
          type: 'svg',
          name: '上升趋势弧线箭头',
          x: 740,
          y: 146,
          width: 440,
          height: 100,
          zIndex: arrWidget.recommendedZIndex,
          svgCode: arrWidget.svgCode,
        });
      }
      if (/圆环|仪表|环/.test(instruction)) {
        const ringRes = emitTool('build_svg_widget', { kind: 'ring_gauge', percent: 88, label: '88%' });
        const ringWidget = ringRes.output as { svgCode: string; recommendedZIndex: number };
        addElements.push({
          type: 'svg',
          name: '悬浮进度环徽章',
          x: 1110,
          y: 560,
          width: 96,
          height: 96,
          zIndex: ringWidget.recommendedZIndex,
          svgCode: ringWidget.svgCode,
        });
      }
      if (/配图|加图|照片|插画/.test(instruction)) {
        addElements.push({
          type: 'image',
          name: '叠层场景辅图',
          x: 860,
          y: 440,
          width: 340,
          height: 210,
          zIndex: 26,
          placeholderRole: 'photo',
          prompt: `${slide.title} 真实业务场景写实配图，构图饱满、质感通透`,
        });
      }
      if (addElements.length === 0) {
        const badgeRes = emitTool('build_svg_widget', { kind: 'icon_badge', iconType: 'spark' });
        const badgeWidget = badgeRes.output as { svgCode: string; recommendedZIndex: number };
        addElements.push({
          type: 'svg',
          name: '高亮矢量徽章',
          x: 1140,
          y: 162,
          width: 52,
          height: 52,
          zIndex: badgeWidget.recommendedZIndex,
          svgCode: badgeWidget.svgCode,
        });
      }
      emitTool('mutate_slide_elements', { addElements });
      const checkRes = emitTool('inspect_slide_composition', { elements: workingSlide.elements });
      return {
        slide: workingSlide,
        summary: `已调用内置 SVG 与画布操控工具，为当前页叠加上 ${addElements.length} 个视觉元素（${checkRes.summary}）。`,
      };
    }

    return {
      slide,
      summary: '当前处于 Mock 演示模式；关闭 Mock 并配置 API Key 后可由大模型自主调用全套工具改稿（在 Mock 下发送“加点阵底纹和上升箭头”也可预览本地工具效果）。',
    };
  }
  return executeRealEditorInstruction(slide, instruction, deck, materials, onToolEvent);
}

export async function generateSingleSlotImages(
  slot: BatchImageSlotTarget,
  theme: ThemeConfig,
  globalConfig: {
    globalStylePreset: VisualArtPresetId;
    lockThemePalette: boolean;
    variantCount: 1 | 2 | 3;
  }
): Promise<ImageCandidate[]> {
  if (useSettingsStore.getState().useMockMode) {
    await new Promise((r) => setTimeout(r, 480));
    return Array.from({ length: globalConfig.variantCount }).map((_, idx) =>
      generateMockVisualCandidate({
        role: slot.role,
        prompt: slot.prompt,
        boundDataContext: slot.boundDataContext,
        width: slot.width,
        height: slot.height,
        theme,
        globalStylePreset: globalConfig.globalStylePreset,
        lockThemePalette: globalConfig.lockThemePalette,
        variantIndex: idx + Math.floor(Math.random() * 5),
      })
    );
  }
  return generateRealImageCandidates(slot, theme, globalConfig);
}

export async function generateBatchImagesStream(
  slots: BatchImageSlotTarget[],
  theme: ThemeConfig,
  globalConfig: {
    globalStylePreset: VisualArtPresetId;
    lockThemePalette: boolean;
    variantCount: 1 | 2 | 3;
  },
  callbacks: {
    onStatus: (slideId: string, target: 'background' | string, status: 'queued' | 'generating', progress: number) => void;
    onComplete: (slideId: string, target: 'background' | string, candidates: ImageCandidate[]) => void;
    onError: (slideId: string, target: 'background' | string, message: string) => void;
  },
  signal?: AbortSignal
): Promise<void> {
  if (useSettingsStore.getState().useMockMode) {
    return streamMockBatchImages(slots, theme, globalConfig, callbacks, signal);
  }
  return streamRealBatchImageGeneration(slots, theme, globalConfig, callbacks, signal);
}
