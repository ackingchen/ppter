import React from 'react';
import {
  BarChart3,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Lock,
  Palette,
  PenTool,
  Shapes,
  Table2,
  Type,
  Unlock,
} from 'lucide-react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import type { SlideElement } from '@/types/deck';

function ElementIcon({ type }: { type: SlideElement['type'] }) {
  switch (type) {
    case 'text':
      return <Type className="h-3.5 w-3.5 text-muted-foreground" />;
    case 'shape':
      return <Shapes className="h-3.5 w-3.5 text-muted-foreground" />;
    case 'image':
      return <ImageIcon className="h-3.5 w-3.5 text-muted-foreground" />;
    case 'table':
      return <Table2 className="h-3.5 w-3.5 text-muted-foreground" />;
    case 'chart':
      return <BarChart3 className="h-3.5 w-3.5 text-muted-foreground" />;
    case 'svg':
      return <PenTool className="h-3.5 w-3.5 text-muted-foreground" />;
  }
}

export function LayerPanel() {
  const deck = useDeckStore((s) => s.deck);
  const updateElement = useDeckStore((s) => s.updateElement);

  const activeSlideId = useEditorUIStore((s) => s.activeSlideId);
  const selectedElementIds = useEditorUIStore((s) => s.selectedElementIds);
  const backgroundSelected = useEditorUIStore((s) => s.backgroundSelected);
  const setSelectedElementIds = useEditorUIStore((s) => s.setSelectedElementIds);
  const selectBackground = useEditorUIStore((s) => s.selectBackground);

  const activeSlide = deck?.slides.find((s) => s.id === activeSlideId);
  if (!activeSlide) return null;

  const layers = [...activeSlide.elements].sort((a, b) => b.zIndex - a.zIndex);

  return (
    <ScrollArea className="flex-1 px-2 py-2">
      <div className="space-y-1">
        {layers.map((el) => {
          const selected = selectedElementIds.includes(el.id);
          return (
            <div
              key={el.id}
              onClick={() => setSelectedElementIds([el.id])}
              className={cn(
                'flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-md text-xs cursor-pointer border',
                selected
                  ? 'bg-accent border-primary/50 text-foreground font-medium'
                  : 'border-transparent hover:bg-muted/60 text-muted-foreground'
              )}
            >
              <div className="flex items-center gap-2 min-w-0">
                <ElementIcon type={el.type} />
                <span className="truncate">{el.name}</span>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    updateElement(
                      activeSlide.id,
                      el.id,
                      (d) => {
                        d.locked = !d.locked;
                      },
                      'toggle-lock'
                    );
                  }}
                  className="p-1 rounded hover:bg-background"
                  title={el.locked ? '解锁' : '锁定'}
                >
                  {el.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3 opacity-50" />}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    updateElement(
                      activeSlide.id,
                      el.id,
                      (d) => {
                        d.hidden = !d.hidden;
                      },
                      'toggle-hidden'
                    );
                  }}
                  className="p-1 rounded hover:bg-background"
                  title={el.hidden ? '显示' : '隐藏'}
                >
                  {el.hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3 opacity-50" />}
                </button>
              </div>
            </div>
          );
        })}

        {/* Slide Background Layer */}
        <div
          onClick={selectBackground}
          className={cn(
            'flex items-center gap-2 px-2 py-1.5 rounded-md text-xs cursor-pointer border mt-2',
            backgroundSelected
              ? 'bg-accent border-primary/50 text-foreground font-medium'
              : 'border-transparent hover:bg-muted/60 text-muted-foreground'
          )}
        >
          <Palette className="h-3.5 w-3.5" />
          <span className="truncate">幻灯片背景 (底层)</span>
        </div>
      </div>
    </ScrollArea>
  );
}
