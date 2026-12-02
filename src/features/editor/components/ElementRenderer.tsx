import React, { useLayoutEffect, useRef, useState } from 'react';
import { TipTapStaticRenderer, plainTextToTipTapDoc } from '@/engine/tiptap-static-renderer';
import { cn } from '@/lib/utils';
import { sanitizeSvgCode } from '@/schemas/deck.schema';
import { useDeckStore } from '@/stores/deck.store';
import type {
  ChartElement,
  ShapeElement,
  SlideElement,
  SvgElement,
  TableElement,
  TextElement,
  ThemeConfig,
} from '@/types/deck';
import { PlaceholderCard } from './PlaceholderCard';
import { TipTapTextEditor } from './TipTapTextEditor';

function SimpleSvgChart({
  element,
  themeColors,
}: {
  element: ChartElement;
  themeColors?: ThemeConfig['colors'];
}) {
  const { labels, series, chartKind, title } = element;
  const w = Math.max(240, element.width);
  const h = Math.max(180, element.height);
  const padL = 44;
  const padR = 24;
  const padT = title ? 48 : 24;
  const padB = 42;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const allValues = series.flatMap((s) => s.data);
  const maxVal = Math.max(...allValues, 10);
  const chartPalette = themeColors
    ? [themeColors.primary, themeColors.accent, themeColors.secondary, '#10b981', '#f59e0b']
    : ['#18181b', '#2563eb', '#10b981', '#f59e0b', '#6366f1'];

  if (chartKind === 'pie' || chartKind === 'donut') {
    const vals = series[0]?.data || [30, 40, 30];
    const total = Math.max(1, vals.reduce((a, b) => a + b, 0));
    const cx = w / 2;
    const cy = h / 2 + 8;
    const r = Math.min(plotW, plotH) * 0.36;
    let angle = -Math.PI / 2;

    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full bg-white rounded-lg border border-zinc-200">
        {title && (
          <text x={20} y={28} fontSize={15} fontWeight={700} fill="#18181b">
            {title}
          </text>
        )}
        {vals.map((v, i) => {
          const slice = (v / total) * Math.PI * 2;
          const x1 = cx + r * Math.cos(angle);
          const y1 = cy + r * Math.sin(angle);
          const x2 = cx + r * Math.cos(angle + slice);
          const y2 = cy + r * Math.sin(angle + slice);
          const largeArc = slice > Math.PI ? 1 : 0;
          const d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
          angle += slice;
          return <path key={i} d={d} fill={chartPalette[i % chartPalette.length]} stroke="#ffffff" strokeWidth={2} />;
        })}
        {chartKind === 'donut' && <circle cx={cx} cy={cy} r={r * 0.52} fill="#ffffff" />}
      </svg>
    );
  }

  const groupW = plotW / Math.max(1, labels.length);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full bg-white rounded-lg border border-zinc-200">
      {title && (
        <text x={20} y={28} fontSize={15} fontWeight={700} fill="#18181b">
          {title}
        </text>
      )}
      {/* Grid lines */}
      {[0, 0.25, 0.5, 0.75, 1].map((t, i) => {
        const y = padT + plotH * (1 - t);
        return (
          <g key={i}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#e4e4e7" strokeDasharray="3 3" />
            <text x={padL - 8} y={y + 4} textAnchor="end" fontSize={10} fill="#71717a">
              {Math.round(maxVal * t)}
            </text>
          </g>
        );
      })}

      {chartKind === 'line' ? (
        series.map((s, sIdx) => {
          const stroke = s.color || chartPalette[sIdx % chartPalette.length];
          const pts = s.data.map((val, idx) => {
            const x = padL + idx * groupW + groupW / 2;
            const y = padT + plotH * (1 - val / maxVal);
            return `${x},${y}`;
          });
          return (
            <g key={s.name}>
              <polyline fill="none" stroke={stroke} strokeWidth={3} points={pts.join(' ')} />
              {s.data.map((val, idx) => {
                const x = padL + idx * groupW + groupW / 2;
                const y = padT + plotH * (1 - val / maxVal);
                return (
                  <g key={idx}>
                    <circle cx={x} cy={y} r={5} fill="#ffffff" stroke={stroke} strokeWidth={2.5} />
                    <text x={x} y={y - 10} textAnchor="middle" fontSize={11} fontWeight={600} fill="#18181b">
                      {val}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })
      ) : (
        labels.map((_, lIdx) =>
          series.map((s, sIdx) => {
            const val = s.data[lIdx] ?? 0;
            const barW = Math.min(34, (groupW * 0.68) / Math.max(1, series.length));
            const totalSeriesW = barW * series.length + (series.length - 1) * 4;
            const startX = padL + lIdx * groupW + (groupW - totalSeriesW) / 2;
            const bx = startX + sIdx * (barW + 4);
            const bh = Math.max(4, (val / maxVal) * plotH);
            const by = padT + plotH - bh;
            const fill = s.color || chartPalette[sIdx % chartPalette.length];
            return (
              <g key={`${lIdx}-${sIdx}`}>
                <rect x={bx} y={by} width={barW} height={bh} rx={4} fill={fill} />
                <text x={bx + barW / 2} y={by - 5} textAnchor="middle" fontSize={10} fontWeight={600} fill="#3f3f46">
                  {val}
                </text>
              </g>
            );
          })
        )
      )}

      {labels.map((lbl, idx) => (
        <text
          key={lbl}
          x={padL + idx * groupW + groupW / 2}
          y={h - 16}
          textAnchor="middle"
          fontSize={11}
          fill="#52525b"
        >
          {lbl}
        </text>
      ))}
    </svg>
  );
}

function ShapeSvg({ element }: { element: ShapeElement }) {
  const { width, height, shapeKind, fillColor, strokeColor, strokeWidth, cornerRadius = 0, dashed } =
    element;
  const dash = dashed ? '6 4' : undefined;

  if (shapeKind === 'ellipse') {
    return (
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full overflow-visible">
        <ellipse
          cx={width / 2}
          cy={height / 2}
          rx={Math.max(1, width / 2 - strokeWidth)}
          ry={Math.max(1, height / 2 - strokeWidth)}
          fill={fillColor}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeDasharray={dash}
        />
      </svg>
    );
  }

  if (shapeKind === 'triangle') {
    return (
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full overflow-visible">
        <polygon
          points={`${width / 2},${strokeWidth} ${width - strokeWidth},${height - strokeWidth} ${strokeWidth},${height - strokeWidth}`}
          fill={fillColor}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeDasharray={dash}
        />
      </svg>
    );
  }

  if (shapeKind === 'line' || shapeKind === 'arrow') {
    const isVertical = shapeKind === 'line' && height > width * 1.5;
    const cy = height / 2;
    const cx = width / 2;
    return (
      <svg viewBox={`0 0 ${Math.max(2, width)} ${Math.max(2, height)}`} className="w-full h-full overflow-visible">
        <line
          x1={isVertical ? cx : 0}
          y1={isVertical ? 0 : cy}
          x2={isVertical ? cx : shapeKind === 'arrow' ? Math.max(0, width - 10) : width}
          y2={isVertical ? height : cy}
          stroke={strokeColor !== 'transparent' ? strokeColor : fillColor}
          strokeWidth={Math.max(2, strokeWidth)}
          strokeDasharray={dash}
        />
        {shapeKind === 'arrow' && (
          <polygon
            points={`${width},${cy} ${width - 12},${cy - 6} ${width - 12},${cy + 6}`}
            fill={strokeColor !== 'transparent' ? strokeColor : fillColor}
          />
        )}
      </svg>
    );
  }

  return (
    <div
      className="w-full h-full"
      style={{
        backgroundColor: fillColor,
        borderColor: strokeColor,
        borderWidth: `${strokeWidth}px`,
        borderStyle: dashed ? 'dashed' : 'solid',
        borderRadius: `${shapeKind === 'rounded_rect' ? cornerRadius || 10 : cornerRadius}px`,
      }}
    />
  );
}

function TableRender({ element }: { element: TableElement }) {
  return (
    <div
      className="w-full h-full overflow-hidden rounded-lg border bg-white text-zinc-900"
      style={{ borderColor: element.borderColor }}
    >
      <table className="w-full h-full border-collapse text-xs">
        <tbody>
          {element.rows.map((row, rIdx) => (
            <tr key={rIdx}>
              {row.cells.map((cell, cIdx) => {
                const isHeader = Boolean(cell.isHeader || rIdx === 0);
                return (
                  <td
                    key={cIdx}
                    className={cn('px-3 py-1.5 border', isHeader && 'font-semibold')}
                    style={{
                      borderColor: element.borderColor,
                      backgroundColor:
                        cell.fillColor ?? (isHeader ? element.headerFillColor : '#ffffff'),
                      color: cell.textColor ?? (isHeader ? '#ffffff' : '#18181b'),
                      textAlign: cell.align ?? 'left',
                    }}
                  >
                    {cell.text}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SvgRender({ element }: { element: SvgElement }) {
  const safeSvg = sanitizeSvgCode(element.svgCode);
  if (!safeSvg) {
    return (
      <div className="w-full h-full border border-dashed border-zinc-300 rounded flex items-center justify-center text-[11px] text-zinc-400">
        SVG 矢量图
      </div>
    );
  }
  return (
    <div
      className="w-full h-full [&_svg]:w-full [&_svg]:h-full [&_svg]:block pointer-events-none"
      dangerouslySetInnerHTML={{ __html: safeSvg }}
    />
  );
}

const SHADOW_MAP: Record<string, string> = {
  none: 'none',
  sm: '0 2px 10px -2px rgba(9, 9, 11, 0.08), 0 1px 3px rgba(9, 9, 11, 0.05)',
  md: '0 10px 25px -5px rgba(9, 9, 11, 0.12), 0 4px 10px -4px rgba(9, 9, 11, 0.06)',
};

function AutoFitTextBox({
  element,
  baseStyle,
  interactive,
  isEditingText,
  onPointerDown,
  onDoubleClick,
  onCommitText,
  onCancelText,
}: {
  element: TextElement;
  baseStyle: React.CSSProperties;
  interactive: boolean;
  isEditingText?: boolean;
  onPointerDown?: (e: React.PointerEvent) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
  onCommitText?: (textEl: TextElement, doc: TextElement['content'], plain: string) => void;
  onCancelText?: () => void;
}) {
  const ts = element.textStyle;
  const boxRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [fittedFontSize, setFittedFontSize] = useState(ts.fontSize);

  useLayoutEffect(() => {
    setFittedFontSize(ts.fontSize);
  }, [ts.fontSize, element.width, element.height, element.plainTextFallback]);

  useLayoutEffect(() => {
    if (isEditingText || ts.autoFit === 'none') return;
    const boxEl = boxRef.current;
    const innerEl = contentRef.current;
    if (!boxEl || !innerEl) return;

    const availH = boxEl.clientHeight - ts.padding.top - ts.padding.bottom;
    if (availH <= 0) return;

    if (innerEl.scrollHeight > availH + 2 && fittedFontSize > 11) {
      setFittedFontSize((prev) => Math.max(11, prev - 1.5));
    }
  }, [fittedFontSize, isEditingText, ts.autoFit, ts.padding.top, ts.padding.bottom]);

  const justify =
    ts.verticalAlign === 'middle'
      ? 'center'
      : ts.verticalAlign === 'bottom'
        ? 'flex-end'
        : 'flex-start';

  const weightMap: Record<string, number> = {
    normal: 400,
    medium: 500,
    semibold: 600,
    bold: 700,
  };

  const hasCardBg = Boolean(
    (element.fillColor && element.fillColor !== 'transparent') || (element.borderWidth ?? 0) > 0
  );

  return (
    <div
      ref={boxRef}
      style={{
        ...baseStyle,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: justify,
        fontFamily: ts.fontFamily,
        fontSize: `${fittedFontSize}px`,
        fontWeight: weightMap[ts.fontWeight || 'normal'],
        color: ts.color,
        lineHeight: ts.lineHeight,
        letterSpacing: ts.letterSpacing ? `${ts.letterSpacing}px` : undefined,
        textAlign: ts.textAlign,
        padding: `${ts.padding.top}px ${ts.padding.right}px ${ts.padding.bottom}px ${ts.padding.left}px`,
        backgroundColor: element.fillColor,
        borderColor: element.borderColor,
        borderWidth: element.borderWidth ? `${element.borderWidth}px` : undefined,
        borderStyle: element.borderWidth ? 'solid' : undefined,
        borderRadius: element.cornerRadius ? `${element.cornerRadius}px` : undefined,
        boxShadow: element.shadow ? SHADOW_MAP[element.shadow] : undefined,
        overflow: hasCardBg ? 'hidden' : 'visible',
      }}
      className={cn('select-none', interactive && !element.locked && 'cursor-move')}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
    >
      {isEditingText && interactive ? (
        <TipTapTextEditor
          element={element}
          onCommit={(doc, plain) => onCommitText?.(element, doc, plain)}
          onCancel={() => onCancelText?.()}
        />
      ) : (
        <div ref={contentRef} className="w-full">
          <TipTapStaticRenderer
            doc={
              element.content?.content?.length
                ? element.content
                : plainTextToTipTapDoc(element.plainTextFallback)
            }
          />
        </div>
      )}
    </div>
  );
}

export function ElementRenderer({
  element,
  isEditingText,
  interactive = true,
  showBeforeAfter = false,
  onPointerDown,
  onDoubleClick,
  onCommitText,
  onCancelText,
  onRetryImage,
}: {
  element: SlideElement;
  isEditingText?: boolean;
  interactive?: boolean;
  showBeforeAfter?: boolean;
  onPointerDown?: (e: React.PointerEvent) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
  onCommitText?: (textEl: TextElement, doc: TextElement['content'], plain: string) => void;
  onCancelText?: () => void;
  onRetryImage?: () => void;
}) {
  const themeColors = useDeckStore((s) => s.deck?.theme.colors);
  if (element.hidden) return null;

  const baseStyle: React.CSSProperties = {
    position: 'absolute',
    left: `${element.x}px`,
    top: `${element.y}px`,
    width: `${element.width}px`,
    height: `${element.height}px`,
    transform: element.rotation ? `rotate(${element.rotation}deg)` : undefined,
    zIndex: element.zIndex,
    opacity: element.opacity,
  };

  if (element.type === 'text') {
    return (
      <AutoFitTextBox
        element={element}
        baseStyle={baseStyle}
        interactive={interactive}
        isEditingText={isEditingText}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
        onCommitText={onCommitText}
        onCancelText={onCancelText}
      />
    );
  }

  if (element.type === 'shape') {
    return (
      <div
        style={{
          ...baseStyle,
          boxShadow: element.shadow ? SHADOW_MAP[element.shadow] : undefined,
          borderRadius: element.cornerRadius ? `${element.cornerRadius}px` : undefined,
        }}
        className={cn('select-none', interactive && !element.locked && 'cursor-move')}
        onPointerDown={onPointerDown}
      >
        <ShapeSvg element={element} />
      </div>
    );
  }

  if (element.type === 'image') {
    return (
      <div
        style={baseStyle}
        className={cn('select-none', interactive && !element.locked && 'cursor-move')}
        onPointerDown={onPointerDown}
      >
        <PlaceholderCard
          element={element}
          showBeforeAfter={showBeforeAfter}
          interactive={interactive}
          onRetry={onRetryImage}
        />
      </div>
    );
  }

  if (element.type === 'table') {
    return (
      <div
        style={baseStyle}
        className={cn('select-none', interactive && !element.locked && 'cursor-move')}
        onPointerDown={onPointerDown}
      >
        <TableRender element={element} />
      </div>
    );
  }

  if (element.type === 'chart') {
    return (
      <div
        style={baseStyle}
        className={cn('select-none', interactive && !element.locked && 'cursor-move')}
        onPointerDown={onPointerDown}
      >
        <SimpleSvgChart element={element} themeColors={themeColors} />
      </div>
    );
  }

  if (element.type === 'svg') {
    return (
      <div
        style={baseStyle}
        className={cn('select-none', interactive && !element.locked && 'cursor-move')}
        onPointerDown={onPointerDown}
      >
        <SvgRender element={element} />
      </div>
    );
  }

  return null;
}
