import React, { useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Scissors,
  Sparkles,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  generateBatchImagesStream,
  generateDeckAssetKit,
  regenerateKitAssetItem,
  type BatchImageSlotTarget,
} from '@/services/agent-service';
import { KIT_ASSET_LABELS } from '@/services/asset-kit-service';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import {
  VISUAL_ART_PRESETS,
  useImageGenStore,
  type VisualArtPresetId,
} from '@/stores/image-gen.store';
import type {
  AssetKitSlotKey,
  ImageGenerationStatus,
  PlaceholderRole,
} from '@/types/deck';

interface SlotListItem extends BatchImageSlotTarget {
  slideOrder: number;
  slideTitle: string;
  slotName: string;
  status: ImageGenerationStatus;
  errorMessage?: string;
  hasImage: boolean;
}

export function collectDeckVisualSlots(
  deckSlides: NonNullable<ReturnType<typeof useDeckStore.getState>['deck']>['slides']
): SlotListItem[] {
  const items: SlotListItem[] = [];
  const sorted = [...deckSlides].sort((a, b) => a.order - b.order);

  for (const slide of sorted) {
    if (
      (slide.background.type === 'image_placeholder' || slide.background.type === 'image') &&
      slide.background.imageSlot &&
      !slide.background.imageSlot.assetKitKey
    ) {
      const slot = slide.background.imageSlot;
      items.push({
        slideId: slide.id,
        target: 'background',
        slideOrder: slide.order,
        slideTitle: slide.title,
        slotName: '页面背景视觉',
        role: slot.placeholderMeta.role,
        prompt: slot.placeholderMeta.prompt,
        boundDataContext: slot.placeholderMeta.boundDataContext,
        width: 1280,
        height: 720,
        status: slot.generationStatus,
        errorMessage: slot.errorMessage,
        hasImage: slot.sourceMode !== 'placeholder' && Boolean(slot.imageUrl),
      });
    }

    for (const el of slide.elements) {
      if (el.type === 'image' && !el.assetKitKey) {
        items.push({
          slideId: slide.id,
          target: el.id,
          slideOrder: slide.order,
          slideTitle: slide.title,
          slotName: el.name,
          role: el.placeholderMeta.role,
          prompt: el.placeholderMeta.prompt,
          boundDataContext: el.placeholderMeta.boundDataContext,
          width: el.width,
          height: el.height,
          status: el.generationStatus,
          errorMessage: el.errorMessage,
          hasImage: el.sourceMode !== 'placeholder' && Boolean(el.imageUrl),
        });
      }
    }
  }
  return items;
}

const ROLE_TAG: Record<PlaceholderRole, string> = {
  background: '背景',
  illustration: '插画',
  data_visual: '数据图',
  photo: '摄影',
  diagram: '架构图',
  art_title: '艺术字',
  ui_asset: 'UI 边框',
};

const KIT_KEYS_ORDER: AssetKitSlotKey[] = [
  'art_title',
  'cover_bg',
  'inner_bg',
  'card_frame',
  'title_ribbon',
  'metric_pill',
  'bottom_stage',
];

