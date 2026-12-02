import { z } from 'zod';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH, computeAspectRatioLabel } from '@/engine/geometry';
import type { Slide, SlideElement } from '@/types/deck';

const BaseElementSchema = z.object({
  id: z.string(),
  type: z.enum(['text', 'shape', 'image', 'table', 'chart', 'svg']),
  name: z.string().default('元素'),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  rotation: z.number().default(0),
  zIndex: z.number().default(1),
  opacity: z.number().min(0).max(1).default(1),
  locked: z.boolean().default(false),
  hidden: z.boolean().default(false),
  groupId: z.string().optional(),
});

const TipTapDocSchema = z.object({
  type: z.literal('doc'),
  content: z.array(z.record(z.unknown())).default([]),
});

export const TextElementSchema = BaseElementSchema.extend({
  type: z.literal('text'),
  content: TipTapDocSchema,
  plainTextFallback: z.string().default(''),
  textStyle: z.object({
    fontFamily: z.string().default('Inter, PingFang SC, sans-serif'),
    fontSize: z.number().min(10).max(120).default(20),
    fontWeight: z.enum(['normal', 'medium', 'semibold', 'bold']).optional(),
    color: z.string().default('#18181b'),
    lineHeight: z.number().default(1.4),
    textAlign: z.enum(['left', 'center', 'right', 'justify']).default('left'),
    verticalAlign: z.enum(['top', 'middle', 'bottom']).default('top'),
    padding: z
      .object({
        top: z.number().default(8),
        right: z.number().default(12),
        bottom: z.number().default(8),
        left: z.number().default(12),
      })
      .default({ top: 8, right: 12, bottom: 8, left: 12 }),
    autoFit: z.enum(['none', 'shrink_text', 'expand_box']).default('shrink_text'),
  }),
  fillColor: z.string().optional(),
  borderColor: z.string().optional(),
  borderWidth: z.number().optional(),
  cornerRadius: z.number().optional(),
});

export const ShapeElementSchema = BaseElementSchema.extend({
  type: z.literal('shape'),
  shapeKind: z.enum(['rect', 'rounded_rect', 'ellipse', 'line', 'arrow', 'triangle']).default('rounded_rect'),
  fillColor: z.string().default('#f4f4f5'),
  strokeColor: z.string().default('#e4e4e7'),
  strokeWidth: z.number().default(1),
  cornerRadius: z.number().optional(),
  dashed: z.boolean().optional(),
});

export const PlaceholderMetaSchema = z.object({
  role: z
    .enum(['background', 'illustration', 'data_visual', 'photo', 'diagram', 'art_title', 'ui_asset'])
    .default('illustration'),
  prompt: z.string().default('极简商业视觉配图'),
  styleHint: z.string().default('现代扁平与质感几何'),
  boundDataContext: z.array(z.string()).default([]),
  boundChunkIds: z.array(z.string()).default([]),
  aspectRatioLabel: z.string().default('16:9'),
  isStale: z.boolean().optional(),
});

export const ImageElementSchema = BaseElementSchema.extend({
  type: z.literal('image'),
  sourceMode: z.enum(['placeholder', 'ai_generated', 'uploaded']).default('placeholder'),
  placeholderMeta: PlaceholderMetaSchema,
  generationStatus: z.enum(['idle', 'queued', 'generating', 'completed', 'failed']).default('idle'),
  progress: z.number().optional(),
  errorMessage: z.string().optional(),
  candidates: z.array(z.any()).default([]),
  activeCandidateId: z.string().optional(),
  imageUrl: z.string().optional(),
  crop: z
    .object({
      objectFit: z.enum(['cover', 'contain', 'fill']).default('cover'),
      focalPointX: z.number().min(0).max(1).default(0.5),
      focalPointY: z.number().min(0).max(1).default(0.5),
      scale: z.number().min(1).max(3).default(1),
    })
    .default({ objectFit: 'cover', focalPointX: 0.5, focalPointY: 0.5, scale: 1 }),
  cornerRadius: z.number().default(8),
  overlay: z
    .object({
      enabled: z.boolean().default(false),
      color: z.string().default('#09090b'),
      opacity: z.number().min(0).max(0.95).default(0.35),
      blurPx: z.number().optional(),
    })
    .default({ enabled: false, color: '#09090b', opacity: 0.35 }),
});

