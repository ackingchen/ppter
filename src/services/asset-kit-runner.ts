import type {
  AssetKitSlotKey,
  DeckAssetKit,
  DeckVisualDirection,
  SlicedKitAsset,
  ThemeConfig,
} from '@/types/deck';
import { KIT_ASSET_LABELS } from './asset-kit-service';
import { matteSingleImageDataUrl, sliceAndMatteSpriteSheet } from './asset-matting';
import { generateRealImageCandidates } from './real-agent-engine';

const UI_SHEET_KEYS: AssetKitSlotKey[] = [
  'card_frame',
  'title_ribbon',
  'metric_pill',
  'bottom_stage',
];

/**
 * 调用真实生图 API（主适配 gpt-image-2.5）生成国赛资产包，并用前端 Canvas 自动抠图裁切成独立透明 PNG
 */
export async function generateRealDeckAssetKit(
  direction: DeckVisualDirection,
  theme: ThemeConfig,
  callbacks: {
    onProgress?: (msg: string) => void;
    onAssetReady?: (
      key: AssetKitSlotKey,
      asset: SlicedKitAsset,
      rawSheet?: { artTitle?: string; uiSheet?: string }
    ) => void;
  },
  signal?: AbortSignal
): Promise<DeckAssetKit> {
  const assets: Partial<Record<AssetKitSlotKey, SlicedKitAsset>> = {};
  const rawSheets: { artTitle?: string; uiSheet?: string } = {};
  const mattingMode = direction.isDarkTheme ? 'auto' : 'flood_light';
  const commonCfg = {
    globalStylePreset: 'match-template' as const,
    lockThemePalette: true,
    variantCount: 1 as const,
  };

  const makeSlotMeta = (
    role: 'background' | 'art_title' | 'ui_asset',
    prompt: string,
    width: number,
    height: number,
    boundDataContext: string[] = []
  ) => ({
    slideId: 'asset_kit',
    target: role,
    role,
    prompt,
    boundDataContext,
    width,
    height,
  });

  // Step A: 生成封面渐隐氛围大图 & 内页共享底图
  callbacks.onProgress?.('正在生成封面渐隐底图与内页统一氛围底纹...');
  const [coverRes, innerRes] = await Promise.allSettled([
    generateRealImageCandidates(
      makeSlotMeta('background', direction.coverBgPrompt, 1280, 720),
      theme,
      commonCfg,
      signal,
      undefined,
      { forceVariantCount: 1 }
    ),
    generateRealImageCandidates(
      makeSlotMeta('background', direction.innerBgPrompt, 1280, 720),
      theme,
      commonCfg,
      signal,
      undefined,
      { forceVariantCount: 1 }
    ),
  ]);

  const now = new Date().toISOString();
  if (coverRes.status === 'fulfilled' && coverRes.value[0]?.url) {
    const asset: SlicedKitAsset = {
      key: 'cover_bg',
      label: KIT_ASSET_LABELS.cover_bg,
      url: coverRes.value[0].url,
      width: 1280,
      height: 720,
      mattingMode: 'none',
      updatedAt: now,
    };
    assets.cover_bg = asset;
    callbacks.onAssetReady?.('cover_bg', asset);
  }

  if (innerRes.status === 'fulfilled' && innerRes.value[0]?.url) {
    const asset: SlicedKitAsset = {
      key: 'inner_bg',
      label: KIT_ASSET_LABELS.inner_bg,
      url: innerRes.value[0].url,
      width: 1280,
      height: 720,
      mattingMode: 'none',
      updatedAt: now,
    };
    assets.inner_bg = asset;
    callbacks.onAssetReady?.('inner_bg', asset);
  }

  if (signal?.aborted) {
    return { visualDirection: direction, status: 'partial', rawSheets, assets };
  }

  // Step B: 并行生成「封面/尾页艺术字」与「2×2 UI 容器资产图集」，随后前端 Canvas 自动抠图裁切
  callbacks.onProgress?.(
    `正在绘制「${direction.artTitleText}」艺术字与 2×2 UI 边框图集并自动抠图裁切...`
  );
  const [artRes, sheetRes] = await Promise.allSettled([
    generateRealImageCandidates(
      makeSlotMeta('art_title', direction.artTitlePrompt, 1280, 720, [direction.artTitleText]),
      theme,
      commonCfg,
      signal,
      undefined,
      { transparentBackground: true, forceVariantCount: 1 }
    ),
    generateRealImageCandidates(
      makeSlotMeta('ui_asset', direction.uiKitPrompt, 1024, 1024),
      theme,
      commonCfg,
      signal,
      undefined,
      { transparentBackground: true, forceVariantCount: 1 }
    ),
  ]);

  if (artRes.status === 'fulfilled' && artRes.value[0]?.url) {
    rawSheets.artTitle = artRes.value[0].url;
    try {
      const matted = await matteSingleImageDataUrl(
        artRes.value[0].url,
        mattingMode,
        direction.isDarkTheme
      );
      const artAsset: SlicedKitAsset = {
        key: 'art_title',
        label: KIT_ASSET_LABELS.art_title,
        url: matted.url,
        width: matted.width,
        height: matted.height,
        mattingMode: matted.appliedMode,
        updatedAt: new Date().toISOString(),
      };
      assets.art_title = artAsset;
      callbacks.onAssetReady?.('art_title', artAsset, rawSheets);
    } catch {
      const fallbackArt: SlicedKitAsset = {
        key: 'art_title',
        label: KIT_ASSET_LABELS.art_title,
        url: artRes.value[0].url,
        width: 1280,
        height: 720,
        mattingMode: 'none',
        updatedAt: new Date().toISOString(),
      };
      assets.art_title = fallbackArt;
      callbacks.onAssetReady?.('art_title', fallbackArt, rawSheets);
    }
  }

  if (sheetRes.status === 'fulfilled' && sheetRes.value[0]?.url) {
    rawSheets.uiSheet = sheetRes.value[0].url;
    try {
      const sliced = await sliceAndMatteSpriteSheet(sheetRes.value[0].url, {
        cols: 2,
        rows: 2,
        cellKeys: UI_SHEET_KEYS,
        cellLabels: KIT_ASSET_LABELS,
        mattingMode,
        isDarkTheme: direction.isDarkTheme,
      });
      for (const k of UI_SHEET_KEYS) {
        const slicedItem = sliced[k];
        if (slicedItem) {
          assets[k] = slicedItem;
          callbacks.onAssetReady?.(k, slicedItem, rawSheets);
        }
      }
    } catch (err) {
      console.warn('[PPTer] 2x2 UI 资产图集自动裁切失败:', err);
    }
  }

  const readyCount = Object.keys(assets).length;
  return {
    visualDirection: direction,
    status: readyCount >= 6 ? 'ready' : readyCount > 0 ? 'partial' : 'error',
    rawSheets,
    assets,
  };
}

