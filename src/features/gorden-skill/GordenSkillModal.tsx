import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileUp,
  ImagePlus,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Wand2,
  X,
  ZoomIn,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import {
  buildThemeFromGordenSkill,
  buildThemeFromReferenceImages,
  buildThemeFromTemplateSummaryWithImages,
  fetchGordenSkillStatus,
  fetchGordenTemplateDetail,
  fetchGordenTemplates,
  fetchTemplatePreviewAsDataUrl,
  imageFileToCompressedDataUrl,
  inspectCustomPptxTemplate,
  recommendGordenTemplates,
  type GordenSkillStatus,
  type GordenTemplateDetail,
  type GordenTemplateRecommendation,
  type GordenTemplateSummary,
} from '@/services/gorden-skill-service';
import {
  analyzeReferenceImagesStyleWithLLM,
  hasValidLlmConfig,
} from '@/services/real-agent-engine';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import { useImageGenStore } from '@/stores/image-gen.store';
import { useProjectStore } from '@/stores/project.store';
import { useSettingsStore } from '@/stores/settings.store';
import type { MasterChromeDNA, SlideWireframeBlueprint } from '@/types/deck';

export function GordenSkillModal() {
  const open = useEditorUIStore((s) => s.gordenSkillModalOpen);
  const setOpen = useEditorUIStore((s) => s.setGordenSkillModalOpen);

  const materials = useProjectStore((s) => s.materials);
  const outline = useProjectStore((s) => s.outline);
  const preferences = useProjectStore((s) => s.preferences);
  const upsertCustomTheme = useProjectStore((s) => s.upsertCustomTheme);

  const deck = useDeckStore((s) => s.deck);
  const applyThemeToDeck = useDeckStore((s) => s.applyThemeToDeck);

  const useMockMode = useSettingsStore((s) => s.useMockMode);

  const [modeTab, setModeTab] = useState<'builtin' | 'custom'>('builtin');
  const [status, setStatus] = useState<GordenSkillStatus | null>(null);
  const [loadingInit, setLoadingInit] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  const [templates, setTemplates] = useState<GordenTemplateSummary[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSlug, setSelectedSlug] = useState<string>('minimal-business-summary');
  const [recommendations, setRecommendations] = useState<GordenTemplateRecommendation[]>([]);
  const [excludedRecSlugs, setExcludedRecSlugs] = useState<string[]>([]);
  const [recommending, setRecommending] = useState(false);

  const [previewZoomUrl, setPreviewZoomUrl] = useState<string | null>(null);

  // 模式 B：上传自定义参考截图（1~4张）或可选 .pptx
  const refImgInputRef = useRef<HTMLInputElement>(null);
  const [customStyleName, setCustomStyleName] = useState('我的参考截图风格');
  const [uploadedRefImages, setUploadedRefImages] = useState<string[]>([]);
  const [compressingImgs, setCompressingImgs] = useState(false);

  const customFileRef = useRef<HTMLInputElement>(null);
  const [customFileName, setCustomFileName] = useState<string>('');
  const [customDetail, setCustomDetail] = useState<GordenTemplateDetail | null>(null);
  const [customMasterChrome, setCustomMasterChrome] = useState<MasterChromeDNA | undefined>(undefined);
  const [customWireframes, setCustomWireframes] = useState<Record<string, SlideWireframeBlueprint> | undefined>(undefined);
  const [inspectingCustom, setInspectingCustom] = useState(false);

  const [applying, setApplying] = useState(false);
  const [applyingStageText, setApplyingStageText] = useState('正在学习模板风格...');
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setActionError(null);

    let cancelled = false;
    (async () => {
      setLoadingInit(true);
      setInitError(null);
      try {
        const [st, tplList] = await Promise.all([
          fetchGordenSkillStatus(),
          fetchGordenTemplates(),
        ]);
        if (cancelled) return;
        setStatus(st);
        setTemplates(tplList);
        if (tplList.length > 0 && !tplList.some((t) => t.slug === selectedSlug)) {
          setSelectedSlug(tplList[0].slug);
        }
      } catch (err) {
        if (!cancelled) {
          setInitError((err as Error).message || '无法连接本地 GordenPPTSkill 模板库服务');
        }
      } finally {
        if (!cancelled) setLoadingInit(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open]);

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const recMap = new Map(recommendations.map((r, i) => [r.slug, { idx: i, reason: r.reason }]));
    const list = q
      ? templates.filter((t) =>
          `${t.name} ${t.slug} ${t.summary} ${t.style}`.toLowerCase().includes(q)
        )
      : templates;

    return [...list].sort((a, b) => {
      const ra = recMap.get(a.slug);
      const rb = recMap.get(b.slug);
      if (ra && rb) return ra.idx - rb.idx;
      if (ra) return -1;
      if (rb) return 1;
      return 0;
    });
  }, [templates, searchQuery, recommendations]);

  const recReasonMap = useMemo(
    () => new Map(recommendations.map((r) => [r.slug, r.reason])),
    [recommendations]
  );

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.slug === selectedSlug) ?? null,
    [templates, selectedSlug]
  );

  const activeChunkCount = useMemo(
    () => materials.reduce((sum, m) => sum + m.chunks.filter((c) => c.selected).length, 0),
    [materials]
  );

  const handleRecommend = async (rotateBatch = false) => {
    if (templates.length === 0) return;
    if (!useMockMode && !hasValidLlmConfig()) {
      setActionError('请先在设置中配置文本大模型 API Key 后再使用 AI 智能荐模');
      return;
    }
    setRecommending(true);
    setActionError(null);
    try {
      const nextExclude = rotateBatch
        ? Array.from(new Set([...excludedRecSlugs, ...recommendations.map((r) => r.slug)]))
        : [];
      const recs = await recommendGordenTemplates(
        preferences.prompt || outline?.deckTitle || '',
        materials,
        templates,
        nextExclude
      );
      setRecommendations(recs);
      setExcludedRecSlugs(
        nextExclude.length + recs.length >= templates.length ? [] : nextExclude
      );
      if (recs[0]) {
        setSelectedSlug(recs[0].slug);
      }
    } catch (err) {
      setActionError((err as Error).message || 'AI 推荐模板失败');
    } finally {
      setRecommending(false);
    }
  };

  const handleRefImagesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setCompressingImgs(true);
    setActionError(null);
    try {
      const list: string[] = [];
      for (const file of Array.from(files).slice(0, 4 - uploadedRefImages.length)) {
        const dataUrl = await imageFileToCompressedDataUrl(file);
        list.push(dataUrl);
      }
      setUploadedRefImages((prev) => [...prev, ...list].slice(0, 4));
    } catch (err) {
      setActionError((err as Error).message || '处理参考截图失败');
    } finally {
      setCompressingImgs(false);
    }
  };

  const handleCustomPptxChange = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setInspectingCustom(true);
    setActionError(null);
    try {
      const { detail, masterChrome, wireframes } = await inspectCustomPptxTemplate(file);
      setCustomFileName(file.name);
      setCustomDetail(detail);
      setCustomMasterChrome(masterChrome);
      setCustomWireframes(wireframes);
    } catch (err) {
      setActionError((err as Error).message || '解析自定义 .pptx 失败');
    } finally {
      setInspectingCustom(false);
    }
  };

  const handleApplyStyle = async () => {
    setActionError(null);
    if (modeTab === 'builtin' && !selectedTemplate) {
      setActionError('请先选择一套内置模板');
      return;
    }
    if (modeTab === 'custom' && uploadedRefImages.length === 0 && !customDetail) {
      setActionError('请先上传至少 1 张参考截图（或上传 .pptx 文件）');
      return;
    }

    setApplying(true);
    setApplyingStageText('正在加载模板截图与设计规范...');
    try {
      let theme;
      if (modeTab === 'builtin' && selectedTemplate) {
        const [previewRes, detailRes] = await Promise.allSettled([
          fetchTemplatePreviewAsDataUrl(selectedTemplate.previewUrl),
          fetchGordenTemplateDetail(selectedTemplate.slug),
        ]);
        const previewImages =
          previewRes.status === 'fulfilled' && previewRes.value ? [previewRes.value] : [];
        if (detailRes.status === 'fulfilled') {
          theme = buildThemeFromGordenSkill(
            detailRes.value.detail,
            detailRes.value.introMd,
            selectedTemplate.previewUrl,
            {
              masterChrome: detailRes.value.masterChrome,
              wireframes: detailRes.value.wireframes,
              referenceImages: previewImages,
            }
          );
        } else if (previewImages.length > 0) {
          theme = buildThemeFromTemplateSummaryWithImages(selectedTemplate, previewImages);
        } else {
          throw new Error(
            previewRes.status === 'rejected'
              ? previewRes.reason?.message || '加载模板详情与预览截图失败'
              : '加载模板详情失败'
          );
        }
      } else if (uploadedRefImages.length > 0) {
        const pptxColors = customDetail
          ? buildThemeFromGordenSkill(customDetail, '', undefined, {
              masterChrome: customMasterChrome,
              wireframes: customWireframes,
            }).colors
          : undefined;
        let visionResult = null;
        if (!useMockMode && hasValidLlmConfig()) {
          setApplyingStageText('正在调用 AI 提取截图配色与视觉风格基因...');
          visionResult = await analyzeReferenceImagesStyleWithLLM(
            customStyleName,
            uploadedRefImages,
            pptxColors
          );
        }
        theme = buildThemeFromReferenceImages(
          customStyleName,
          uploadedRefImages,
          visionResult?.colors
            ? { ...pptxColors, ...visionResult.colors }
            : pptxColors,
          visionResult?.styleProfile,
          visionResult?.description
        );
      } else {
        theme = buildThemeFromGordenSkill(
          customDetail!,
          `提取自用户上传模板：${customFileName}`,
          undefined,
          {
            masterChrome: customMasterChrome,
            wireframes: customWireframes,
          }
        );
      }

      upsertCustomTheme(theme, true);
      if (deck) {
        applyThemeToDeck(theme);
      }
      useImageGenStore.getState().setGlobalStylePreset('match-template');
      useImageGenStore.getState().setLockThemePalette(true);
      setOpen(false);
    } catch (err) {
      setActionError((err as Error).message || '加载模板截图并应用失败');
    } finally {
      setApplying(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <div className="flex items-center justify-between gap-3 pr-6">
              <DialogTitle className="flex items-center gap-2 text-base">
                <Layers className="h-4 w-4" />
                <span>视觉风格参考库 · 看图学风与 SVG 自由创作</span>
                {status?.version && (
                  <Badge variant="secondary" className="text-[10px] font-mono">
                    v{status.version}
                  </Badge>
                )}
              </DialogTitle>
              <span className="text-[11px] text-muted-foreground">
                截图直发多模态 AI · 自由创作 SVG 与生图提示词
              </span>
            </div>
            <DialogDescription className="text-xs">
              直接将模板截图（或你上传的参考图）随对话发给 AI：大模型会通过视觉观察截图的配色、装饰语言与画风，生成同风格的原生{' '}
              <code>SVG</code> 矢量图与 Stage 4 生图提示词（不再用写死的模板硬数据框死排版）。
            </DialogDescription>
          </DialogHeader>

          {/* Status Bar */}
          <div className="rounded-lg border bg-muted/40 px-3 py-2 flex items-center justify-between gap-2 text-xs">
            {loadingInit ? (
              <span className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                正在加载模板视觉截图库...
              </span>
            ) : initError ? (
              <span className="flex items-center gap-2 text-destructive">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                {initError}
              </span>
            ) : status?.skillInstalled ? (
              <span className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>
                  已挂载 {status.templateCount} 套真实模板截图参考（纯文本模型支持自动无损降级）
                </span>
              </span>
            ) : (
              <span className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{status?.error || '内置模板库未安装，你仍可在右侧 Tab 上传任意参考截图'}</span>
              </span>
            )}

            <div className="flex items-center gap-2 shrink-0 text-[11px] text-muted-foreground">
              {activeChunkCount > 0 ? (
                <Badge variant="outline">已挂载 {activeChunkCount} 资料片段</Badge>
              ) : (
                <span>未挂载资料（应用后请确认首页资料）</span>
              )}
            </div>
          </div>

          {/* Tabs: Builtin Screenshots vs Custom Screenshots */}
          <Tabs
            value={modeTab}
            onValueChange={(v) => setModeTab(v as 'builtin' | 'custom')}
            className="flex-1 flex flex-col min-h-0"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <TabsList>
                <TabsTrigger value="builtin" className="text-xs">
                  内置 {templates.length || 21} 套模板截图参考
                </TabsTrigger>
                <TabsTrigger value="custom" className="text-xs">
                  上传我的参考截图 / .pptx
                </TabsTrigger>
              </TabsList>

              {modeTab === 'builtin' && (
                <div className="flex items-center gap-2">
                  <div className="relative w-48">
                    <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜索商务/红色/答辩/架构..."
                      className="h-7 pl-7 text-xs"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={recommending || templates.length === 0}
                    onClick={() => handleRecommend(recommendations.length > 0)}
                  >
                    {recommending ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : recommendations.length > 0 ? (
                      <RefreshCw className="h-3 w-3" />
                    ) : (
                      <Sparkles className="h-3 w-3" />
                    )}
                    {recommendations.length > 0 ? '换一批 (3套)' : 'AI 推荐 3 套'}
                  </Button>
                </div>
              )}
            </div>

            {/* Mode A Screenshot Grid */}
            <TabsContent value="builtin" className="flex-1 min-h-0 mt-2 overflow-y-auto pr-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pb-2">
                {filteredTemplates.map((tpl) => {
                  const isSelected = tpl.slug === selectedSlug;
                  const recReason = recReasonMap.get(tpl.slug);
                  return (
                    <div
                      key={tpl.slug}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedSlug(tpl.slug)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') setSelectedSlug(tpl.slug);
                      }}
                      className={cn(
                        'rounded-xl border bg-card text-left transition-all cursor-pointer overflow-hidden flex flex-col',
                        isSelected
                          ? 'border-primary ring-1 ring-primary shadow-xs'
                          : 'hover:border-muted-foreground/40'
                      )}
                    >
                      <div className="relative aspect-[16/9] bg-muted overflow-hidden group">
                        <img
                          src={tpl.previewUrl}
                          alt={tpl.name}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPreviewZoomUrl(tpl.previewUrl);
                          }}
                          className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-1.5 right-1.5 h-6 w-6 rounded-md bg-background/90 border flex items-center justify-center shadow-xs cursor-pointer"
                          title="查看大图预览"
                        >
                          <ZoomIn className="h-3.5 w-3.5" />
                        </button>
                        {recReason && (
                          <Badge className="absolute top-1.5 left-1.5 text-[10px] px-1.5 py-0">
                            AI 推荐
                          </Badge>
                        )}
                      </div>
                      <div className="p-2.5 space-y-1 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-xs font-semibold truncate">{tpl.name}</span>
                            <Badge variant="secondary" className="text-[10px] px-1.5 py-0 shrink-0">
                              视觉截图
                            </Badge>
                          </div>
                          <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5 leading-snug">
                            {recReason || tpl.summary || tpl.style}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 pt-1">
                          {tpl.themeColors.slice(0, 4).map((hex, i) => (
                            <span
                              key={`${tpl.slug}-c-${i}`}
                              className="h-3 w-3 rounded-full border border-black/15"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </TabsContent>

            {/* Mode B: Upload Custom Reference Screenshots (1~4 images) or .pptx */}
            <TabsContent value="custom" className="flex-1 min-h-0 mt-2 overflow-y-auto space-y-3 pr-1">
              <div className="rounded-xl border border-dashed p-5 flex flex-col items-center justify-center text-center gap-3 bg-muted/20">
                <input
                  ref={refImgInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => handleRefImagesSelected(e.target.files)}
                />
                <div className="h-10 w-10 rounded-xl bg-muted flex items-center justify-center">
                  {compressingImgs ? (
                    <Loader2 className="h-5 w-5 animate-spin text-primary" />
                  ) : (
                    <ImagePlus className="h-5 w-5 text-muted-foreground" />
                  )}
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-medium">
                    上传 1~4 张你喜欢的 PPT / 海报 / 设计截图（推荐）
                  </div>
                  <p className="text-xs text-muted-foreground max-w-md">
                    截图会经过轻量压缩后直接发给多模态 AI，由模型按截图的色彩氛围、版式质感绘制同风格 SVG 矢量图并生成匹配配图提示词。
                  </p>
                </div>

                <div className="flex items-center gap-2 w-full max-w-sm">
                  <Label className="text-xs shrink-0">风格名称</Label>
                  <Input
                    value={customStyleName}
                    onChange={(e) => setCustomStyleName(e.target.value)}
                    className="h-8 text-xs"
                    placeholder="例如：苹果风暗夜发布会"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={compressingImgs || uploadedRefImages.length >= 4}
                    onClick={() => refImgInputRef.current?.click()}
                  >
                    选择截图 ({uploadedRefImages.length}/4)
                  </Button>
                </div>

                {uploadedRefImages.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full pt-2">
                    {uploadedRefImages.map((imgUrl, idx) => (
                      <div
                        key={idx}
                        className="relative aspect-[16/9] rounded-lg border overflow-hidden bg-background group"
                      >
                        <img
                          src={imgUrl}
                          alt={`参考截图 ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setUploadedRefImages((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="absolute top-1 right-1 h-5 w-5 rounded-full bg-background/90 border flex items-center justify-center cursor-pointer"
                          title="移除截图"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg border p-3 flex items-center justify-between gap-3 text-xs bg-card">
                <input
                  ref={customFileRef}
                  type="file"
                  accept=".pptx"
                  className="hidden"
                  onChange={(e) => handleCustomPptxChange(e.target.files)}
                />
                <div className="min-w-0">
                  <div className="font-medium">
                    {customFileName ? `已挂载配色：${customFileName}` : '可选：同时上传 .pptx 提取品牌主色板'}
                  </div>
                  <p className="text-[11px] text-muted-foreground truncate">
                    可单独上传，或搭配上方参考截图一起使用
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={inspectingCustom}
                  onClick={() => customFileRef.current?.click()}
                >
                  {inspectingCustom ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FileUp className="h-3.5 w-3.5" />
                  )}
                  {customFileName ? '更换 .pptx' : '选择 .pptx'}
                </Button>
              </div>
            </TabsContent>
          </Tabs>

          {actionError && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 flex items-center gap-2 text-xs text-destructive">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{actionError}</span>
            </div>
          )}

          <Separator />

          <DialogFooter className="flex items-center justify-between sm:justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 text-xs text-muted-foreground">
              {modeTab === 'builtin' && selectedTemplate ? (
                <>
                  <div className="flex items-center gap-1 shrink-0">
                    {selectedTemplate.themeColors.slice(0, 4).map((hex, i) => (
                      <span
                        key={i}
                        className="h-3 w-3 rounded-full border border-black/15"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                  <span className="truncate">
                    已选：{selectedTemplate.name}（将发送预览截图给 AI 视觉参考）
                  </span>
                </>
              ) : modeTab === 'custom' && uploadedRefImages.length > 0 ? (
                <span className="truncate">
                  已选：{customStyleName}（{uploadedRefImages.length} 张参考截图）
                </span>
              ) : (
                <span>请选择内置模板截图或上传自己的参考图</span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
                关闭
              </Button>
              <Button
                size="sm"
                disabled={
                  applying ||
                  (modeTab === 'builtin'
                    ? !selectedTemplate
                    : uploadedRefImages.length === 0 && !customDetail)
                }
                onClick={handleApplyStyle}
                className="gap-1.5"
              >
                {applying ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5" />
                )}
                {applying ? applyingStageText : '应用此模板视觉风格'}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Fullscreen Preview Zoom Dialog */}
      <Dialog open={Boolean(previewZoomUrl)} onOpenChange={() => setPreviewZoomUrl(null)}>
        <DialogContent className="sm:max-w-3xl p-2">
          {previewZoomUrl && (
            <img
              src={previewZoomUrl}
              alt="模板 2x2 预览"
              className="w-full h-auto rounded-lg"
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
