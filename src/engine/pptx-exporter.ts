import PptxGenJS from 'pptxgenjs';
import { sanitizeSvgCode } from '@/schemas/deck.schema';
import { useSettingsStore } from '@/stores/settings.store';
import type { PresentationDeck, SlideElement, TipTapDocJSON } from '@/types/deck';
import { tipTapDocToPlainText } from './tiptap-static-renderer';

interface TipTapExportNode {
  type?: string;
  text?: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: TipTapExportNode[];
}

function buildRichPptxTextProps(
  doc: TipTapDocJSON | undefined,
  plainFallback: string,
  baseColorHex: string,
  baseBold: boolean,
  transparency?: number
): PptxGenJS.TextProps[] | null {
  const blocks = (doc?.content || []) as TipTapExportNode[];
  if (blocks.length === 0) return null;

  let hasCustomRunMarks = false;
  const lines: PptxGenJS.TextProps[][] = [];

  const collectRuns = (nodes: TipTapExportNode[] | undefined, prefix = ''): PptxGenJS.TextProps[] => {
    const lineRuns: PptxGenJS.TextProps[] = [];
    if (prefix) {
      lineRuns.push({
        text: prefix,
        options: { color: baseColorHex, bold: baseBold, ...(transparency ? { transparency } : {}) },
      });
    }
    for (const n of nodes || []) {
      if (n.type === 'text' && n.text) {
        let bold = baseBold;
        let italic = false;
        let color = baseColorHex;
        for (const m of n.marks || []) {
          if (m.type === 'bold') {
            bold = true;
            hasCustomRunMarks = true;
          } else if (m.type === 'italic') {
            italic = true;
            hasCustomRunMarks = true;
          } else if (m.type === 'textStyle' && typeof m.attrs?.color === 'string') {
            color = stripHash(m.attrs.color, baseColorHex);
            hasCustomRunMarks = true;
          }
        }
        lineRuns.push({
          text: n.text,
          options: {
            color,
            bold,
            italic,
            ...(transparency ? { transparency } : {}),
          },
        });
      }
    }
    return lineRuns;
  };

  for (const b of blocks) {
    if (b.type === 'bulletList' || b.type === 'orderedList') {
      (b.content || []).forEach((li, liIdx) => {
        const prefix = b.type === 'orderedList' ? `${liIdx + 1}. ` : '• ';
        const inline = li.content?.[0]?.content ?? li.content;
        const runs = collectRuns(inline, prefix);
        if (runs.length > 0) lines.push(runs);
      });
    } else {
      const runs = collectRuns(b.content);
      if (runs.length > 0) lines.push(runs);
    }
  }

  if (!hasCustomRunMarks || lines.length === 0) return null;

  const flat: PptxGenJS.TextProps[] = [];
  lines.forEach((runs, lineIdx) => {
    runs.forEach((run, rIdx) => {
      const isLastRunOfLine = rIdx === runs.length - 1;
      const isLastLine = lineIdx === lines.length - 1;
      flat.push({
        text: run.text,
        options: {
          ...run.options,
          ...(isLastRunOfLine && !isLastLine ? { breakLine: true } : {}),
        },
      });
    });
  });

  if (flat.length === 0 && plainFallback) return null;
  return flat;
}

const PX_TO_IN = 1 / 96;

function toInch(px: number): number {
  return Number((px * PX_TO_IN).toFixed(4));
}

function stripHash(hex: string | undefined, fallback = '18181B'): string {
  if (!hex) return fallback;
  const clean = hex.trim().replace('#', '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return clean
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase();
  }
  return fallback;
}

