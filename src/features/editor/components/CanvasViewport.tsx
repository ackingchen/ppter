import React, { useEffect, useRef, useState } from 'react';
import { Grid, Maximize2, Minus, Plus, StickyNote } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import {
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  rectsIntersect,
  screenToCanvas,
  type RectBounds,
} from '@/engine/geometry';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import type { SlideElement, TextElement } from '@/types/deck';
import { SelectionOverlay, beginElementDragSession } from './SelectionOverlay';
import { SlideStage } from './SlideStage';

export function CanvasViewport({
  onRetryElementImage,
}: {
  onRetryElementImage: (slideId: string, elementId: string) => void;
}) {
  const deck = useDeckStore((s) => s.deck);
  const updateElement = useDeckStore((s) => s.updateElement);
  const batchUpdateElements = useDeckStore((s) => s.batchUpdateElements);
  const updateSlideSpeakerNotes = useDeckStore((s) => s.updateSlideSpeakerNotes);

  const activeSlideId = useEditorUIStore((s) => s.activeSlideId);
  const selectedElementIds = useEditorUIStore((s) => s.selectedElementIds);
  const editingTextElementId = useEditorUIStore((s) => s.editingTextElementId);
  const zoom = useEditorUIStore((s) => s.zoom);
  const fitMode = useEditorUIStore((s) => s.fitMode);
  const showGrid = useEditorUIStore((s) => s.showGrid);
  const snapGuides = useEditorUIStore((s) => s.snapGuides);
  const beforeAfterPreviewIds = useEditorUIStore((s) => s.beforeAfterPreviewIds);

  const setSelectedElementIds = useEditorUIStore((s) => s.setSelectedElementIds);
  const clearSelection = useEditorUIStore((s) => s.clearSelection);
  const setEditingTextElementId = useEditorUIStore((s) => s.setEditingTextElementId);
  const setZoom = useEditorUIStore((s) => s.setZoom);
  const setFitMode = useEditorUIStore((s) => s.setFitMode);
  const toggleGrid = useEditorUIStore((s) => s.toggleGrid);
  const setSnapGuides = useEditorUIStore((s) => s.setSnapGuides);

  const viewportRef = useRef<HTMLDivElement>(null);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [spacePressed, setSpacePressed] = useState(false);
  const [notesExpanded, setNotesExpanded] = useState(false);
  const [marqueeBox, setMarqueeBox] = useState<RectBounds | null>(null);
  const [transientOverrides, setTransientOverrides] = useState<
    Record<string, { x: number; y: number; width: number; height: number; rotation: number }>
  >({});

  const activeSlide = deck?.slides.find((s) => s.id === activeSlideId) ?? null;

  // 自动适应视口缩放计算（通过 rAF 避免 ResizeObserver 循环告警）
  useEffect(() => {
    if (!fitMode || !viewportRef.current) return;
    let rafId = 0;
    const calcFit = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (!viewportRef.current) return;
        const rect = viewportRef.current.getBoundingClientRect();
        const availW = Math.max(180, rect.width - 32);
        const availH = Math.max(140, rect.height - 64);
        const nextZoom = Math.min(availW / LOGICAL_WIDTH, availH / LOGICAL_HEIGHT, 1.15);
        setZoom(Number(nextZoom.toFixed(3)), true);
        setPanOffset({ x: 0, y: 0 });
      });
    };
    calcFit();
    const ro = new ResizeObserver(calcFit);
    ro.observe(viewportRef.current);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [fitMode, setZoom]);

  // 空格平移画布监听
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable) {
        return;
      }
      if (e.code === 'Space') setSpacePressed(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.08 : 0.08;
      setZoom(Number((zoom + delta).toFixed(2)), false);
    }
  };

  const handleViewportPointerDown = (e: React.PointerEvent) => {
    if (spacePressed || e.button === 1) {
      e.preventDefault();
      const sx = e.clientX;
      const sy = e.clientY;
      const initPan = { ...panOffset };
      const onMove = (ev: PointerEvent) => {
        setPanOffset({
          x: initPan.x + (ev.clientX - sx),
          y: initPan.y + (ev.clientY - sy),
        });
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      return;
    }

    if (e.target === e.currentTarget) {
      clearSelection();
    }
  };

  const handleStagePointerDown = (e: React.PointerEvent) => {
    if (spacePressed || e.button !== 0 || !activeSlide) return;
    if (e.target !== e.currentTarget) return;

    clearSelection();
    const stageEl = e.currentTarget as HTMLElement;
    const rect = stageEl.getBoundingClientRect();
    const startPt = screenToCanvas(e.clientX, e.clientY, rect, zoom);

    let currentBox: RectBounds | null = null;
    const onMove = (ev: PointerEvent) => {
      const pt = screenToCanvas(ev.clientX, ev.clientY, rect, zoom);
      const x = Math.min(startPt.x, pt.x);
      const y = Math.min(startPt.y, pt.y);
      const width = Math.abs(pt.x - startPt.x);
      const height = Math.abs(pt.y - startPt.y);
      if (width > 4 || height > 4) {
        currentBox = { x, y, width, height };
        setMarqueeBox(currentBox);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (currentBox) {
        const hits = activeSlide.elements
          .filter(
            (el) =>
              !el.hidden &&
              rectsIntersect(currentBox!, { x: el.x, y: el.y, width: el.width, height: el.height })
          )
          .map((el) => el.id);
        setSelectedElementIds(hits);
      }
      setMarqueeBox(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleElementPointerDown = (e: React.PointerEvent, el: SlideElement) => {
    if (spacePressed || !activeSlide) return;
    e.stopPropagation();

    if (editingTextElementId === el.id) return;
    if (editingTextElementId && editingTextElementId !== el.id) {
      setEditingTextElementId(null);
    }

    // 联动选中同一 groupId 的元素
    const groupSiblings = el.groupId
      ? activeSlide.elements.filter((item) => item.groupId === el.groupId).map((item) => item.id)
      : [el.id];

    let nextSelected: string[];
    if (e.shiftKey) {
      const set = new Set(selectedElementIds);
      if (set.has(el.id)) {
        groupSiblings.forEach((gid) => set.delete(gid));
      } else {
        groupSiblings.forEach((gid) => set.add(gid));
      }
      nextSelected = Array.from(set);
    } else if (selectedElementIds.includes(el.id)) {
      nextSelected = selectedElementIds;
    } else {
      nextSelected = groupSiblings;
    }

    setSelectedElementIds(nextSelected);

    beginElementDragSession({
      event: e,
      targetIds: nextSelected,
      allElements: activeSlide.elements,
      zoom,
      onSnapGuidesChange: setSnapGuides,
      onTransientChange: (updates) => {
        const map: typeof transientOverrides = {};
        for (const u of updates) map[u.id] = u;
        setTransientOverrides(map);
      },
      onCommit: (updates, label) => {
        setTransientOverrides({});
        batchUpdateElements(
          activeSlide.id,
          updates.map((u) => ({
            id: u.id,
            patch: {
              x: u.x,
              y: u.y,
              width: u.width,
              height: u.height,
              rotation: u.rotation,
            },
          })),
          label
        );
      },
    });
  };

  const handleElementDoubleClick = (e: React.MouseEvent, el: SlideElement) => {
    e.stopPropagation();
    if (el.type === 'text' && !el.locked) {
      setSelectedElementIds([el.id]);
      setEditingTextElementId(el.id);
    }
  };

  const handleCommitText = (
    textEl: TextElement,
    doc: TextElement['content'],
    plainText: string
  ) => {
    if (!activeSlide) return;
    updateElement(
      activeSlide.id,
      textEl.id,
      (draft) => {
        if (draft.type === 'text') {
          draft.content = doc;
          draft.plainTextFallback = plainText;
        }
      },
      'edit-text'
    );
    setEditingTextElementId(null);
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 relative">
      {/* Main Canvas Stage Area */}
      <div
        ref={viewportRef}
        onWheel={handleWheel}
        onPointerDown={handleViewportPointerDown}
        className={`flex-1 canvas-dot-grid relative overflow-hidden flex items-center justify-center ${
          spacePressed ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
      >
        {activeSlide ? (
          <div
            style={{
              transform: `translate(${panOffset.x}px, ${panOffset.y}px)`,
            }}
          >
            <SlideStage
              slide={activeSlide}
              zoom={zoom}
              interactive
              editingTextElementId={editingTextElementId}
              beforeAfterPreviewIds={beforeAfterPreviewIds}
              showGrid={showGrid}
              transientOverrides={transientOverrides}
              onStagePointerDown={handleStagePointerDown}
              onElementPointerDown={handleElementPointerDown}
              onElementDoubleClick={handleElementDoubleClick}
              onCommitText={handleCommitText}
              onCancelText={() => setEditingTextElementId(null)}
              onRetryElementImage={(elId) => onRetryElementImage(activeSlide.id, elId)}
            >
              <SelectionOverlay
                elements={activeSlide.elements.map((el) => {
                  const ov = transientOverrides[el.id];
                  return ov ? { ...el, ...ov } : el;
                })}
                selectedIds={selectedElementIds}
                editingTextElementId={editingTextElementId}
                zoom={zoom}
                snapGuides={snapGuides}
                marqueeBox={marqueeBox}
                onSnapGuidesChange={setSnapGuides}
                onTransientChange={(updates) => {
                  const map: typeof transientOverrides = {};
                  for (const u of updates) map[u.id] = u;
                  setTransientOverrides(map);
                }}
                onCommitTransform={(updates, label) => {
                  setTransientOverrides({});
                  batchUpdateElements(
                    activeSlide.id,
                    updates.map((u) => ({
                      id: u.id,
                      patch: {
                        x: u.x,
                        y: u.y,
                        width: u.width,
                        height: u.height,
                        rotation: u.rotation,
                      },
                    })),
                    label
                  );
                }}
              />
            </SlideStage>
          </div>
        ) : (
          <div className="text-sm text-muted-foreground">正在准备幻灯片画布...</div>
        )}

        {/* Bottom Floating Zoom & Grid Bar */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-lg border bg-background/95 backdrop-blur px-2 py-1 shadow-sm z-20">
          <Button
            variant={showGrid ? 'secondary' : 'ghost'}
            size="icon-xs"
            onClick={toggleGrid}
            title="显示/隐藏画布参考网格"
          >
            <Grid className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => setZoom(zoom - 0.1, false)}
            title="缩小"
          >
            <Minus className="h-3.5 w-3.5" />
          </Button>
          <span className="text-xs font-mono w-12 text-center select-none">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => setZoom(zoom + 0.1, false)}
            title="放大"
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant={fitMode ? 'secondary' : 'ghost'}
            size="xs"
            onClick={() => setFitMode(true)}
            title="适应屏幕 (Ctrl+0)"
          >
            <Maximize2 className="h-3 w-3" />
            适应
          </Button>
        </div>
      </div>

      {/* Collapsible Speaker Notes Bar */}
      <div className="border-t bg-background shrink-0">
        <button
          type="button"
          onClick={() => setNotesExpanded((v) => !v)}
          className="w-full px-3 py-1.5 flex items-center justify-between text-xs text-muted-foreground hover:bg-muted/40 cursor-pointer"
        >
          <span className="flex items-center gap-1.5 font-medium">
            <StickyNote className="h-3.5 w-3.5" />
            演讲者备注 (Speaker Notes)
          </span>
          <span>{notesExpanded ? '收起' : '展开编辑'}</span>
        </button>
        {notesExpanded && activeSlide && (
          <div className="px-3 pb-2.5">
            <Textarea
              rows={2}
              value={activeSlide.speakerNotes}
              onChange={(e) => updateSlideSpeakerNotes(activeSlide.id, e.target.value)}
              placeholder="输入当前页的演讲备注提示..."
              className="text-xs"
            />
          </div>
        )}
      </div>
    </div>
  );
}