export function VisualGenDrawer() {
  const deck = useDeckStore((s) => s.deck);
  const setSlotImageStatus = useDeckStore((s) => s.setSlotImageStatus);
  const completeSlotImage = useDeckStore((s) => s.completeSlotImage);
  const setAssetKit = useDeckStore((s) => s.setAssetKit);
  const upsertKitAsset = useDeckStore((s) => s.upsertKitAsset);

  const [kitBusyKey, setKitBusyKey] = useState<AssetKitSlotKey | 'all' | null>(null);
  const [kitStatusNote, setKitStatusNote] = useState<string>('');
  const [kitError, setKitError] = useState<string | null>(null);

  const activeSlideId = useEditorUIStore((s) => s.activeSlideId);
  const setActiveSlideId = useEditorUIStore((s) => s.setActiveSlideId);
  const setSelectedElementIds = useEditorUIStore((s) => s.setSelectedElementIds);
  const selectBackground = useEditorUIStore((s) => s.selectBackground);
  const setVisualPanelOpen = useEditorUIStore((s) => s.setVisualPanelOpen);

  const globalStylePreset = useImageGenStore((s) => s.globalStylePreset);
  const lockThemePalette = useImageGenStore((s) => s.lockThemePalette);
  const variantCount = useImageGenStore((s) => s.variantCount);
  const isBatchRunning = useImageGenStore((s) => s.isBatchRunning);
  const setGlobalStylePreset = useImageGenStore((s) => s.setGlobalStylePreset);
  const setLockThemePalette = useImageGenStore((s) => s.setLockThemePalette);
  const setVariantCount = useImageGenStore((s) => s.setVariantCount);
  const startBatch = useImageGenStore((s) => s.startBatch);
  const pauseBatch = useImageGenStore((s) => s.pauseBatch);
  const finishBatch = useImageGenStore((s) => s.finishBatch);

  if (!deck) return null;

  const allSlots = collectDeckVisualSlots(deck.slides);
  const completedCount = allSlots.filter((s) => s.hasImage).length;
  const pendingSlots = allSlots.filter((s) => !s.hasImage);
  const progressPct =
    allSlots.length === 0 ? 100 : Math.round((completedCount / allSlots.length) * 100);

  const runBatchFor = async (targets: SlotListItem[]) => {
    if (targets.length === 0) return;
    const ctrl = new AbortController();
    startBatch(ctrl);
    try {
      await generateBatchImagesStream(
        targets,
        deck.theme,
        { globalStylePreset, lockThemePalette, variantCount },
        {
          onStatus: (slideId, target, status, progress) => {
            setSlotImageStatus(slideId, target, status, progress);
          },
          onComplete: (slideId, target, candidates) => {
            completeSlotImage(slideId, target, candidates);
          },
          onError: (slideId, target, msg) => {
            setSlotImageStatus(slideId, target, 'failed', 0, msg);
          },
        },
        ctrl.signal
      );
    } finally {
      finishBatch();
    }
  };

  const handleRebuildFullAssetKit = async () => {
    if (!deck.assetKit || kitBusyKey) return;
    setKitError(null);
    setKitBusyKey('all');
    setKitStatusNote('正在调用生图与自动抠图引擎...');
    try {
      const nextKit = await generateDeckAssetKit(deck.assetKit.visualDirection, deck.theme, {
        onProgress: (msg) => setKitStatusNote(msg),
        onAssetReady: (k, asset, rawSheets) => {
          upsertKitAsset(k, asset, rawSheets);
        },
      });
      setAssetKit(nextKit);
      setKitStatusNote('');
    } catch (err) {
      setKitError((err as Error).message || '资产包生成失败');
    } finally {
      setKitBusyKey(null);
    }
  };

  const handleRegenerateSingleKitItem = async (key: AssetKitSlotKey) => {
    if (!deck.assetKit || kitBusyKey) return;
    setKitError(null);
    setKitBusyKey(key);
    try {
      const nextAsset = await regenerateKitAssetItem(
        key,
        deck.assetKit.visualDirection,
        deck.theme
      );
      upsertKitAsset(key, nextAsset);
    } catch (err) {
      setKitError((err as Error).message || `重绘 ${KIT_ASSET_LABELS[key]} 失败`);
    } finally {
      setKitBusyKey(null);
    }
  };

  return (
    <aside className="w-[264px] xl:w-76 shrink-0 border-l bg-background flex flex-col min-h-0 overflow-hidden">
      <div className="px-3.5 py-2.5 border-b flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-4 w-4 text-primary" />
          <span className="text-xs font-semibold">AI 视觉生图控制台</span>
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => setVisualPanelOpen(false)}
          title="关闭控制台"
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Global Style & Batch Controls */}
      <div className="p-3.5 border-b space-y-3 bg-muted/20">
        <div className="space-y-1">
          <Label>全局统一画风</Label>
          <Select
            value={globalStylePreset}
            onValueChange={(v) => setGlobalStylePreset(v as VisualArtPresetId)}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {VISUAL_ART_PRESETS.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {globalStylePreset === 'match-template' && (
            <p className="text-[11px] leading-snug text-muted-foreground pt-0.5">
              当前绑定：{deck.theme.name}
              {deck.theme.styleProfile?.aestheticName
                ? ` · ${deck.theme.styleProfile.aestheticName}`
                : ''}
              {deck.theme.styleProfile?.extractedByVision ? '（AI 视觉提取）' : ''}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">锁定母版配色生成</span>
          <Switch checked={lockThemePalette} onCheckedChange={setLockThemePalette} />
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">每槽位候选图数量</span>
          <Select
            value={String(variantCount)}
            onValueChange={(v) => setVariantCount(Number(v) as 1 | 2 | 3)}
          >
            <SelectTrigger className="h-7 w-28 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">1 张</SelectItem>
              <SelectItem value="2">2 张 (A/B)</SelectItem>
              <SelectItem value="3">3 张</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">替换进度</span>
            <span className="font-mono font-medium">
              {completedCount} / {allSlots.length}
            </span>
          </div>
          <Progress value={progressPct} />
        </div>

        <div className="flex gap-2">
          {isBatchRunning ? (
            <Button variant="destructive" size="sm" className="w-full" onClick={pauseBatch}>
              <Pause className="h-3.5 w-3.5" />
              暂停批量生图
            </Button>
          ) : (
            <>
              <Button
                size="sm"
                className="flex-1"
                disabled={pendingSlots.length === 0}
                onClick={() => runBatchFor(pendingSlots)}
              >
                <Play className="h-3.5 w-3.5" />
                {pendingSlots.length === 0
                  ? '全部已生成'
                  : `生成剩余 (${pendingSlots.length})`}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={allSlots.length === 0}
                onClick={() => runBatchFor(allSlots)}
                title="全部重新生成"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Global Asset Kit (Competition Transparent PNG Assets) */}
      {deck.assetKit && (
        <div className="px-3.5 py-2.5 border-b space-y-2 bg-muted/10">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Scissors className="h-3.5 w-3.5 text-amber-500 shrink-0" />
              <span className="text-xs font-semibold truncate">国赛透明资产包</span>
              <Badge variant="outline" className="text-[10px] px-1 py-0 font-mono">
                {Object.keys(deck.assetKit.assets).length}/{KIT_KEYS_ORDER.length}
              </Badge>
            </div>
            <Button
              variant="outline"
              size="xs"
              disabled={kitBusyKey !== null || isBatchRunning}
              onClick={handleRebuildFullAssetKit}
              className="h-6 text-[11px] gap-1"
            >
              {kitBusyKey === 'all' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              {Object.keys(deck.assetKit.assets).length === 0 ? '生成资产包' : '整包重绘'}
            </Button>
          </div>

          {kitStatusNote && (
            <p className="text-[10px] text-muted-foreground leading-tight">{kitStatusNote}</p>
          )}
          {kitError && (
            <p className="text-[10px] text-destructive leading-tight">{kitError}</p>
          )}

          <div className="grid grid-cols-4 gap-1.5">
            {KIT_KEYS_ORDER.map((k) => {
              const item = deck.assetKit?.assets?.[k];
              const isBusy = kitBusyKey === k || kitBusyKey === 'all';
              return (
                <div
                  key={k}
                  className="group relative rounded border bg-background overflow-hidden flex flex-col"
                  title={`${KIT_ASSET_LABELS[k]}${item ? ` (${item.mattingMode})` : ' · 待生成'}`}
                >
                  <div
                    className="h-10 w-full flex items-center justify-center p-1"
                    style={{
                      backgroundImage:
                        'linear-gradient(45deg, #f4f4f5 25%, transparent 25%), linear-gradient(-45deg, #f4f4f5 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #f4f4f5 75%), linear-gradient(-45deg, transparent 75%, #f4f4f5 75%)',
                      backgroundSize: '8px 8px',
                      backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0px',
                    }}
                  >
                    {item?.url ? (
                      <img
                        src={item.url}
                        alt={KIT_ASSET_LABELS[k]}
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-[9px] text-muted-foreground">待生成</span>
                    )}
                  </div>
                  <div className="px-1 py-0.5 text-[9px] text-center truncate bg-muted/40 border-t">
                    {KIT_ASSET_LABELS[k].slice(0, 4)}
                  </div>
                  <button
                    type="button"
                    disabled={isBusy || isBatchRunning}
                    onClick={() => handleRegenerateSingleKitItem(k)}
                    title={`重绘 ${KIT_ASSET_LABELS[k]}`}
                    className="absolute top-0.5 right-0.5 h-4 w-4 rounded bg-background/90 border flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                  >
                    {isBusy ? (
                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-2.5 w-2.5" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Slot Queue List */}
      <ScrollArea className="flex-1 [&>div>div]:!block">
        <div className="p-2.5 space-y-1.5 w-full min-w-0">
          {allSlots.map((slot) => {
            const isCurrentSlide = slot.slideId === activeSlideId;
            return (
              <div
                key={`${slot.slideId}-${slot.target}`}
                onClick={() => {
                  setActiveSlideId(slot.slideId);
                  if (slot.target === 'background') {
                    selectBackground();
                  } else {
                    setSelectedElementIds([slot.target]);
                  }
                }}
                className={cn(
                  'rounded-lg border p-2.5 cursor-pointer transition-colors space-y-1.5 w-full min-w-0 overflow-hidden',
                  isCurrentSlide ? 'bg-accent/50 border-primary/50' : 'hover:bg-muted/40'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Badge variant="outline" className="font-mono text-[10px] px-1 py-0">
                      P{slot.slideOrder + 1}
                    </Badge>
                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                      {ROLE_TAG[slot.role]}
                    </Badge>
                    <span className="text-xs font-medium truncate">{slot.slotName}</span>
                  </div>

                  {slot.status === 'generating' || slot.status === 'queued' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                  ) : slot.hasImage ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      disabled={isBatchRunning}
                      onClick={(e) => {
                        e.stopPropagation();
                        runBatchFor([slot]);
                      }}
                      title="单独生成此槽位"
                    >
                      <Sparkles className="h-3 w-3" />
                    </Button>
                  )}
                </div>

                <p className="text-[11px] text-muted-foreground line-clamp-2">{slot.prompt}</p>

                {slot.status === 'failed' && slot.errorMessage && (
                  <p className="text-[10px] text-destructive line-clamp-2">
                    失败：{slot.errorMessage}
                  </p>
                )}

                {slot.boundDataContext.length > 0 && (
                  <div className="text-[10px] text-emerald-700 dark:text-emerald-400 truncate">
                    绑定数据：{slot.boundDataContext.join(' · ')}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </ScrollArea>
    </aside>
  );
}
