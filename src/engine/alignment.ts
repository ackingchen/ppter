import type { SlideElement } from '@/types/deck';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH, getSelectionBounds } from './geometry';

export type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
export type DistributeMode = 'horizontal' | 'vertical';

export function computeAlignedPositions(
  elements: SlideElement[],
  mode: AlignMode
): Array<{ id: string; x: number; y: number }> {
  if (elements.length === 0) return [];

  // 单选时对齐画布；多选时对齐选区包围盒
  const box =
    elements.length === 1
      ? { x: 0, y: 0, width: LOGICAL_WIDTH, height: LOGICAL_HEIGHT }
      : getSelectionBounds(elements)!;

  return elements.map((el) => {
    let x = el.x;
    let y = el.y;
    switch (mode) {
      case 'left':
        x = box.x;
        break;
      case 'center':
        x = Math.round(box.x + (box.width - el.width) / 2);
        break;
      case 'right':
        x = Math.round(box.x + box.width - el.width);
        break;
      case 'top':
        y = box.y;
        break;
      case 'middle':
        y = Math.round(box.y + (box.height - el.height) / 2);
        break;
      case 'bottom':
        y = Math.round(box.y + box.height - el.height);
        break;
    }
    return { id: el.id, x, y };
  });
}

export function computeDistributedPositions(
  elements: SlideElement[],
  mode: DistributeMode
): Array<{ id: string; x: number; y: number }> {
  if (elements.length < 3) return [];

  if (mode === 'horizontal') {
    const sorted = [...elements].sort((a, b) => a.x - b.x);
    const minX = sorted[0].x;
    const maxRight = Math.max(...sorted.map((e) => e.x + e.width));
    const totalElWidth = sorted.reduce((sum, e) => sum + e.width, 0);
    const gap = (maxRight - minX - totalElWidth) / (sorted.length - 1);

    let cursor = minX;
    return sorted.map((el) => {
      const result = { id: el.id, x: Math.round(cursor), y: el.y };
      cursor += el.width + gap;
      return result;
    });
  }

  const sorted = [...elements].sort((a, b) => a.y - b.y);
  const minY = sorted[0].y;
  const maxBottom = Math.max(...sorted.map((e) => e.y + e.height));
  const totalElHeight = sorted.reduce((sum, e) => sum + e.height, 0);
  const gap = (maxBottom - minY - totalElHeight) / (sorted.length - 1);

  let cursor = minY;
  return sorted.map((el) => {
    const result = { id: el.id, x: el.x, y: Math.round(cursor) };
    cursor += el.height + gap;
    return result;
  });
}