/**
 * 单独重绘资产包中的某一项并返回透明抠图结果
 */
export async function regenerateSingleKitAsset(
  key: AssetKitSlotKey,
  direction: DeckVisualDirection,
  theme: ThemeConfig,
  customPrompt?: string,
  signal?: AbortSignal
): Promise<SlicedKitAsset> {
  const commonCfg = {
    globalStylePreset: 'match-template' as const,
    lockThemePalette: true,
    variantCount: 1 as const,
  };
  const mattingMode = direction.isDarkTheme ? 'auto' : 'flood_light';
  const bgHint = direction.isDarkTheme
    ? 'isolated cleanly on pure uniform pitch-black #000000 background'
    : 'isolated cleanly on pure uniform pure white #FFFFFF background';

  if (key === 'cover_bg' || key === 'inner_bg') {
    const prompt =
      customPrompt || (key === 'cover_bg' ? direction.coverBgPrompt : direction.innerBgPrompt);
    const res = await generateRealImageCandidates(
      {
        slideId: 'asset_kit',
        target: key,
        role: 'background',
        prompt,
        boundDataContext: [],
        width: 1280,
        height: 720,
      },
      theme,
      commonCfg,
      signal,
      undefined,
      { forceVariantCount: 1 }
    );
    return {
      key,
      label: KIT_ASSET_LABELS[key],
      url: res[0].url,
      width: 1280,
      height: 720,
      mattingMode: 'none',
      updatedAt: new Date().toISOString(),
    };
  }

  if (key === 'art_title') {
    const res = await generateRealImageCandidates(
      {
        slideId: 'asset_kit',
        target: key,
        role: 'art_title',
        prompt: customPrompt || direction.artTitlePrompt,
        boundDataContext: [direction.artTitleText],
        width: 1280,
        height: 720,
      },
      theme,
      commonCfg,
      signal,
      undefined,
      { transparentBackground: true, forceVariantCount: 1 }
    );
    const matted = await matteSingleImageDataUrl(res[0].url, mattingMode, direction.isDarkTheme);
    return {
      key: 'art_title',
      label: KIT_ASSET_LABELS.art_title,
      url: matted.url,
      width: matted.width,
      height: matted.height,
      mattingMode: matted.appliedMode,
      updatedAt: new Date().toISOString(),
    };
  }

  const promptMap: Record<
    Exclude<AssetKitSlotKey, 'art_title' | 'cover_bg' | 'inner_bg'>,
    { prompt: string; w: number; h: number }
  > = {
    card_frame: {
      prompt: `Single luxury beveled rectangular UI card frame border with wide completely empty interior space, ${direction.materialTextureDesc}, ZERO text, ${bgHint}`,
      w: 560,
      h: 400,
    },
    title_ribbon: {
      prompt: `Single sleek horizontal asymmetric title ribbon banner ornament, ${direction.materialTextureDesc}, ZERO text, ${bgHint}`,
      w: 640,
      h: 120,
    },
    metric_pill: {
      prompt: `Single chamfered horizontal metric badge pill frame, ${direction.materialTextureDesc}, ZERO text, ${bgHint}`,
      w: 440,
      h: 110,
    },
    bottom_stage: {
      prompt: `Single wide futuristic glowing oval pedestal / curved light stage base ornament, ${direction.materialTextureDesc}, ZERO text, ${bgHint}`,
      w: 1120,
      h: 200,
    },
  };
  const spec = promptMap[key];
  const res = await generateRealImageCandidates(
    {
      slideId: 'asset_kit',
      target: key,
      role: 'ui_asset',
      prompt: customPrompt || spec.prompt,
      boundDataContext: [],
      width: spec.w,
      height: spec.h,
    },
    theme,
    commonCfg,
    signal,
    undefined,
    { transparentBackground: true, forceVariantCount: 1 }
  );
  const matted = await matteSingleImageDataUrl(res[0].url, mattingMode, direction.isDarkTheme);
  return {
    key,
    label: KIT_ASSET_LABELS[key],
    url: matted.url,
    width: matted.width,
    height: matted.height,
    mattingMode: matted.appliedMode,
    updatedAt: new Date().toISOString(),
  };
}
