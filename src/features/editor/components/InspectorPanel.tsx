import React, { useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Copy,
  Eye,
  Loader2,
  Palette,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { generateSingleSlotImages } from '@/services/agent-service';
import { THEME_TEMPLATES } from '@/mocks/templates';
import { useAgentChatStore } from '@/stores/agent-chat.store';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import { useImageGenStore } from '@/stores/image-gen.store';
import { useProjectStore } from '@/stores/project.store';
import type { ImageElement, PlaceholderRole } from '@/types/deck';
import { LayerPanel } from './LayerPanel';

export function InspectorPanel() {
  const materials = useProjectStore((s) => s.materials);
  const customThemes = useProjectStore((s) => s.customThemes);
  const deck = useDeckStore((s) => s.deck);
  const updateElement = useDeckStore((s) => s.updateElement);
  const deleteElements = useDeckStore((s) => s.deleteElements);
  const duplicateElements = useDeckStore((s) => s.duplicateElements);
  const updateSlideBackground = useDeckStore((s) => s.updateSlideBackground);
  const applyThemeToDeck = useDeckStore((s) => s.applyThemeToDeck);
  const completeSlotImage = useDeckStore((s) => s.completeSlotImage);
  const setSlotImageStatus = useDeckStore((s) => s.setSlotImageStatus);
  const setActiveCandidate = useDeckStore((s) => s.setActiveCandidate);
  const toggleChartAndDataVisual = useDeckStore((s) => s.toggleChartAndDataVisual);

  const activeSlideId = useEditorUIStore((s) => s.activeSlideId);
  const selectedElementIds = useEditorUIStore((s) => s.selectedElementIds);
  const setSelectedElementIds = useEditorUIStore((s) => s.setSelectedElementIds);
  const beforeAfterPreviewIds = useEditorUIStore((s) => s.beforeAfterPreviewIds);
  const toggleBeforeAfter = useEditorUIStore((s) => s.toggleBeforeAfter);

  const setInspectorOpen = useAgentChatStore((s) => s.setInspectorOpen);

  const globalStylePreset = useImageGenStore((s) => s.globalStylePreset);
  const lockThemePalette = useImageGenStore((s) => s.lockThemePalette);
  const variantCount = useImageGenStore((s) => s.variantCount);

  const [panelTab, setPanelTab] = useState<'props' | 'layers'>('props');
  const [regenLoading, setRegenLoading] = useState(false);
  const replaceUploadRef = useRef<HTMLInputElement>(null);

  if (!deck) return null;
  const activeSlide = deck.slides.find((s) => s.id === activeSlideId);
  if (!activeSlide) return null;

  const selectedElements = activeSlide.elements.filter((e) => selectedElementIds.includes(e.id));
  const single = selectedElements.length === 1 ? selectedElements[0] : null;
  const allChunks = materials.flatMap((m) => m.chunks);

  const handleRegenerateSingle = async (target: 'background' | ImageElement) => {
    setRegenLoading(true);
    const targetKey = target === 'background' ? 'background' : target.id;
    const slot = target === 'background' ? activeSlide.background.imageSlot : target;
    if (!slot) {
      setRegenLoading(false);
      return;
    }

    setSlotImageStatus(activeSlide.id, targetKey, 'generating', 45);
    try {
      const candidates = await generateSingleSlotImages(
        {
          slideId: activeSlide.id,
          target: targetKey,
          role: slot.placeholderMeta.role,
          prompt: slot.placeholderMeta.prompt,
          boundDataContext: slot.placeholderMeta.boundDataContext,
          width: target === 'background' ? 1280 : target.width,
          height: target === 'background' ? 720 : target.height,
        },
        deck.theme,
        { globalStylePreset, lockThemePalette, variantCount }
      );
      completeSlotImage(activeSlide.id, targetKey, candidates);
    } catch (err) {
      setSlotImageStatus(
        activeSlide.id,
        targetKey,
        'failed',
        0,
        (err as Error).message || '生图失败，请检查模型配置'
      );
    } finally {
      setRegenLoading(false);
    }
  };

  const handleUploadReplaceImage = (el: ImageElement, files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === 'string' ? reader.result : '';
      if (!url) return;
      updateElement(
        activeSlide.id,
        el.id,
        (d) => {
          if (d.type === 'image') {
            d.sourceMode = 'uploaded';
            d.generationStatus = 'completed';
            d.imageUrl = url;
          }
        },
        'upload-replace-image'
      );
    };
    reader.readAsDataURL(file);
  };

  return (
    <aside className="w-[264px] xl:w-72 shrink-0 border-l bg-background flex flex-col min-h-0 overflow-hidden">
      <div className="px-2.5 py-2 border-b flex items-center justify-between gap-2">
        <Tabs value={panelTab} onValueChange={(v) => setPanelTab(v as 'props' | 'layers')}>
          <TabsList className="h-7 p-0.5">
            <TabsTrigger value="props" className="text-[11px] px-2.5 py-0.5">
              属性
            </TabsTrigger>
            <TabsTrigger value="layers" className="text-[11px] px-2.5 py-0.5">
              图层
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex items-center gap-0.5">
          {single && panelTab === 'props' && (
            <>
              <Button
                variant="ghost"
                size="icon-xs"
                title="复刻元素"
                onClick={() => {
                  const created = duplicateElements(activeSlide.id, [single.id]);
                  if (created.length > 0) setSelectedElementIds(created);
                }}
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                title="删除元素"
                onClick={() => {
                  deleteElements(activeSlide.id, [single.id]);
                  setSelectedElementIds([]);
                }}
              >
                <Trash2 className="h-3.5 w-3.5 text-destructive" />
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => setInspectorOpen(false)}
            title="收起属性栏"
          >
            <X className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </div>
      </div>

      {panelTab === 'layers' ? (
        <LayerPanel />
      ) : (
        <ScrollArea className="flex-1">
          <div className="p-3.5 space-y-4">
            <div className="text-xs font-semibold text-muted-foreground truncate">
              {single
                ? single.name
                : selectedElements.length > 1
                  ? `已选中 ${selectedElements.length} 个元素`
                  : `第 ${activeSlide.order + 1} 页 · 页面背景与母版`}
            </div>

            {/* Case 1: Slide Background & Theme Settings */}
            {!single && selectedElements.length === 0 && (
              <>
                <div className="space-y-2">
                  <Label>全局母版主题</Label>
                  <Select
                    value={deck.theme.id}
                    onValueChange={(id) => {
                      const found = [...THEME_TEMPLATES, ...customThemes].find((t) => t.id === id);
                      if (found) applyThemeToDeck(found);
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[...THEME_TEMPLATES, ...customThemes].map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <Separator />

                <div className="space-y-2.5">
                  <Label className="flex items-center gap-1.5">
                    <Palette className="h-3.5 w-3.5" />
                    本页背景模式
                  </Label>
                  <Select
                    value={
                      activeSlide.background.type === 'image' ||
                      activeSlide.background.type === 'image_placeholder'
                        ? 'ai_bg'
                        : 'solid'
                    }
                    onValueChange={(val) => {
                      updateSlideBackground(activeSlide.id, (bg) => {
                        if (val === 'solid') {
                          bg.type = 'solid';
                          bg.solidColor = deck.theme.colors.background;
                        } else {
                          bg.type = bg.imageSlot?.imageUrl ? 'image' : 'image_placeholder';
                          if (!bg.imageSlot) {
                            bg.imageSlot = {
                              sourceMode: 'placeholder',
                              placeholderMeta: {
                                role: 'background',
                                prompt: `${activeSlide.title} 极简商务背景图，保留文字可读空间`,
                                styleHint: deck.theme.visualStyle.stylePromptSuffix,
                                boundDataContext: [],
                                boundChunkIds: [],
                                aspectRatioLabel: '16:9',
                              },
                              generationStatus: 'idle',
                              candidates: [],
                              crop: {
                                objectFit: 'cover',
                                focalPointX: 0.5,
                                focalPointY: 0.5,
                                scale: 1,
                              },
                              cornerRadius: 0,
                              overlay: { enabled: true, color: '#09090b', opacity: 0.45, blurPx: 0 },
                            };
                          }
                        }
                      });
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="solid">纯色背景</SelectItem>
                      <SelectItem value="ai_bg">AI 视觉背景 (占位 / 生图)</SelectItem>
                    </SelectContent>
                  </Select>

                  {activeSlide.background.type === 'solid' && (
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">背景色值</span>
                      <input
                        type="color"
                        value={activeSlide.background.solidColor || '#ffffff'}
                        onChange={(e) =>
                          updateSlideBackground(activeSlide.id, (bg) => {
                            bg.solidColor = e.target.value;
                          })
                        }
                        className="h-7 w-12 rounded border cursor-pointer"
                      />
                    </div>
                  )}

                  {activeSlide.background.imageSlot &&
                    (activeSlide.background.type === 'image_placeholder' ||
                      activeSlide.background.type === 'image') && (
                      <div className="space-y-3 pt-1">
                        <div className="space-y-1">
                          <Label>背景生图提示词 (Prompt)</Label>
                          <Textarea
                            rows={3}
                            value={activeSlide.background.imageSlot.placeholderMeta.prompt}
                            onChange={(e) =>
                              updateSlideBackground(activeSlide.id, (bg) => {
                                if (bg.imageSlot) {
                                  bg.imageSlot.placeholderMeta.prompt = e.target.value;
                                }
                              })
                            }
                            className="text-xs"
                          />
                        </div>

                        <Button
                          size="sm"
                          className="w-full"
                          disabled={regenLoading}
                          onClick={() => handleRegenerateSingle('background')}
                        >
                          {regenLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          {activeSlide.background.type === 'image' ? '重绘背景图' : '生成本页背景'}
                        </Button>

                        <div className="p-2.5 rounded-lg border bg-muted/30 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium">文字可读性暗化蒙层</span>
                            <Switch
                              checked={activeSlide.background.imageSlot.overlay.enabled}
                              onCheckedChange={(checked) =>
                                updateSlideBackground(activeSlide.id, (bg) => {
                                  if (bg.imageSlot) bg.imageSlot.overlay.enabled = checked;
                                })
                              }
                            />
                          </div>
                          {activeSlide.background.imageSlot.overlay.enabled && (
                            <div className="space-y-1">
                              <div className="flex justify-between text-[11px] text-muted-foreground">
                                <span>蒙层透明度</span>
                                <span>
                                  {Math.round(
                                    activeSlide.background.imageSlot.overlay.opacity * 100
                                  )}
                                  %
                                </span>
                              </div>
                              <Slider
                                value={[activeSlide.background.imageSlot.overlay.opacity * 100]}
                                min={0}
                                max={90}
                                step={5}
                                onValueChange={([v]) =>
                                  updateSlideBackground(activeSlide.id, (bg) => {
                                    if (bg.imageSlot) bg.imageSlot.overlay.opacity = v / 100;
                                  })
                                }
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                </div>
              </>
            )}

            {/* Case 2: Multi Selection */}
            {selectedElements.length > 1 && (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  当前同时选中了 {selectedElements.length} 个对象，可使用画布上方悬浮工具栏的「排布」菜单进行对齐、分布与编组。
                </p>
                <Button
                  variant="destructive"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    deleteElements(activeSlide.id, selectedElementIds);
                    setSelectedElementIds([]);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  批量删除选中元素
                </Button>
              </div>
            )}

            {/* Case 3: Single Element Properties */}
            {single && (
              <>
                <div className="space-y-2">
                  <Label>坐标与尺寸 (1280×720 逻辑像素)</Label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['X', 'x'],
                        ['Y', 'y'],
                        ['宽', 'width'],
                        ['高', 'height'],
                      ] as const
                    ).map(([lbl, key]) => (
                      <div key={key} className="flex items-center gap-1.5 border rounded-md px-2 h-8">
                        <span className="text-[11px] text-muted-foreground w-5">{lbl}</span>
                        <input
                          type="number"
                          value={Math.round(single[key])}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (!Number.isFinite(val)) return;
                            updateElement(
                              activeSlide.id,
                              single.id,
                              (d) => {
                                d[key] =
                                  key === 'width' || key === 'height' ? Math.max(20, val) : val;
                              },
                              'edit-geometry'
                            );
                          }}
                          className="w-full bg-transparent text-xs font-mono outline-none"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <Separator />

                {single.type === 'text' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label>字号 (px)</Label>
                        <Input
                          type="number"
                          min={10}
                          max={96}
                          value={single.textStyle.fontSize}
                          onChange={(e) =>
                            updateElement(activeSlide.id, single.id, (d) => {
                              if (d.type === 'text') {
                                d.textStyle.fontSize = Math.max(10, Number(e.target.value) || 16);
                              }
                            })
                          }
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>字重</Label>
                        <Select
                          value={single.textStyle.fontWeight || 'normal'}
                          onValueChange={(v) =>
                            updateElement(activeSlide.id, single.id, (d) => {
                              if (d.type === 'text') {
                                d.textStyle.fontWeight = v as typeof single.textStyle.fontWeight;
                              }
                            })
                          }
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="normal">常规</SelectItem>
                            <SelectItem value="medium">中等</SelectItem>
                            <SelectItem value="semibold">半粗</SelectItem>
                            <SelectItem value="bold">加粗</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <Label>文字颜色</Label>
                      <input
                        type="color"
                        value={single.textStyle.color}
                        onChange={(e) =>
                          updateElement(activeSlide.id, single.id, (d) => {
                            if (d.type === 'text') d.textStyle.color = e.target.value;
                          })
                        }
                        className="h-7 w-12 rounded border cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label>水平对齐</Label>
                      <div className="grid grid-cols-3 gap-1">
                        {(['left', 'center', 'right'] as const).map((al) => (
                          <Button
                            key={al}
                            variant={single.textStyle.textAlign === al ? 'default' : 'outline'}
                            size="xs"
                            onClick={() =>
                              updateElement(activeSlide.id, single.id, (d) => {
                                if (d.type === 'text') d.textStyle.textAlign = al;
                              })
                            }
                          >
                            {al === 'left' ? '左' : al === 'center' ? '居中' : '右'}
                          </Button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {single.type === 'shape' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <Label>填充颜色</Label>
                      <input
                        type="color"
                        value={single.fillColor === 'transparent' ? '#ffffff' : single.fillColor}
                        onChange={(e) =>
                          updateElement(activeSlide.id, single.id, (d) => {
                            if (d.type === 'shape') d.fillColor = e.target.value;
                          })
                        }
                        className="h-7 w-12 rounded border cursor-pointer"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>圆角</span>
                        <span>{single.cornerRadius ?? 0}px</span>
                      </div>
                      <Slider
                        value={[single.cornerRadius ?? 0]}
                        min={0}
                        max={48}
                        step={2}
                        onValueChange={([v]) =>
                          updateElement(activeSlide.id, single.id, (d) => {
                            if (d.type === 'shape') d.cornerRadius = v;
                          })
                        }
                      />
                    </div>
                  </div>
                )}

                {single.type === 'image' && (
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between">
                      <Badge variant="outline" className="font-mono text-[11px]">
                        比例 {single.placeholderMeta.aspectRatioLabel}
                      </Badge>
                      {single.placeholderMeta.role === 'data_visual' && (
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => toggleChartAndDataVisual(activeSlide.id, single.id)}
                        >
                          <ArrowLeftRight className="h-3 w-3" />
                          转为可编辑图表
                        </Button>
                      )}
                    </div>

                    <div className="space-y-1">
                      <Label>视觉槽位类型</Label>
                      <Select
                        value={single.placeholderMeta.role}
                        onValueChange={(v) =>
                          updateElement(activeSlide.id, single.id, (d) => {
                            if (d.type === 'image') {
                              d.placeholderMeta.role = v as PlaceholderRole;
                            }
                          })
                        }
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="illustration">主题插画</SelectItem>
                          <SelectItem value="data_visual">数据信息图</SelectItem>
                          <SelectItem value="photo">写实摄影</SelectItem>
                          <SelectItem value="diagram">结构架构图</SelectItem>
                          <SelectItem value="background">局部底图</SelectItem>
                          <SelectItem value="art_title">封面艺术字</SelectItem>
                          <SelectItem value="ui_asset">UI 透明边框</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <Label>AI 生图提示词</Label>
                        <button
                          type="button"
                          onClick={() =>
                            updateElement(activeSlide.id, single.id, (d) => {
                              if (d.type === 'image') {
                                d.placeholderMeta.prompt = `${d.placeholderMeta.prompt}，${deck.theme.visualStyle.stylePromptSuffix}，高清细节`;
                              }
                            })
                          }
                          className="text-[11px] text-primary hover:underline cursor-pointer"
                        >
                          AI 润色
                        </button>
                      </div>
                      <Textarea
                        rows={3}
                        value={single.placeholderMeta.prompt}
                        onChange={(e) =>
                          updateElement(activeSlide.id, single.id, (d) => {
                            if (d.type === 'image') {
                              d.placeholderMeta.prompt = e.target.value;
                            }
                          })
                        }
                        className="text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label>绑定参考资料与数值</Label>
                      {allChunks.length > 0 && (
                        <div className="max-h-28 overflow-y-auto border rounded-md p-2 space-y-1.5 bg-muted/20">
                          {allChunks.map((chunk) => {
                            const checked = single.placeholderMeta.boundChunkIds.includes(chunk.id);
                            return (
                              <label
                                key={chunk.id}
                                className="flex items-start gap-2 text-xs cursor-pointer"
                              >
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={(val) =>
                                    updateElement(activeSlide.id, single.id, (d) => {
                                      if (d.type !== 'image') return;
                                      if (val) {
                                        d.placeholderMeta.boundChunkIds = [
                                          ...d.placeholderMeta.boundChunkIds,
                                          chunk.id,
                                        ];
                                        const merged = new Set([
                                          ...d.placeholderMeta.boundDataContext,
                                          ...(chunk.keyMetrics ?? []),
                                        ]);
                                        d.placeholderMeta.boundDataContext = Array.from(merged);
                                      } else {
                                        d.placeholderMeta.boundChunkIds =
                                          d.placeholderMeta.boundChunkIds.filter(
                                            (i) => i !== chunk.id
                                          );
                                      }
                                    })
                                  }
                                  className="mt-0.5"
                                />
                                <span className="truncate">
                                  {chunk.title || chunk.pageOrSection}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                      <Input
                        placeholder="回车补充数值（如：营收 +42%）"
                        className="h-7 text-xs"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && e.currentTarget.value.trim()) {
                            const val = e.currentTarget.value.trim();
                            updateElement(activeSlide.id, single.id, (d) => {
                              if (d.type === 'image') {
                                d.placeholderMeta.boundDataContext.push(val);
                              }
                            });
                            e.currentTarget.value = '';
                          }
                        }}
                      />
                    </div>

                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        className="flex-1"
                        disabled={regenLoading}
                        onClick={() => handleRegenerateSingle(single)}
                      >
                        {regenLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        {single.sourceMode === 'placeholder' ? '生成此图' : '重新生成'}
                      </Button>
                      <input
                        ref={replaceUploadRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleUploadReplaceImage(single, e.target.files)}
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => replaceUploadRef.current?.click()}
                        title="上传本地图片替换"
                      >
                        <Upload className="h-3.5 w-3.5" />
                      </Button>
                    </div>

                    {single.sourceMode !== 'placeholder' && single.imageUrl && (
                      <div className="space-y-3 pt-1 border-t">
                        <div className="flex items-center justify-between pt-2">
                          <span className="text-xs font-medium">对比原占位意图</span>
                          <Button
                            variant={beforeAfterPreviewIds[single.id] ? 'default' : 'outline'}
                            size="xs"
                            onClick={() => toggleBeforeAfter(single.id)}
                          >
                            <Eye className="h-3 w-3" />
                            {beforeAfterPreviewIds[single.id] ? '查看生成图' : '查看原占位'}
                          </Button>
                        </div>

                        {single.candidates.length > 1 && (
                          <div className="space-y-1.5">
                            <Label>候选图切换 ({single.candidates.length} 张)</Label>
                            <div className="grid grid-cols-3 gap-1.5">
                              {single.candidates.map((cand, idx) => (
                                <button
                                  key={cand.id}
                                  type="button"
                                  onClick={() =>
                                    setActiveCandidate(activeSlide.id, single.id, cand.id)
                                  }
                                  className={cn(
                                    'rounded border overflow-hidden aspect-video cursor-pointer',
                                    single.activeCandidateId === cand.id
                                      ? 'ring-2 ring-primary border-primary'
                                      : 'opacity-75 hover:opacity-100'
                                  )}
                                >
                                  <img
                                    src={cand.url}
                                    alt={`候选 ${idx + 1}`}
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="space-y-1">
                          <Label>图片适配方式</Label>
                          <div className="grid grid-cols-3 gap-1">
                            <Button
                              variant={single.crop.objectFit === 'cover' ? 'default' : 'outline'}
                              size="xs"
                              onClick={() =>
                                updateElement(activeSlide.id, single.id, (d) => {
                                  if (d.type === 'image') d.crop.objectFit = 'cover';
                                })
                              }
                            >
                              裁切 Cover
                            </Button>
                            <Button
                              variant={single.crop.objectFit === 'contain' ? 'default' : 'outline'}
                              size="xs"
                              onClick={() =>
                                updateElement(activeSlide.id, single.id, (d) => {
                                  if (d.type === 'image') d.crop.objectFit = 'contain';
                                })
                              }
                            >
                              居中 Contain
                            </Button>
                            <Button
                              variant={single.crop.objectFit === 'fill' ? 'default' : 'outline'}
                              size="xs"
                              onClick={() =>
                                updateElement(activeSlide.id, single.id, (d) => {
                                  if (d.type === 'image') d.crop.objectFit = 'fill';
                                })
                              }
                            >
                              贴框 Fill
                            </Button>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] text-muted-foreground">
                            <span>焦点水平偏移</span>
                            <span>{Math.round(single.crop.focalPointX * 100)}%</span>
                          </div>
                          <Slider
                            value={[single.crop.focalPointX * 100]}
                            min={0}
                            max={100}
                            onValueChange={([v]) =>
                              updateElement(activeSlide.id, single.id, (d) => {
                                if (d.type === 'image') d.crop.focalPointX = v / 100;
                              })
                            }
                          />
                        </div>

                        <div className="p-2 rounded-md border bg-muted/25 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium">图片蒙层保护</span>
                            <Switch
                              checked={single.overlay.enabled}
                              onCheckedChange={(checked) =>
                                updateElement(activeSlide.id, single.id, (d) => {
                                  if (d.type === 'image') d.overlay.enabled = checked;
                                })
                              }
                            />
                          </div>
                          {single.overlay.enabled && (
                            <Slider
                              value={[single.overlay.opacity * 100]}
                              min={0}
                              max={85}
                              step={5}
                              onValueChange={([v]) =>
                                updateElement(activeSlide.id, single.id, (d) => {
                                  if (d.type === 'image') d.overlay.opacity = v / 100;
                                })
                              }
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {single.type === 'chart' && (
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <Label>图表类型</Label>
                      <Select
                        value={single.chartKind}
                        onValueChange={(v) =>
                          updateElement(activeSlide.id, single.id, (d) => {
                            if (d.type === 'chart') {
                              d.chartKind = v as typeof single.chartKind;
                            }
                          })
                        }
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="bar">柱状图 (Bar)</SelectItem>
                          <SelectItem value="line">折线图 (Line)</SelectItem>
                          <SelectItem value="pie">饼图 (Pie)</SelectItem>
                          <SelectItem value="donut">环形图 (Donut)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1">
                      <Label>图表标题</Label>
                      <Input
                        value={single.title || ''}
                        onChange={(e) =>
                          updateElement(activeSlide.id, single.id, (d) => {
                            if (d.type === 'chart') d.title = e.target.value;
                          })
                        }
                        className="h-8 text-xs"
                      />
                    </div>

                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() => toggleChartAndDataVisual(activeSlide.id, single.id)}
                    >
                      <BarChart3 className="h-3.5 w-3.5" />
                      切换为 AI 信息图占位
                    </Button>
                  </div>
                )}

                {single.type === 'svg' && (
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <Label>SVG 矢量图形代码</Label>
                      <Textarea
                        rows={8}
                        value={single.svgCode}
                        onChange={(e) =>
                          updateElement(activeSlide.id, single.id, (d) => {
                            if (d.type === 'svg') {
                              d.svgCode = e.target.value;
                            }
                          })
                        }
                        className="font-mono text-[11px] leading-relaxed"
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </ScrollArea>
      )}
    </aside>
  );
}
