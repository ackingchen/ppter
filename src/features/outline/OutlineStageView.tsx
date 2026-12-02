import React, { useMemo, useState } from 'react';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowRight,
  BookOpen,
  Copy,
  GripVertical,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Textarea } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { confirmOutlineAndBuildLayout } from '@/features/agent/workflow-actions';
import { generateOutlineStream, refineOutline } from '@/services/agent-service';
import { synthesizePageBrief } from '@/services/real-agent-engine';
import { THEME_TEMPLATES } from '@/mocks/templates';
import {
  abortActiveOutlineGeneration,
  resolveThemeById,
  startOutlineAbortController,
  useProjectStore,
} from '@/stores/project.store';
import type { PlaceholderRole } from '@/types/deck';
import type { SlideOutlineItem, SlideRoleType } from '@/types/outline';
import type { MaterialChunk } from '@/types/project';

const ROLE_LABELS: Record<SlideRoleType, string> = {
  cover: '封面页',
  agenda: '目录页',
  section: '章节过渡',
  content: '核心内容',
  data: '数据洞察',
  comparison: '方案对比',
  timeline: '时间路线图',
  summary: '总结决策',
  ending: '结束致谢',
};

const VISUAL_ROLE_LABELS: Record<PlaceholderRole, string> = {
  background: '背景视觉',
  illustration: '主题插画',
  data_visual: '数据信息图',
  photo: '场景摄影',
  diagram: '结构架构图',
  art_title: '封面艺术字',
  ui_asset: 'UI 装饰框',
};

