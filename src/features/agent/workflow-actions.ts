import {
  generateBatchImagesStream,
  generateDeckAssetKit,
  generateDeckLayoutStream,
  hasValidImageConfig,
} from '@/services/agent-service';
import {
  buildThemeFromVisualDirection,
  inferFallbackVisualDirection,
} from '@/services/asset-kit-service';
import { useAgentChatStore } from '@/stores/agent-chat.store';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import { useImageGenStore } from '@/stores/image-gen.store';
import { resolveThemeById, useProjectStore } from '@/stores/project.store';
import { useSettingsStore } from '@/stores/settings.store';
import { collectDeckVisualSlots } from '@/features/visual-gen/VisualGenDrawer';

export async function confirmOutlineAndBuildLayout(): Promise<void> {
  const projectState = useProjectStore.getState();
  if (projectState.layoutStreaming) return;
  const { outline, templateId, customThemes, materials, preferences } = projectState;
  if (!outline || outline.slides.length === 0) return;

  const designMode = preferences.designMode ?? 'competition-kit';
  const isCompetitionKit = designMode !== 'minimal-classic';
  const baseTheme = resolveThemeById(templateId, customThemes);
  const materialsSummaryText = materials
    .flatMap((m) => m.chunks.filter((c) => c.selected).map((c) => `${c.title || ''} ${c.content}`))
    .join('\n')
    .slice(0, 2000);

  const visualDirection = isCompetitionKit
    ? outline.visualDirection ??
      inferFallbackVisualDirection(outline.deckTitle, materialsSummaryText, preferences, baseTheme)
    : undefined;

  const theme =
    isCompetitionKit && visualDirection
      ? baseTheme.isCustomTemplate
        ? baseTheme
        : buildThemeFromVisualDirection(visualDirection, baseTheme)
      : baseTheme;

  const confirmedOutline = {
    ...outline,
    ...(visualDirection ? { visualDirection } : {}),
    confirmedAt: new Date().toISOString(),
  };

  projectState.setOutline(confirmedOutline);
  useDeckStore.getState().setDeck({
    id: `deck_${Date.now()}`,
    title: confirmedOutline.deckTitle,
    logicalWidth: 1280,
    logicalHeight: 720,
    designMode,
    theme,
    ...(visualDirection
      ? {
          assetKit: {
            visualDirection,
            status: 'idle',
            assets: {},
          },
        }
      : {}),
    slides: [],
  });

  const editorUI = useEditorUIStore.getState();
  editorUI.setVisualPanelOpen(false);
  projectState.setLayoutStreaming(true);
  projectState.setStage('layout_edit');

  const chatStore = useAgentChatStore.getState();
  const useMock = useSettingsStore.getState().useMockMode;
  const canAutoBuildKit = isCompetitionKit && visualDirection && (useMock || hasValidImageConfig());

  const msgId = chatStore.addMessage({
    role: 'assistant',
    content: canAutoBuildKit
      ? `已确认 ${confirmedOutline.slides.length} 页大纲！正在启动「国赛高定视觉引擎」为项目「${visualDirection!.artTitleText}」生成透明艺术字、统一氛围底图与 2×2 UI 边框图集，随后拼装全部可编辑页面...`
      : `已确认 ${confirmedOutline.slides.length} 页大纲，正在按「${theme.name}」母版流式生成页面结构与视觉占位区域...`,
    card: {
      type: 'layout_stage',
      title: canAutoBuildKit ? '国赛资产包生成与页面拼装中' : '页面布局生成中',
      subtitle: canAutoBuildKit
        ? '正在生图并自动抠图裁切透明边框与艺术字'
        : '图片与信息图已先生成可自由缩放编辑的语义占位区',
      status: 'running',
    },
  });

  try {
    let activeAssetKit = useDeckStore.getState().deck?.assetKit;
    if (canAutoBuildKit && visualDirection) {
      useDeckStore.getState().setAssetKit({
        visualDirection,
        status: 'generating',
        assets: {},
      });
      activeAssetKit = await generateDeckAssetKit(visualDirection, theme, {
        onProgress: (progressText) => {
          useAgentChatStore.getState().updateMessageById(msgId, {
            card: {
              type: 'layout_stage',
              title: '国赛资产包生成与自动抠图中',
              subtitle: progressText,
              status: 'running',
            },
          });
        },
        onAssetReady: (key, asset, rawSheets) => {
          useDeckStore.getState().upsertKitAsset(key, asset, rawSheets);
        },
      });
      useDeckStore.getState().setAssetKit(activeAssetKit);
    }

    let firstId: string | null = null;
    await generateDeckLayoutStream(
      confirmedOutline,
      theme,
      materials,
      (slide) => {
        useDeckStore.getState().upsertStreamedSlide(slide);
        if (!firstId) {
          firstId = slide.id;
          useEditorUIStore.getState().setActiveSlideId(slide.id);
        }
      },
      undefined,
      (log) => {
        useAgentChatStore.getState().appendToolCallToMessage(msgId, log);
      },
      {
        designMode,
        assetKit: useDeckStore.getState().deck?.assetKit ?? activeAssetKit,
        visualDirection,
      }
    );

    const deck = useDeckStore.getState().deck;
    const kitCount = deck?.assetKit ? Object.keys(deck.assetKit.assets).length : 0;
    const slotCount = deck ? collectDeckVisualSlots(deck.slides).length : 0;
    useAgentChatStore.getState().updateMessageById(msgId, {
      content: isCompetitionKit
        ? `已完成全部 ${confirmedOutline.slides.length} 页国赛高定排版${
            kitCount > 0 ? `（已自动抠图挂载 ${kitCount} 项透明视觉资产` : '（尚未配置生图接口，可在阶段 4 配置后一键补全资产包'
          }，另有 ${slotCount} 个单页专属实景/配图槽位）。你可以自由拖拽调整艺术字、修改高亮正文或进入 Stage 4 补全单页配图。`
        : `已完成全部 ${confirmedOutline.slides.length} 页结构化布局（含 ${slotCount} 个 AI 视觉占位区）。你可以在右侧画布像原生 PPT 一样拖拽、改字或调整占位提示词，确认无误后进入生图。`,
      card: {
        type: 'layout_stage',
        title: `已就绪 ${confirmedOutline.slides.length} 页布局`,
        subtitle:
          kitCount > 0
            ? `${kitCount} 项透明资产已挂载 · ${slotCount} 个单页专属槽位待生成`
            : `包含 ${slotCount} 个待生成视觉占位区`,
        status: 'done',
      },
    });
  } catch (err) {
    useAgentChatStore.getState().updateMessageById(msgId, {
      content: `页面布局生成失败：${(err as Error).message || '请检查模型或接口配置'}`,
      card: {
        type: 'layout_stage',
        title: '布局生成失败',
        subtitle: '请检查设置后重试',
        status: 'done',
      },
    });
  } finally {
    useProjectStore.getState().setLayoutStreaming(false);
  }
}

