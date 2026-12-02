import type { SlideElement } from '@/types/deck';

export const LOGICAL_WIDTH = 1280;
export const LOGICAL_HEIGHT = 720;
export const SAFE_MARGIN = 48;

export interface RectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function screenToCanvas(
  clientX: number,
  clientY: number,
  canvasRect: DOMRect,
  zoom: number
): { x: number; y: number } {
  return {
    x: (clientX - canvasRect.left) / zoom,
    y: (clientY - canvasRect.top) / zoom,
  };
}

export function computeAspectRatioLabel(width: number, height: number): string {
  if (width <= 0 || height <= 0) return '16:9';
  const ratio = width / height;
  const presets: Array<{ label: string; value: number }> = [
    { label: '16:9', value: 16 / 9 },
    { label: '16:10', value: 16 / 10 },
    { label: '4:3', value: 4 / 3 },
    { label: '3:2', value: 3 / 2 },
    { label: '1:1', value: 1 },
    { label: '3:4', value: 3 / 4 },
    { label: '9:16', value: 9 / 16 },
    { label: '21:9', value: 21 / 9 },
  ];

  let closest = presets[0];
  let minDiff = Math.abs(ratio - closest.value);
  for (const p of presets) {
    const diff = Math.abs(ratio - p.value);
    if (diff < minDiff) {
      minDiff = diff;
      closest = p;
    }
  }
  if (minDiff < 0.12) return closest.label;

  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const divisor = gcd(w, h);
  const rw = Math.round(w / divisor);
  const rh = Math.round(h / divisor);
  if (rw <= 20 && rh <= 20) return `${rw}:${rh}`;
  return `${ratio.toFixed(2)}:1`;
}

export function getSelectionBounds(elements: SlideElement[]): RectBounds | null {
  if (elements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of elements) {
    minX = Math.min(minX, el.x);
    minY = Math.min(minY, el.y);
    maxX = Math.max(maxX, el.x + el.width);
    maxY = Math.max(maxY, el.y + el.height);
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

export function clampElementToCanvas(bounds: RectBounds, minSize = 20): RectBounds {
  const width = Math.max(minSize, Math.min(LOGICAL_WIDTH, Math.round(bounds.width)));
  const height = Math.max(minSize, Math.min(LOGICAL_HEIGHT, Math.round(bounds.height)));
  const x = Math.max(-width + 24, Math.min(LOGICAL_WIDTH - 24, Math.round(bounds.x)));
  const y = Math.max(-height + 24, Math.min(LOGICAL_HEIGHT - 24, Math.round(bounds.y)));
  return { x, y, width, height };
}

export function rectsIntersect(a: RectBounds, b: RectBounds): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}
