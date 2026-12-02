import { LOGICAL_HEIGHT, LOGICAL_WIDTH, SAFE_MARGIN, type RectBounds } from './geometry';

export interface SnapGuide {
  orientation: 'vertical' | 'horizontal';
  position: number;
  start: number;
  end: number;
}

export interface SnapResult {
  x: number;
  y: number;
  guides: SnapGuide[];
}

export function computeSnap(
  dragging: RectBounds,
  siblings: RectBounds[],
  threshold = 6
): SnapResult {
  const xTargets = [
    0,
    SAFE_MARGIN,
    LOGICAL_WIDTH / 2,
    LOGICAL_WIDTH - SAFE_MARGIN,
    LOGICAL_WIDTH,
  ];
  const yTargets = [
    0,
    SAFE_MARGIN,
    LOGICAL_HEIGHT / 2,
    LOGICAL_HEIGHT - SAFE_MARGIN,
    LOGICAL_HEIGHT,
  ];

  for (const s of siblings) {
    xTargets.push(s.x, s.x + s.width / 2, s.x + s.width);
    yTargets.push(s.y, s.y + s.height / 2, s.y + s.height);
  }

  let bestDx = Infinity;
  let snappedX = dragging.x;
  let matchedXTarget: number | null = null;

  const dragXAnchors = [
    { offset: 0, value: dragging.x },
    { offset: dragging.width / 2, value: dragging.x + dragging.width / 2 },
    { offset: dragging.width, value: dragging.x + dragging.width },
  ];

  for (const anchor of dragXAnchors) {
    for (const target of xTargets) {
      const diff = target - anchor.value;
      if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(bestDx)) {
        bestDx = diff;
        snappedX = Math.round(dragging.x + diff);
        matchedXTarget = target;
      }
    }
  }

  let bestDy = Infinity;
  let snappedY = dragging.y;
  let matchedYTarget: number | null = null;

  const dragYAnchors = [
    { offset: 0, value: dragging.y },
    { offset: dragging.height / 2, value: dragging.y + dragging.height / 2 },
    { offset: dragging.height, value: dragging.y + dragging.height },
  ];

  for (const anchor of dragYAnchors) {
    for (const target of yTargets) {
      const diff = target - anchor.value;
      if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(bestDy)) {
        bestDy = diff;
        snappedY = Math.round(dragging.y + diff);
        matchedYTarget = target;
      }
    }
  }

  const guides: SnapGuide[] = [];
  if (matchedXTarget !== null) {
    guides.push({
      orientation: 'vertical',
      position: matchedXTarget,
      start: 0,
      end: LOGICAL_HEIGHT,
    });
  }
  if (matchedYTarget !== null) {
    guides.push({
      orientation: 'horizontal',
      position: matchedYTarget,
      start: 0,
      end: LOGICAL_WIDTH,
    });
  }

  return { x: snappedX, y: snappedY, guides };
}