export function enterVisualGenStage(autoStartBatch = false): void {
  const projectState = useProjectStore.getState();
  const editorUI = useEditorUIStore.getState();
  projectState.setStage('visual_gen');
  editorUI.setVisualPanelOpen(true);

  const deck = useDeckStore.getState().deck;
  const slots = deck ? collectDeckVisualSlots(deck.slides) : [];
  const pending = slots.filter((s) => !s.hasImage);

  const chatStore = useAgentChatStore.getState();
  const existingVisualMsg = chatStore.messages.find((m) => m.card?.type === 'visual_stage');
  if (!existingVisualMsg) {
    chatStore.addMessage({
      role: 'assistant',
      content:
        pending.length > 0
          ? `已进入视觉生成阶段，共识别到 ${pending.length} 个占位槽位（含页面背景、数据信息图与插画）。我将结合各页绑定资料与统一画风为您生成并替换。`
          : '所有页面视觉槽位均已生成，可继续选中图片进行单张重绘、候选图切换或蒙层调优。',
      card: {
        type: 'visual_stage',
        title: 'AI 视觉生图替换',
        subtitle: `${slots.length - pending.length} / ${slots.length} 槽位已替换`,
        status: pending.length === 0 ? 'done' : 'running',
      },
    });
  }

  if (autoStartBatch && pending.length > 0 && deck) {
    const imgGen = useImageGenStore.getState();
    if (imgGen.isBatchRunning) return;
    const ctrl = new AbortController();
    imgGen.startBatch(ctrl);
    generateBatchImagesStream(
      pending,
      deck.theme,
      {
        globalStylePreset: imgGen.globalStylePreset,
        lockThemePalette: imgGen.lockThemePalette,
        variantCount: imgGen.variantCount,
      },
      {
        onStatus: (sId, t, status, p) =>
          useDeckStore.getState().setSlotImageStatus(sId, t, status, p),
        onComplete: (sId, t, cands) =>
          useDeckStore.getState().completeSlotImage(sId, t, cands),
        onError: (sId, t, msg) =>
          useDeckStore.getState().setSlotImageStatus(sId, t, 'failed', 0, msg),
      },
      ctrl.signal
    ).finally(() => {
      useImageGenStore.getState().finishBatch();
    });
  }
}
