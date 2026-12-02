import React from 'react';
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
  horizontalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Copy, Loader2, Plus, Trash2 } from 'lucide-react';
import { plainTextToTipTapDoc } from '@/engine/tiptap-static-renderer';
import { cn } from '@/lib/utils';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import { useProjectStore } from '@/stores/project.store';
import type { Slide } from '@/types/deck';
import { SlideStage } from './SlideStage';

function SortableHorizontalThumb({
  slide,
  index,
  isActive,
  onSelect,
  onDuplicate,
  onDelete,
}: {
  slide: Slide;
  index: number;
  isActive: boolean;
  onSelect: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: slide.id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const placeholderCount =
    (slide.background.type === 'image_placeholder' ? 1 : 0) +
    slide.elements.filter((e) => e.type === 'image' && e.sourceMode === 'placeholder').length;
  const completedCount =
    (slide.background.type === 'image' ? 1 : 0) +
    slide.elements.filter((e) => e.type === 'image' && e.sourceMode === 'ai_generated').length;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={onSelect}
      className={cn(
        'group relative shrink-0 rounded-lg p-1 transition-all cursor-pointer border bg-background',
        isActive
          ? 'border-primary ring-1 ring-primary shadow-xs'
          : 'border-border/70 hover:border-primary/40',
        isDragging && 'opacity-60'
      )}
    >
      {/* Scaled Static Mini Preview (116 x 65) */}
      <div className="w-[116px] h-[65px] overflow-hidden rounded-sm bg-white pointer-events-none">
        <SlideStage slide={slide} zoom={116 / 1280} interactive={false} />
      </div>

      {/* Overlay Slide Index & Status Dot */}
      <div className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/65 text-white text-[10px] font-mono leading-none flex items-center gap-1">
        <span>{index + 1}</span>
        {placeholderCount > 0 ? (
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="待生图占位" />
        ) : completedCount > 0 ? (
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" title="AI 视觉已完成" />
        ) : null}
      </div>

      {/* Hover Actions（仅在当前已激活的缩略图上显露，避免切换页面时误触删除） */}
      {isActive && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 flex items-center gap-0.5 bg-background/95 rounded border px-0.5 py-0.5 transition-opacity shadow-xs"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDuplicate();
            }}
            className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
            title="复制页面"
          >
            <Copy className="h-2.5 w-2.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-destructive"
            title="删除页面"
          >
            <Trash2 className="h-2.5 w-2.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export function BottomFilmstrip() {
  const deck = useDeckStore((s) => s.deck);
  const addSlide = useDeckStore((s) => s.addSlide);
  const duplicateSlide = useDeckStore((s) => s.duplicateSlide);
  const deleteSlide = useDeckStore((s) => s.deleteSlide);
  const reorderSlides = useDeckStore((s) => s.reorderSlides);

  const activeSlideId = useEditorUIStore((s) => s.activeSlideId);
  const setActiveSlideId = useEditorUIStore((s) => s.setActiveSlideId);
  const layoutStreaming = useProjectStore((s) => s.layoutStreaming);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  if (!deck) return null;

  const slides = [...deck.slides].sort((a, b) => a.order - b.order);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = slides.map((s) => s.id);
    const oldIdx = ids.indexOf(String(active.id));
    const newIdx = ids.indexOf(String(over.id));
    if (oldIdx < 0 || newIdx < 0) return;
    const next = [...ids];
    const [moved] = next.splice(oldIdx, 1);
    next.splice(newIdx, 0, moved);
    reorderSlides(next);
  };

  const handleAddBlankSlide = () => {
    const id = `slide_${Date.now()}`;
    const newSlide: Slide = {
      id,
      outlineId: '',
      order: slides.length,
      roleType: 'content',
      title: '新幻灯片',
      background: { type: 'solid', solidColor: deck.theme.colors.background },
      speakerNotes: '',
      elements: [
        {
          id: `el_${Date.now()}_t`,
          type: 'text',
          name: '页面标题',
          x: 64,
          y: 64,
          width: 1152,
          height: 72,
          rotation: 0,
          zIndex: 10,
          opacity: 1,
          locked: false,
          hidden: false,
          content: plainTextToTipTapDoc('新幻灯片标题'),
          plainTextFallback: '新幻灯片标题',
          textStyle: {
            fontFamily: deck.theme.typography.headingFont,
            fontSize: 32,
            fontWeight: 'bold',
            color: deck.theme.colors.textPrimary,
            lineHeight: 1.3,
            textAlign: 'left',
            verticalAlign: 'top',
            padding: { top: 4, right: 0, bottom: 4, left: 0 },
            autoFit: 'shrink_text',
          },
        },
      ],
    };
    addSlide(newSlide, activeSlideId ?? undefined);
    setActiveSlideId(id);
  };

  return (
    <div className="shrink-0 border-t bg-background/95 px-3 py-2 flex items-center gap-2 overflow-x-auto overflow-y-hidden">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={slides.map((s) => s.id)} strategy={horizontalListSortingStrategy}>
          {slides.map((slide, idx) => (
            <SortableHorizontalThumb
              key={slide.id}
              slide={slide}
              index={idx}
              isActive={slide.id === activeSlideId}
              onSelect={() => setActiveSlideId(slide.id)}
              onDuplicate={() => {
                const created = duplicateSlide(slide.id);
                if (created) setActiveSlideId(created);
              }}
              onDelete={() => {
                const fallback = deleteSlide(slide.id);
                if (fallback && slide.id === activeSlideId) {
                  setActiveSlideId(fallback);
                }
              }}
            />
          ))}
        </SortableContext>
      </DndContext>

      {layoutStreaming && (
        <div className="w-[116px] h-[65px] shrink-0 rounded-md border border-dashed flex flex-col items-center justify-center gap-1 text-[10px] text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>生成中...</span>
        </div>
      )}

      <button
        type="button"
        onClick={handleAddBlankSlide}
        className="w-[72px] h-[65px] shrink-0 rounded-lg border border-dashed hover:bg-muted/50 flex flex-col items-center justify-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        title="新增幻灯片"
      >
        <Plus className="h-4 w-4" />
        <span>加一页</span>
      </button>
    </div>
  );
}