async function fetchRemoteImageAsDataUrl(url: string): Promise<string | null> {
  try {
    const isDev = typeof import.meta !== 'undefined' && Boolean(import.meta.env?.DEV);
    const resp = isDev
      ? await fetch('/api/proxy', {
          method: 'GET',
          headers: { 'x-target-url': url },
        })
      : await fetch(url);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function resolveExportImageSource(
  url: string,
  width: number,
  height: number,
  opacity = 1
): Promise<{ data?: string; path?: string }> {
  const cleanUrl = (url || '').trim();
  if (!cleanUrl) return {};

  if (cleanUrl.startsWith('data:image/svg+xml')) {
    const pngData = await new Promise<string>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(256, Math.round(width));
          canvas.height = Math.max(144, Math.round(height));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(cleanUrl);
            return;
          }
          ctx.globalAlpha = Math.max(0.05, Math.min(1, opacity));
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(cleanUrl);
        }
      };
      img.onerror = () => resolve(cleanUrl);
      img.src = cleanUrl;
    });
    return { data: pngData };
  }

  if (cleanUrl.startsWith('data:')) {
    return { data: cleanUrl };
  }

  if (/^https?:\/\//i.test(cleanUrl)) {
    const base64Data = await fetchRemoteImageAsDataUrl(cleanUrl);
    if (base64Data) {
      return { data: base64Data };
    }
    return { path: cleanUrl };
  }

  return { path: cleanUrl };
}