function SortableOutlineCard({
  slide,
  index,
  allChunks,
  onUpdate,
  onDelete,
  onDuplicate,
  onInsertAfter,
  onRefineSlide,
}: {
  slide: SlideOutlineItem;
  index: number;
  allChunks: MaterialChunk[];
  onUpdate: (patch: Partial<SlideOutlineItem>) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onInsertAfter: () => void;
  onRefineSlide: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: slide.id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const boundChunks = allChunks.filter((c) => slide.boundChunkIds.includes(c.id));

  const briefValue = slide.pageBrief ?? synthesizePageBrief(slide);

  return (
    <Card
      ref={setNodeRef}
      style={style}
      id={`outline-card-${slide.id}`}
      className={cn(
        'transition-shadow shadow-none border-border/80',
        isDragging && 'opacity-70 shadow-lg ring-1 ring-primary'
      )}
    >
      <CardHeader className="px-4 py-2.5 flex flex-row items-center justify-between gap-2 border-b bg-muted/20">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <button
            type="button"
            className="cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground p-1 rounded shrink-0"
            {...attributes}
            {...listeners}
            aria-label="拖拽排序"
          >
            <GripVertical className="h-4 w-4" />
          </button>
          <Badge variant="outline" className="font-mono text-[11px] shrink-0">
            P{index + 1}
          </Badge>
          <Select
            value={slide.roleType}
            onValueChange={(v) => onUpdate({ roleType: v as SlideRoleType })}
          >
            <SelectTrigger className="h-7 w-24 text-xs bg-background shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(ROLE_LABELS).map(([k, label]) => (
                <SelectItem key={k} value={k}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            value={slide.title}
            onChange={(e) => onUpdate({ title: e.target.value })}
            placeholder="页面标题"
            aria-label={`第 ${index + 1} 页标题`}
            className="flex-1 min-w-[160px] h-7 text-sm font-semibold bg-background/80"
          />
          {slide.templateLayoutNote && (
            <Badge
              variant="secondary"
              className="text-[10px] font-normal max-w-[140px] truncate shrink-0 hidden sm:inline-flex"
              title={`借鉴模板版式：${slide.templateLayoutNote}`}
            >
              版式：{slide.templateLayoutNote}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Button variant="ghost" size="xs" onClick={onRefineSlide} title="AI 优化此页大纲">
            <Sparkles className="h-3.5 w-3.5" />
            AI 润色
          </Button>
          <Button variant="ghost" size="icon-xs" onClick={onInsertAfter} title="在下方插入空白页">
            <Plus className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon-xs" onClick={onDuplicate} title="复制此页">
            <Copy className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon-xs" onClick={onDelete} title="删除此页">
            <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-4 space-y-3">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted-foreground">
              本页作用与展示内容详述
            </span>
            <span className="text-[10px] text-muted-foreground/80 truncate">
              AI 已结合原文详述本页规划，可直接修改或补充细节、数据与呈现想法
            </span>
          </div>
          <Textarea
            value={briefValue}
            onChange={(e) => onUpdate({ pageBrief: e.target.value })}
            aria-label={`第 ${index + 1} 页内容详述`}
            placeholder="详细说明这一页在整份 PPT 中的作用、将展示哪些具体材料细节/数据/方法，以及希望用什么方式呈现..."
            className="min-h-[136px] text-xs leading-relaxed resize-y bg-background/50"
          />
        </div>

        <Separator />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-muted-foreground flex items-center gap-1">
              <BookOpen className="h-3 w-3" />
              绑定资料：
            </span>
            {boundChunks.map((c) => (
              <Badge key={c.id} variant="secondary" className="text-[11px] font-normal">
                {c.title || c.pageOrSection}
              </Badge>
            ))}
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="xs" className="h-6 text-[11px] px-2">
                  + 调整绑定
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-80 space-y-2">
                <p className="text-xs font-semibold">选择本页关联的资料片段</p>
                {allChunks.length === 0 ? (
                  <p className="text-xs text-muted-foreground">当前暂无外部资料片段。</p>
                ) : (
                  <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                    {allChunks.map((chunk) => {
                      const checked = slide.boundChunkIds.includes(chunk.id);
                      return (
                        <label
                          key={chunk.id}
                          className="flex items-start gap-2 p-1.5 rounded hover:bg-muted/60 cursor-pointer text-xs"
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(val) => {
                              const next = val
                                ? [...slide.boundChunkIds, chunk.id]
                                : slide.boundChunkIds.filter((id) => id !== chunk.id);
                              onUpdate({ boundChunkIds: next });
                            }}
                            className="mt-0.5"
                          />
                          <div className="min-w-0">
                            <div className="font-medium truncate">
                              {chunk.title || chunk.pageOrSection}
                            </div>
                            <div className="text-[11px] text-muted-foreground line-clamp-2">
                              {chunk.content}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </PopoverContent>
            </Popover>
          </div>

          {slide.visualHints.length > 0 && (
            <div className="w-full pt-1.5 border-t border-border/50 space-y-1.5">
              {slide.visualHints.map((vh, vhIdx) => (
                <div key={`${slide.id}-vh-${vhIdx}`} className="flex items-center gap-2">
                  <Badge variant="outline" className="shrink-0 text-[10px] gap-1">
                    <ImageIcon className="h-3 w-3" />
                    {slide.visualHints.length > 1
                      ? `配图 ${vhIdx + 1} · ${VISUAL_ROLE_LABELS[vh.role]}`
                      : VISUAL_ROLE_LABELS[vh.role]}
                  </Badge>
                  <Input
                    value={vh.description}
                    onChange={(e) => {
                      const next = [...slide.visualHints];
                      next[vhIdx] = { ...next[vhIdx], description: e.target.value };
                      onUpdate({ visualHints: next });
                    }}
                    placeholder="视觉占位描述..."
                    className="h-7 text-xs flex-1"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function OutlineStageView() {
  const materials = useProjectStore((s) => s.materials);
  const preferences = useProjectStore((s) => s.preferences);
  const templateId = useProjectStore((s) => s.templateId);
  const customThemes = useProjectStore((s) => s.customThemes);
  const outline = useProjectStore((s) => s.outline);
  const outlineStreaming = useProjectStore((s) => s.outlineStreaming);

  const setTemplateId = useProjectStore((s) => s.setTemplateId);
  const setOutline = useProjectStore((s) => s.setOutline);
  const setOutlineVisualDirection = useProjectStore((s) => s.setOutlineVisualDirection);
  const upsertStreamedOutlineSlide = useProjectStore((s) => s.upsertStreamedOutlineSlide);
  const updateOutlineSlide = useProjectStore((s) => s.updateOutlineSlide);
  const addOutlineSlide = useProjectStore((s) => s.addOutlineSlide);
  const deleteOutlineSlide = useProjectStore((s) => s.deleteOutlineSlide);
  const reorderOutlineSlides = useProjectStore((s) => s.reorderOutlineSlides);
  const setOutlineStreaming = useProjectStore((s) => s.setOutlineStreaming);

  const [refining, setRefining] = useState(false);
  const [outlineError, setOutlineError] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  const allChunks = useMemo(() => materials.flatMap((m) => m.chunks), [materials]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!outline || !over || active.id === over.id) return;
    const ids = outline.slides.map((s) => s.id);
    const oldIdx = ids.indexOf(String(active.id));
    const newIdx = ids.indexOf(String(over.id));
    if (oldIdx < 0 || newIdx < 0) return;
    const reordered = [...ids];
    const [moved] = reordered.splice(oldIdx, 1);
    reordered.splice(newIdx, 0, moved);
    reorderOutlineSlides(reordered);
  };

  const handleRegenerateOutline = async () => {
    const ctrl = startOutlineAbortController();
    setOutlineError(null);
    setOutline(null);
    setOutlineStreaming(true);
    try {
      const activeTheme = resolveThemeById(templateId, customThemes);
      await generateOutlineStream(
        materials,
        preferences,
        (deckTitle, summary, slide) => {
          upsertStreamedOutlineSlide(deckTitle, summary, slide);
        },
        ctrl.signal,
        activeTheme,
        (vd) => setOutlineVisualDirection(vd)
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setOutlineError((err as Error).message || '大纲生成失败');
      }
    } finally {
      setOutlineStreaming(false);
    }
  };

  const handleRefineSingle = async (slideId: string) => {
    if (!outline || refining) return;
    setRefining(true);
    setOutlineError(null);
    try {
      const updated = await refineOutline(
        outline,
        '深化本页作用说明、补充原始资料中的具体做法与数据支撑，并优化视觉呈现构想',
        slideId
      );
      setOutline(updated);
    } catch (err) {
      setOutlineError((err as Error).message || 'AI 润色失败');
    } finally {
      setRefining(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-muted/20">
      <ScrollArea className="flex-1">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-5 space-y-4 pb-10">
          {/* Artifact Title & Actions Header */}
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold">
                  {outline?.deckTitle || '正在生成逐页大纲...'}
                </h2>
                {outline && (
                  <Badge variant="secondary" className="text-[11px] font-normal whitespace-nowrap shrink-0">
                    {outline.slides.length} 页
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                {outline?.narrativeArcSummary ||
                  '正在抽取资料要点并规划每页角色类型与视觉占位建议...'}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {outlineStreaming ? (
                <Button
                  variant="destructive"
                  size="xs"
                  onClick={() => {
                    abortActiveOutlineGeneration();
                    setOutlineStreaming(false);
                  }}
                >
                  <Square className="h-3 w-3" />
                  停止生成
                </Button>
              ) : (
                <Button variant="outline" size="xs" onClick={handleRegenerateOutline}>
                  <RefreshCw className="h-3 w-3" />
                  重新生成大纲
                </Button>
              )}
            </div>
          </div>

          {outlineError && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
              {outlineError}
            </div>
          )}

          {outline && (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={outline.slides.map((s) => s.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className="space-y-3">
                  {outline.slides.map((slide, idx) => (
                    <SortableOutlineCard
                      key={slide.id}
                      slide={slide}
                      index={idx}
                      allChunks={allChunks}
                      onUpdate={(patch) => updateOutlineSlide(slide.id, patch)}
                      onDelete={() => deleteOutlineSlide(slide.id)}
                      onDuplicate={() =>
                        addOutlineSlide(
                          {
                            ...JSON.parse(JSON.stringify(slide)),
                            id: `out_${Date.now()}`,
                            title: `${slide.title} (副本)`,
                          },
                          slide.id
                        )
                      }
                      onInsertAfter={() =>
                        addOutlineSlide(
                          {
                            id: `out_${Date.now()}`,
                            order: idx + 1,
                            roleType: 'content',
                            title: '新增页面标题',
                            pageBrief:
                              '本页用于承接上一页主题，重点向受众阐明……（请直接在此补充你想展示的具体材料细节、数据支撑与偏好的图表/SVG 呈现想法）',
                            keyTakeaway: '填写本页核心结论',
                            bullets: ['核心内容与呈现方向'],
                            boundChunkIds: [],
                            visualHints: [
                              { role: 'illustration', description: '极简主题视觉插画' },
                            ],
                          },
                          slide.id
                        )
                      }
                      onRefineSlide={() => handleRefineSingle(slide.id)}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}

          {outlineStreaming && (
            <Card className="border-dashed p-5 flex items-center justify-center gap-2 text-xs text-muted-foreground shadow-none">
              <Loader2 className="h-4 w-4 animate-spin" />
              LLM 正在流式生成后续页面大纲...
            </Card>
          )}
        </div>
      </ScrollArea>

      {/* Bottom Gate Confirmation Bar */}
      <div className="h-14 border-t bg-background px-5 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">母版风格：</span>
          <Select value={templateId} onValueChange={setTemplateId}>
            <SelectTrigger className="h-8 w-44 text-xs">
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

        <Button
          size="sm"
          disabled={!outline || outline.slides.length === 0 || outlineStreaming}
          onClick={confirmOutlineAndBuildLayout}
        >
          确认大纲，生成页面布局
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