export const SvgElementSchema = BaseElementSchema.extend({
  type: z.literal('svg'),
  svgCode: z.string().default(''),
  caption: z.string().optional(),
});

export const SlideElementSchema = z.discriminatedUnion('type', [
  TextElementSchema,
  ShapeElementSchema,
  ImageElementSchema,
  SvgElementSchema,
  BaseElementSchema.extend({ type: z.literal('table') }).passthrough(),
  BaseElementSchema.extend({ type: z.literal('chart') }).passthrough(),
]);

export function sanitizeSvgCode(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const svgMatch = raw.match(/<svg[\s\S]*<\/svg>/i);
  if (!svgMatch) return '';

  let cleaned = svgMatch[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');

  cleaned = cleaned.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    let nextAttrs = attrs || '';
    if (!/\bviewBox\s*=/i.test(nextAttrs)) {
      const wMatch = nextAttrs.match(/\bwidth\s*=\s*["']\s*(\d+(?:\.\d+)?)(?:px)?\s*["']/i);
      const hMatch = nextAttrs.match(/\bheight\s*=\s*["']\s*(\d+(?:\.\d+)?)(?:px)?\s*["']/i);
      const vw = wMatch ? wMatch[1] : '200';
      const vh = hMatch ? hMatch[1] : '200';
      nextAttrs += ` viewBox="0 0 ${vw} ${vh}"`;
    }
    if (!/\bxmlns\s*=/i.test(nextAttrs)) {
      nextAttrs += ' xmlns="http://www.w3.org/2000/svg"';
    }
    if (/\bwidth\s*=/i.test(nextAttrs)) {
      nextAttrs = nextAttrs.replace(/\bwidth\s*=\s*(?:"[^"]*"|'[^']*')/i, 'width="100%"');
    } else {
      nextAttrs += ' width="100%"';
    }
    if (/\bheight\s*=/i.test(nextAttrs)) {
      nextAttrs = nextAttrs.replace(/\bheight\s*=\s*(?:"[^"]*"|'[^']*')/i, 'height="100%"');
    } else {
      nextAttrs += ' height="100%"';
    }
    return `<svg${nextAttrs}>`;
  });

  return cleaned;
}

export function clampCoordinate(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * 根据字号、内边距与行宽估算文本最小所需高度，避免 LLM 输出的文本框过矮导致字体被截断
 */
export function estimateMinTextHeight(
  text: string,
  width: number,
  fontSize: number,
  lineHeight: number,
  padTop: number,
  padBottom: number,
  padLeft = 0,
  padRight = 0
): number {
  const usableW = Math.max(40, width - padLeft - padRight);
  const rawLines = (text || ' ').split(/\r?\n/);
  let totalVisualLines = 0;

  for (const line of rawLines) {
    if (!line) {
      totalVisualLines += 1;
      continue;
    }
    // 粗略估算混合中英文字符宽度：CJK 约 1.0em，ASCII 约 0.56em
    let linePx = 0;
    for (const ch of line) {
      linePx += ch.charCodeAt(0) > 127 ? fontSize * 1.02 : fontSize * 0.58;
    }
    totalVisualLines += Math.max(1, Math.ceil(linePx / usableW));
  }

  const contentH = totalVisualLines * fontSize * lineHeight;
  return Math.ceil(contentH + padTop + padBottom + 4);
}

/**
 * 清洗并修复 LLM 流式输出的 Slide JSON，防止越界坐标、缺失 zIndex、色块遮挡文字或文本框截断
 */
export function normalizeSlideFromLLM(rawSlide: Slide): Slide {
  const rawElements = rawSlide.elements || [];

  const normalizedElements: SlideElement[] = rawElements.map((el, idx) => {
    const minSize = el.type === 'shape' || el.type === 'svg' ? 2 : 24;
    const width = clampCoordinate(el.width, minSize, LOGICAL_WIDTH);
    let height = clampCoordinate(el.height, minSize, LOGICAL_HEIGHT);
    const x = clampCoordinate(el.x, 0, Math.max(0, LOGICAL_WIDTH - width));
    const y = clampCoordinate(el.y, 0, Math.max(0, LOGICAL_HEIGHT - height));

    if (el.type === 'text') {
      const ts = el.textStyle;
      const neededH = estimateMinTextHeight(
        el.plainTextFallback || '',
        width,
        ts.fontSize,
        ts.lineHeight || 1.4,
        ts.padding?.top ?? 4,
        ts.padding?.bottom ?? 4,
        ts.padding?.left ?? 4,
        ts.padding?.right ?? 4
      );
      if (neededH > height) {
        height = Math.min(LOGICAL_HEIGHT - y, neededH);
      }
    }

    // 真实 PPT 多层叠层层级：允许底层几何/点阵/水印、错位多图拼贴、压图悬浮卡片、骑缝 SVG 徽章交错叠层，同时保证前景可读文字始终位于顶层 (40+)
    let zIndex: number;
    if (el.type === 'image' && el.placeholderMeta?.role === 'background') {
      zIndex = 0;
    } else if (el.type === 'text' && (el.opacity ?? 1) <= 0.35) {
      // 半透大数字/水印装饰文本留在底层背景上方
      zIndex = Number.isFinite(el.zIndex) ? Math.min(12, Math.max(2, Math.round(el.zIndex))) : 3 + (idx % 6);
    } else if (el.type === 'shape') {
      // shape 支持底层衬底(1..18)与压图悬浮卡片/胶囊(25..36)
      zIndex = Number.isFinite(el.zIndex) ? Math.min(36, Math.max(1, Math.round(el.zIndex))) : 4 + (idx % 12);
    } else if (el.type === 'svg') {
      // svg 支持底层点阵/几何底纹(2..10)与中上层骑缝徽章/箭头(18..38)
      zIndex = Number.isFinite(el.zIndex)
        ? Math.min(38, Math.max(2, Math.round(el.zIndex)))
        : 22 + (idx % 10);
    } else if (el.type === 'image') {
      // image 支持主图与副图错位叠压拼贴(10..34)，也可置于悬浮卡片(25..36)之下
      zIndex = Number.isFinite(el.zIndex)
        ? Math.min(34, Math.max(10, Math.round(el.zIndex)))
        : 20 + (idx % 8);
    } else if (el.type === 'table' || el.type === 'chart') {
      zIndex = Number.isFinite(el.zIndex) ? Math.min(39, Math.max(30, Math.round(el.zIndex))) : 30 + (idx % 6);
    } else {
      zIndex = Number.isFinite(el.zIndex) ? Math.max(40, Math.round(el.zIndex)) : 40 + idx;
    }

    if (el.type === 'svg') {
      return {
        ...el,
        x,
        y,
        width,
        height,
        zIndex,
        opacity: el.opacity ?? 1,
        rotation: el.rotation ?? 0,
        locked: el.locked ?? false,
        hidden: el.hidden ?? false,
        svgCode: sanitizeSvgCode(el.svgCode || ''),
      };
    }

    if (el.type === 'image') {
      return {
        ...el,
        x,
        y,
        width,
        height,
        zIndex,
        opacity: el.opacity ?? 1,
        rotation: el.rotation ?? 0,
        locked: el.locked ?? false,
        hidden: el.hidden ?? false,
        placeholderMeta: {
          ...el.placeholderMeta,
          aspectRatioLabel: computeAspectRatioLabel(width, height),
          boundDataContext: el.placeholderMeta.boundDataContext ?? [],
          boundChunkIds: el.placeholderMeta.boundChunkIds ?? [],
        },
      };
    }

    return {
      ...el,
      x,
      y,
      width,
      height,
      zIndex,
      opacity: el.opacity ?? 1,
      rotation: el.rotation ?? 0,
      locked: el.locked ?? false,
      hidden: el.hidden ?? false,
    } as SlideElement;
  });

  return {
    ...rawSlide,
    elements: normalizedElements,
    speakerNotes: rawSlide.speakerNotes ?? '',
  };
}
