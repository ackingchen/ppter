import React from 'react';
import { RotateCw } from 'lucide-react';
import { getSelectionBounds, LOGICAL_HEIGHT, LOGICAL_WIDTH, type RectBounds } from '@/engine/geometry';
import { computeSnap, type SnapGuide } from '@/engine/snapping';
import { useSettingsStore } from '@/stores/settings.store';
import type { SlideElement } from '@/types/deck';

type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const HANDLES: Array<{ id: ResizeHandle; cursor: string; left: string; top: string }> = [
  { id: 'nw', cursor: 'nwse-resize', left: '0%', top: '0%' },
  { id: 'n', cursor: 'ns-resize', left: '50%', top: '0%' },
  { id: 'ne', cursor: 'nesw-resize', left: '100%', top: '0%' },
  { id: 'e', cursor: 'ew-resize', left: '100%', top: '50%' },
  { id: 'se', cursor: 'nwse-resize', left: '100%', top: '100%' },
  { id: 's', cursor: 'ns-resize', left: '50%', top: '100%' },
  { id: 'sw', cursor: 'nesw-resize', left: '0%', top: '100%' },
  { id: 'w', cursor: 'ew-resize', left: '0%', top: '50%' },
];

export function SelectionOverlay({
  elements,
  selectedIds,
  editingTextElementId,
  zoom,
  snapGuides,
  marqueeBox,
  onSnapGuidesChange,
  onTransientChange,
  onCommitTransform,
}: {
  elements: SlideElement[];
  selectedIds: string[];
  editingTextElementId: string | null;
  zoom: number;
  snapGuides: SnapGuide[];
  marqueeBox: RectBounds | null;
  onSnapGuidesChange: (guides: SnapGuide[]) => void;
  onTransientChange: (updates: Array<{ id: string; x: number; y: number; width: number; height: number; rotation: number }>) => void;
  onCommitTransform: (updates: Array<{ id: string; x: number; y: number; width: number; height: number; rotation: number }>, label: string) => void;
}) {
  const selectedElements = elements.filter((e) => selectedIds.includes(e.id));
  const box = getSelectionBounds(selectedElements);
  const single = selectedElements.length === 1 ? selectedElements[0] : null;
  const isEditingSelected = single && editingTextElementId === single.id;

  const startResize = (e: React.PointerEvent, handle: ResizeHandle) => {
    e.stopPropagation();
    e.preventDefault();
    if (!box || selectedElements.some((el) => el.locked)) return;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const initBox = { ...box };
    const initMap = selectedElements.map((el) => ({ ...el }));
    let latestUpdates: Array<{ id: string; x: number; y: number; width: number; height: number; rotation: number }> = [];

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startClientX) / zoom;
      const dy = (ev.clientY - startClientY) / zoom;

      let nx = initBox.x;
      let ny = initBox.y;
      let nw = initBox.width;
      let nh = initBox.height;

      if (handle.includes('e')) nw = Math.max(24, initBox.width + dx);
      if (handle.includes('s')) nh = Math.max(24, initBox.height + dy);
      if (handle.includes('w')) {
        nw = Math.max(24, initBox.width - dx);
        nx = initBox.x + (initBox.width - nw);
      }
      if (handle.includes('n')) {
        nh = Math.max(24, initBox.height - dy);
        ny = initBox.y + (initBox.height - nh);
      }

      if (ev.shiftKey && initBox.height > 0) {
        const aspect = initBox.width / initBox.height;
        if (handle === 'se' || handle === 'nw' || handle === 'ne' || handle === 'sw') {
          nh = Math.max(24, Math.round(nw / aspect));
          if (handle.includes('n')) ny = initBox.y + (initBox.height - nh);
        }
      }

      const scaleX = nw / initBox.width;
      const scaleY = nh / initBox.height;

      latestUpdates = initMap.map((orig) => ({
        id: orig.id,
        x: Math.round(nx + (orig.x - initBox.x) * scaleX),
        y: Math.round(ny + (orig.y - initBox.y) * scaleY),
        width: Math.max(20, Math.round(orig.width * scaleX)),
        height: Math.max(20, Math.round(orig.height * scaleY)),
        rotation: orig.rotation,
      }));

      onTransientChange(latestUpdates);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onSnapGuidesChange([]);
      if (latestUpdates.length > 0) {
        onCommitTransform(latestUpdates, 'resize-element');
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startRotate = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!single || single.locked) return;

    const targetEl = e.currentTarget.parentElement;
    if (!targetEl) return;
    const rect = targetEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let latestRot = single.rotation;

    const onMove = (ev: PointerEvent) => {
      const rad = Math.atan2(ev.clientY - cy, ev.clientX - cx);
      let deg = Math.round((rad * 180) / Math.PI + 90);
      if (ev.shiftKey) {
        deg = Math.round(deg / 15) * 15;
      }
      latestRot = ((deg % 360) + 360) % 360;
      onTransientChange([
        {
          id: single.id,
          x: single.x,
          y: single.y,
          width: single.width,
          height: single.height,
          rotation: latestRot,
        },
      ]);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onCommitTransform(
        [
          {
            id: single.id,
            x: single.x,
            y: single.y,
            width: single.width,
            height: single.height,
            rotation: latestRot,
          },
        ],
        'rotate-element'
      );
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="absolute inset-0 pointer-events-none z-40">
      {/* Smart Snap Guides SVG */}
      <svg
        viewBox={`0 0 ${LOGICAL_WIDTH} ${LOGICAL_HEIGHT}`}
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        {snapGuides.map((g, idx) =>
          g.orientation === 'vertical' ? (
            <line
              key={`gv-${idx}`}
              x1={g.position}
              y1={g.start}
              x2={g.position}
              y2={g.end}
              stroke="#ec4899"
              strokeWidth={1.5 / zoom}
              strokeDasharray={`${5 / zoom} ${4 / zoom}`}
            />
          ) : (
            <line
              key={`gh-${idx}`}
              x1={g.start}
              y1={g.position}
              x2={g.end}
              y2={g.position}
              stroke="#ec4899"
              strokeWidth={1.5 / zoom}
              strokeDasharray={`${5 / zoom} ${4 / zoom}`}
            />
          )
        )}

        {marqueeBox && (
          <rect
            x={marqueeBox.x}
            y={marqueeBox.y}
            width={marqueeBox.width}
            height={marqueeBox.height}
            fill="rgba(37, 99, 235, 0.08)"
            stroke="#2563eb"
            strokeWidth={1.5 / zoom}
          />
        )}
      </svg>

      {/* Active Selection Bounding Box & Handles */}
      {box && !isEditingSelected && (
        <div
          style={{
            position: 'absolute',
            left: `${box.x}px`,
            top: `${box.y}px`,
            width: `${box.width}px`,
            height: `${box.height}px`,
            transform: single?.rotation ? `rotate(${single.rotation}deg)` : undefined,
          }}
          className="border-2 border-blue-500/90 pointer-events-none"
        >
          {!selectedElements.some((el) => el.locked) && (
            <>
              {/* Rotation Handle (Single element only) */}
              {single && (
                <div
                  onPointerDown={startRotate}
                  style={{
                    transform: `translate(-50%, 0) scale(${1 / zoom})`,
                  }}
                  className="pointer-events-auto absolute -top-9 left-1/2 w-6 h-6 rounded-full bg-background border border-blue-500 shadow-sm flex items-center justify-center cursor-grab text-blue-600"
                  title="拖拽旋转（按住 Shift 按 15° 吸附）"
                >
                  <RotateCw className="h-3 w-3" />
                </div>
              )}

              {/* 8 Resize Handles */}
              {HANDLES.map((h) => (
                <div
                  key={h.id}
                  onPointerDown={(ev) => startResize(ev, h.id)}
                  style={{
                    left: h.left,
                    top: h.top,
                    cursor: h.cursor,
                    transform: `translate(-50%, -50%) scale(${1 / zoom})`,
                  }}
                  className="pointer-events-auto absolute w-2.5 h-2.5 bg-white border-[1.5px] border-blue-600 rounded-[2px] shadow-xs"
                />
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Helper to execute smooth 60fps element dragging with snapping
 */
export function beginElementDragSession(params: {
  event: React.PointerEvent;
  targetIds: string[];
  allElements: SlideElement[];
  zoom: number;
  onSnapGuidesChange: (guides: SnapGuide[]) => void;
  onTransientChange: (updates: Array<{ id: string; x: number; y: number; width: number; height: number; rotation: number }>) => void;
  onCommit: (updates: Array<{ id: string; x: number; y: number; width: number; height: number; rotation: number }>, label: string) => void;
}) {
  const { event, targetIds, allElements, zoom, onSnapGuidesChange, onTransientChange, onCommit } =
    params;

  const moving = allElements.filter((e) => targetIds.includes(e.id) && !e.locked);
  if (moving.length === 0) return;

  const siblings = allElements
    .filter((e) => !targetIds.includes(e.id) && !e.hidden)
    .map((e) => ({ x: e.x, y: e.y, width: e.width, height: e.height }));

  const box = getSelectionBounds(moving)!;
  const startX = event.clientX;
  const startY = event.clientY;
  let moved = false;
  let latestUpdates: Array<{ id: string; x: number; y: number; width: number; height: number; rotation: number }> = [];

  const onMove = (ev: PointerEvent) => {
    const rawDx = (ev.clientX - startX) / zoom;
    const rawDy = (ev.clientY - startY) / zoom;
    if (!moved && Math.hypot(rawDx, rawDy) < 2) return;
    moved = true;

    const proposedBox: RectBounds = {
      x: Math.round(box.x + rawDx),
      y: Math.round(box.y + rawDy),
      width: box.width,
      height: box.height,
    };

    const useSnap = useSettingsStore.getState().enableSnapping && !ev.altKey;
    const snapped = useSnap
      ? computeSnap(proposedBox, siblings, 6 / zoom)
      : { x: proposedBox.x, y: proposedBox.y, guides: [] };
    const deltaX = snapped.x - box.x;
    const deltaY = snapped.y - box.y;
    onSnapGuidesChange(snapped.guides);

    latestUpdates = moving.map((el) => ({
      id: el.id,
      x: Math.round(el.x + deltaX),
      y: Math.round(el.y + deltaY),
      width: el.width,
      height: el.height,
      rotation: el.rotation,
    }));

    onTransientChange(latestUpdates);
  };

  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    onSnapGuidesChange([]);
    if (moved && latestUpdates.length > 0) {
      onCommit(latestUpdates, 'move-element');
    }
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}