export async function exportDeckToPptx(deck: PresentationDeck): Promise<void> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
  pptx.title = deck.title || 'PPTer Presentation';
  pptx.author = 'PPTer Studio';

  for (const slide of [...deck.slides].sort((a, b) => a.order - b.order)) {
    const pSlide = pptx.addSlide();

    if (slide.background.type === 'image' && slide.background.imageSlot?.imageUrl) {
      const bgImg = await resolveExportImageSource(slide.background.imageSlot.imageUrl, 1280, 720, 1);
      if (bgImg.data) {
        pSlide.background = { data: bgImg.data };
      } else if (bgImg.path) {
        pSlide.background = { path: bgImg.path };
      }
    } else {
      pSlide.background = {
        color: stripHash(slide.background.solidColor || deck.theme.colors.background, 'FFFFFF'),
      };
    }

    if (slide.speakerNotes && useSettingsStore.getState().exportIncludeNotes) {
      pSlide.addNotes(slide.speakerNotes);
    }

    const elements = [...slide.elements]
      .filter((el) => !el.hidden)
      .sort((a, b) => a.zIndex - b.zIndex);

    for (const el of elements) {
      await appendElementToSlide(pptx, pSlide, el, deck.theme.colors.border);
    }
  }

  const safeTitle = (deck.title || 'presentation').replace(/[\\/:*?"<>|]/g, '_');
  await pptx.writeFile({ fileName: `${safeTitle}.pptx` });
}

async function appendElementToSlide(
  pptx: PptxGenJS,
  pSlide: PptxGenJS.Slide,
  el: SlideElement,
  borderFallback: string
) {
  const x = toInch(el.x);
  const y = toInch(el.y);
  const w = toInch(Math.max(4, el.width));
  const h = toInch(Math.max(4, el.height));

  if (el.type === 'shape') {
    const shapeType =
      el.shapeKind === 'ellipse'
        ? pptx.ShapeType.ellipse
        : el.shapeKind === 'rounded_rect'
          ? pptx.ShapeType.roundRect
          : el.shapeKind === 'triangle'
            ? pptx.ShapeType.triangle
            : el.shapeKind === 'line'
              ? pptx.ShapeType.line
              : pptx.ShapeType.rect;

    pSlide.addShape(shapeType, {
      x,
      y,
      w,
      h,
      rotate: el.rotation || 0,
      fill:
        el.fillColor && el.fillColor !== 'transparent'
          ? { color: stripHash(el.fillColor), transparency: Math.round((1 - el.opacity) * 100) }
          : undefined,
      line:
        el.strokeWidth > 0 && el.strokeColor !== 'transparent'
          ? {
              color: stripHash(el.strokeColor, stripHash(borderFallback)),
              pt: el.strokeWidth,
              dashType: el.dashed ? 'dash' : 'solid',
            }
          : { color: 'FFFFFF', transparency: 100, pt: 0 },
    });
    return;
  }

  if (el.type === 'text') {
    const plain = tipTapDocToPlainText(el.content) || el.plainTextFallback || '';
    const transparency = el.opacity < 1 ? Math.round((1 - el.opacity) * 100) : undefined;
    const baseColorHex = stripHash(el.textStyle.color, '18181B');
    const baseBold = el.textStyle.fontWeight === 'bold' || el.textStyle.fontWeight === 'semibold';
    const richRuns = buildRichPptxTextProps(
      el.content,
      plain,
      baseColorHex,
      baseBold,
      transparency
    );
    pSlide.addText(richRuns ?? plain, {
      x,
      y,
      w,
      h,
      rotate: el.rotation || 0,
      fontSize: Math.max(8, Math.round(el.textStyle.fontSize * 0.75)),
      color: baseColorHex,
      transparency,
      bold: baseBold,
      align: el.textStyle.textAlign === 'justify' ? 'left' : el.textStyle.textAlign,
      valign: el.textStyle.verticalAlign,
      fill:
        el.fillColor && el.fillColor !== 'transparent'
          ? { color: stripHash(el.fillColor), ...(transparency ? { transparency } : {}) }
          : undefined,
      line:
        el.borderWidth && el.borderWidth > 0 && el.borderColor && el.borderColor !== 'transparent'
          ? { color: stripHash(el.borderColor, stripHash(borderFallback)), pt: el.borderWidth }
          : undefined,
      margin: [
        toInch(el.textStyle.padding.top),
        toInch(el.textStyle.padding.right),
        toInch(el.textStyle.padding.bottom),
        toInch(el.textStyle.padding.left),
      ],
    });
    return;
  }

  if (el.type === 'image') {
    if (el.sourceMode !== 'placeholder' && el.imageUrl) {
      const imgSrc = await resolveExportImageSource(el.imageUrl, el.width * 2, el.height * 2, el.opacity);
      if (imgSrc.data || imgSrc.path) {
        pSlide.addImage({
          ...(imgSrc.data ? { data: imgSrc.data } : { path: imgSrc.path }),
          x,
          y,
          w,
          h,
          rotate: el.rotation || 0,
          rounding: el.cornerRadius > 40,
        });
      }
    } else {
      // 未生图的占位区域导出为带虚线边框的语义占位框
      pSlide.addShape(pptx.ShapeType.roundRect, {
        x,
        y,
        w,
        h,
        fill: { color: 'F4F4F5' },
        line: { color: 'A1A1AA', pt: 1.5, dashType: 'dash' },
      });
      pSlide.addText(
        `[占位: ${el.placeholderMeta.role}] ${el.placeholderMeta.prompt}`,
        {
          x,
          y,
          w,
          h,
          fontSize: 11,
          color: '71717A',
          align: 'center',
          valign: 'middle',
        }
      );
    }
    return;
  }

  if (el.type === 'table') {
    const rows = el.rows.map((r) =>
      r.cells.map((c) => ({
        text: c.text,
        options: {
          bold: Boolean(c.isHeader),
          color: stripHash(c.textColor, c.isHeader ? 'FAFAFA' : '18181B'),
          fill: {
            color: stripHash(
              c.fillColor,
              c.isHeader ? stripHash(el.headerFillColor, '18181B') : 'FFFFFF'
            ),
          },
          align: c.align || 'left',
          fontSize: 11,
        },
      }))
    );
    pSlide.addTable(rows, {
      x,
      y,
      w,
      h,
      border: { pt: 1, color: stripHash(el.borderColor, 'E4E4E7') },
    });
    return;
  }

  if (el.type === 'chart') {
    const chartType =
      el.chartKind === 'line'
        ? pptx.ChartType.line
        : el.chartKind === 'pie' || el.chartKind === 'donut'
          ? pptx.ChartType.pie
          : pptx.ChartType.bar;

    const chartData = el.series.map((s) => ({
      name: s.name,
      labels: el.labels,
      values: s.data,
    }));

    pSlide.addChart(chartType, chartData, {
      x,
      y,
      w,
      h,
      showLegend: el.showLegend,
      showTitle: Boolean(el.title),
      title: el.title || '',
    });
    return;
  }

  if (el.type === 'svg') {
    const cleanSvg = sanitizeSvgCode(el.svgCode);
    if (!cleanSvg) return;
    const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cleanSvg)}`;
    const svgSrc = await resolveExportImageSource(
      svgDataUrl,
      Math.max(120, el.width * 2),
      Math.max(120, el.height * 2),
      el.opacity
    );
    if (svgSrc.data || svgSrc.path) {
      pSlide.addImage({
        ...(svgSrc.data ? { data: svgSrc.data } : { path: svgSrc.path }),
        x,
        y,
        w,
        h,
        rotate: el.rotation || 0,
      });
    }
  }
}
