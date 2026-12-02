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
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Copy, Loader2, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { plainTextToTipTapDoc } from '@/engine/tiptap-static-renderer';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import { useProjectStore } from '@/stores/project.store';
import type { Slide } from '@/types/deck';
import { SlideStage } from './SlideStage';

function SortableThumb({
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
        'group relative rounded-lg p-1.5 transition-all cursor-pointer border',
        isActive
          ? 'bg-accent/70 border-primary ring-1 ring-primary'
          : 'border-transparent hover:bg-muted/60',
        isDragging && 'opacity-60'
      )}
    >
      <div className="flex items-center justify-between mb-1 px-0.5">
        <span className="text-[11px] font-mono text-muted-foreground font-semibold">
          {index + 1}
        </span>
        <div className="flex items-center gap-1">
          {placeholderCount > 0 && (
            <span
              className="h-2 w-2 rounded-full bg-amber-500"
              title={`${placeholderCount} 个占位区待生图`}
            />
          )}
          {placeholderCount === 0 && completedCount > 0 && (
            <span
              className="h-2 w-2 rounded-full bg-emerald-500"
              title="所有 AI 视觉已生成"
            />
          )}
          <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDuplicate();
              }}
              className="p-0.5 rounded hover:bg-background text-muted-foreground hover:text-foreground"
              title="复制幻灯片"
            >
              <Copy className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              className="p-0.5 rounded hover:bg-background text-muted-foreground hover:text-destructive"
              title="删除幻灯片"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Scaled Static Mini Preview */}
      <div className="w-[176px] h-[99px] overflow-hidden rounded-sm border bg-white pointer-events-none">
        <SlideStage slide={slide} zoom={176 / 1280} interactive={false} />
      </div>
    </div>
  );
}

export function SlideFilmstrip() {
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
    <div className="flex-1 flex flex-col min-h-0">
      <ScrollArea className="flex-1 px-2 py-2">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={slides.map((s) => s.id)} strategy={verticalListSortingStrategy}>
            <div className="space-y-2">
              {slides.map((slide, idx) => (
                <SortableThumb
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
            </div>
          </SortableContext>
        </DndContext>

        {layoutStreaming && (
          <div className="mt-2 h-24 rounded-md border border-dashed flex flex-col items-center justify-center gap-1 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>布局生成中...</span>
          </div>
        )}
      </ScrollArea>

      <div className="p-2 border-t shrink-0">
        <Button variant="outline" size="sm" className="w-full" onClick={handleAddBlankSlide}>
          <Plus className="h-3.5 w-3.5" />
          新增幻灯片
        </Button>
      </div>
    </div>
  );
}
