import { computeAspectRatioLabel, LOGICAL_HEIGHT, LOGICAL_WIDTH } from '@/engine/geometry';
import { plainTextToTipTapDoc } from '@/engine/tiptap-static-renderer';
import { normalizeSlideFromLLM, sanitizeSvgCode } from '@/schemas/deck.schema';
import type {
  ImageElement,
  PlaceholderRole,
  ShapeElement,
  Slide,
  SlideElement,
  SvgElement,
  ThemeConfig,
} from '@/types/deck';
import type { MaterialChunk, MaterialSource } from '@/types/project';
import { pickReferenceLayoutsForRole } from './gorden-skill-service';

export interface AgentToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface AgentToolCallLog {
  id: string;
  toolName: string;
  label: string;
  summary: string;
  status: 'running' | 'done' | 'error';
}

export interface AgentToolExecutionContext {
  materials: MaterialSource[];
  theme: ThemeConfig;
  currentSlide?: Slide;
  onSlideMutated?: (nextSlide: Slide) => void;
}

export type SvgWidgetKind =
  | 'dot_grid_bg'
  | 'concentric_rings'
  | 'diagonal_band'
  | 'flow_arrow'
  | 'curved_up_arrow'
  | 'vs_badge'
  | 'ring_gauge'
  | 'funnel_3step'
  | 'timeline_bar'
  | 'icon_badge';

export type SvgWidgetIconType = 'trend' | 'target' | 'shield' | 'grid' | 'spark' | 'cycle';

export interface BuildSvgWidgetResult {
  kind: SvgWidgetKind;
  svgCode: string;
  recommendedWidth: number;
  recommendedHeight: number;
  recommendedZIndex: number;
  recommendedOpacity: number;
  usageTip: string;
}

function escapeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeColor(color: string | undefined, fallback: string): string {
  if (!color || typeof color !== 'string') return fallback;
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed) || /^[a-zA-Z]+$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

/**
 * 内置 SVG 矢量组件生成器：返回严格单行、全单引号、带有准确 viewBox 的可直接入画布矢量代码
 */
export function buildSvgWidget(
  params: {
    kind: SvgWidgetKind;
    primaryColor?: string;
    accentColor?: string;
    label?: string;
    percent?: number;
    iconType?: SvgWidgetIconType;
  },
  theme?: ThemeConfig
): BuildSvgWidgetResult {
  const primary = sanitizeColor(params.primaryColor, theme?.colors.primary ?? '#18181b');
  const accent = sanitizeColor(params.accentColor, theme?.colors.accent ?? '#2563eb');
  const border = theme?.colors.border ?? '#e4e4e7';
  const surface = theme?.colors.surface ?? '#f8fafc';
  const textPrimary = theme?.colors.textPrimary ?? '#18181b';

  switch (params.kind) {
    case 'dot_grid_bg': {
      const dots: string[] = [];
      for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 12; col++) {
          dots.push(`<circle cx='${14 + col * 24}' cy='${14 + row * 24}' r='2.4' fill='${accent}'/>`);
        }
      }
      return {
        kind: 'dot_grid_bg',
        svgCode: `<svg viewBox='0 0 296 200' xmlns='http://www.w3.org/2000/svg'>${dots.join('')}</svg>`,
        recommendedWidth: 320,
        recommendedHeight: 220,
        recommendedZIndex: 3,
        recommendedOpacity: 0.2,
        usageTip: '放在底层(zIndex 2..8)，压在空白角落或卡片后方增添画报纵深感',
      };
    }

    case 'concentric_rings': {
      const svgCode = `<svg viewBox='0 0 360 360' xmlns='http://www.w3.org/2000/svg'><circle cx='180' cy='180' r='164' stroke='${accent}' stroke-width='1.5' stroke-dasharray='6 8' fill='none' opacity='0.55'/><circle cx='180' cy='180' r='126' stroke='${primary}' stroke-width='1.8' fill='none' opacity='0.35'/><circle cx='180' cy='180' r='86' stroke='${accent}' stroke-width='1.4' stroke-dasharray='3 6' fill='none' opacity='0.45'/><circle cx='180' cy='180' r='44' stroke='${accent}' stroke-width='1.8' fill='none' opacity='0.65'/></svg>`;
      return {
        kind: 'concentric_rings',
        svgCode,
        recommendedWidth: 360,
        recommendedHeight: 360,
        recommendedZIndex: 4,
        recommendedOpacity: 0.24,
        usageTip: '可做底层视觉中心光环，或置于中心卡片/配图后方做辐射衬底',
      };
    }

    case 'diagonal_band': {
      const svgCode = `<svg viewBox='0 0 480 280' xmlns='http://www.w3.org/2000/svg'><line x1='24' y1='268' x2='244' y2='12' stroke='${accent}' stroke-width='2' opacity='0.45'/><line x1='64' y1='268' x2='284' y2='12' stroke='${primary}' stroke-width='1.5' stroke-dasharray='8 6' opacity='0.35'/><line x1='104' y1='268' x2='324' y2='12' stroke='${accent}' stroke-width='1' opacity='0.28'/></svg>`;
      return {
        kind: 'diagonal_band',
        svgCode,
        recommendedWidth: 480,
        recommendedHeight: 280,
        recommendedZIndex: 3,
        recommendedOpacity: 0.3,
        usageTip: '轻盈细线斜切几何装饰，避免大块填色并打破方正呆板感',
      };
    }

    case 'curved_up_arrow': {
      const svgCode = `<svg viewBox='0 0 460 110' xmlns='http://www.w3.org/2000/svg'><defs><marker id='cArr' markerWidth='10' markerHeight='10' refX='7' refY='3.5' orient='auto'><path d='M0,0 L8,3.5 L0,7 Z' fill='${accent}'/></marker></defs><path d='M16,92 Q210,72 436,18' stroke='${accent}' stroke-width='3.5' stroke-dasharray='8 6' stroke-linecap='round' fill='none' marker-end='url(#cArr)'/></svg>`;
      return {
        kind: 'curved_up_arrow',
        svgCode,
        recommendedWidth: 460,
        recommendedHeight: 110,
        recommendedZIndex: 34,
        recommendedOpacity: 1,
        usageTip: '适合跨卡片上方骑缝叠放，表达递进或增长趋势',
      };
    }

    case 'flow_arrow': {
      const svgCode = `<svg viewBox='0 0 64 36' xmlns='http://www.w3.org/2000/svg'><defs><marker id='fArr' markerWidth='8' markerHeight='8' refX='6' refY='3' orient='auto'><path d='M0,0 L7,3 L0,6 Z' fill='${accent}'/></marker></defs><path d='M4,18 L52,18' stroke='${accent}' stroke-width='3' stroke-linecap='round' fill='none' marker-end='url(#fArr)'/></svg>`;
      return {
        kind: 'flow_arrow',
        svgCode,
        recommendedWidth: 48,
        recommendedHeight: 32,
        recommendedZIndex: 34,
        recommendedOpacity: 1,
        usageTip: '可骑缝压在相邻两张卡片边界处串联因果/时序流程',
      };
    }

    case 'vs_badge': {
      const badgeLabel = escapeXmlText((params.label || 'VS').slice(0, 6));
      const svgCode = `<svg viewBox='0 0 80 110' xmlns='http://www.w3.org/2000/svg'><path d='M40,6 V24 M40,86 V104' stroke='${border}' stroke-width='2.2' stroke-dasharray='4 3'/><circle cx='40' cy='55' r='28' fill='${accent}'/><circle cx='40' cy='55' r='32' stroke='${accent}' stroke-width='1.5' opacity='0.35' fill='none'/><text x='40' y='61' text-anchor='middle' font-size='18' font-weight='bold' fill='#ffffff'>${badgeLabel}</text></svg>`;
      return {
        kind: 'vs_badge',
        svgCode,
        recommendedWidth: 76,
        recommendedHeight: 104,
        recommendedZIndex: 35,
        recommendedOpacity: 1,
        usageTip: '直接骑缝叠在左右双栏对比卡片交界处',
      };
    }

    case 'ring_gauge': {
      const pct = Math.max(0, Math.min(100, Math.round(params.percent ?? 82)));
      const dash = Number((pct * 2.26).toFixed(1));
      const labelTxt = escapeXmlText((params.label || `${pct}%`).slice(0, 8));
      const svgCode = `<svg viewBox='0 0 96 96' xmlns='http://www.w3.org/2000/svg'><circle cx='48' cy='48' r='36' stroke='${border}' stroke-width='9' fill='${surface}'/><circle cx='48' cy='48' r='36' stroke='${accent}' stroke-width='9' stroke-dasharray='${dash} 226' stroke-linecap='round' transform='rotate(-90 48 48)' fill='none'/><text x='48' y='54' text-anchor='middle' font-size='17' font-weight='bold' fill='${textPrimary}'>${labelTxt}</text></svg>`;
      return {
        kind: 'ring_gauge',
        svgCode,
        recommendedWidth: 96,
        recommendedHeight: 96,
        recommendedZIndex: 33,
        recommendedOpacity: 1,
        usageTip: '可放在指标卡内，也可作为悬浮圆形进度徽章叠在配图边角',
      };
    }

    case 'funnel_3step': {
      const svgCode = `<svg viewBox='0 0 320 210' xmlns='http://www.w3.org/2000/svg'><polygon points='20,16 300,16 266,68 54,68' fill='${primary}' opacity='0.88'/><polygon points='58,78 262,78 230,130 90,130' fill='${accent}' opacity='0.88'/><polygon points='94,140 226,140 198,194 122,194' fill='${accent}' opacity='0.6'/></svg>`;
      return {
        kind: 'funnel_3step',
        svgCode,
        recommendedWidth: 320,
        recommendedHeight: 210,
        recommendedZIndex: 24,
        recommendedOpacity: 1,
        usageTip: '三层漏斗图解，配合右侧文本标注或转化率标签',
      };
    }

    case 'timeline_bar': {
      const svgCode = `<svg viewBox='0 0 880 48' xmlns='http://www.w3.org/2000/svg'><line x1='36' y1='24' x2='844' y2='24' stroke='${border}' stroke-width='4' stroke-linecap='round'/><line x1='36' y1='24' x2='620' y2='24' stroke='${accent}' stroke-width='4' stroke-linecap='round'/><circle cx='80' cy='24' r='10' fill='${primary}'/><circle cx='340' cy='24' r='10' fill='${accent}'/><circle cx='600' cy='24' r='10' fill='${accent}'/><circle cx='840' cy='24' r='10' fill='${surface}' stroke='${accent}' stroke-width='3'/></svg>`;
      return {
        kind: 'timeline_bar',
        svgCode,
        recommendedWidth: 880,
        recommendedHeight: 48,
        recommendedZIndex: 30,
        recommendedOpacity: 1,
        usageTip: '横向四节点时间轴干线，卡片可上下错落骑跨节点两侧',
      };
    }

    case 'icon_badge':
    default: {
      const iconType = params.iconType ?? 'trend';
      let inner = `<path d='M10,28 L18,20 L24,25 L34,14' stroke='${accent}' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round' fill='none'/><polyline points='28,14 34,14 34,20' stroke='${accent}' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round' fill='none'/>`;
      if (iconType === 'target') {
        inner = `<circle cx='22' cy='22' r='11' stroke='${primary}' stroke-width='2.2' fill='none'/><circle cx='22' cy='22' r='5' fill='${accent}'/><path d='M22,7 L22,11 M22,33 L22,37 M7,22 L11,22 M33,22 L37,22' stroke='${primary}' stroke-width='2.2' stroke-linecap='round'/>`;
      } else if (iconType === 'shield') {
        inner = `<path d='M22,10 L32,15 V22 C32,28.5 27.6,33.6 22,35.5 C16.4,33.6 12,28.5 12,22 V15 L22,10 Z' stroke='${accent}' stroke-width='2.2' fill='none'/><path d='M17.5,22 L20.8,25.2 L27,18.8' stroke='${primary}' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round' fill='none'/>`;
      } else if (iconType === 'grid') {
        inner = `<rect x='11' y='13' width='9' height='9' rx='2' stroke='${primary}' stroke-width='2' fill='none'/><rect x='24' y='13' width='9' height='9' rx='2' stroke='${accent}' stroke-width='2' fill='none'/><rect x='11' y='25' width='9' height='8' rx='2' stroke='${accent}' stroke-width='2' fill='none'/><rect x='24' y='25' width='9' height='8' rx='2' stroke='${primary}' stroke-width='2' fill='none'/>`;
      } else if (iconType === 'spark') {
        inner = `<path d='M22,9 L25,18 L34,21 L25,24 L22,33 L19,24 L10,21 L19,18 Z' stroke='${accent}' stroke-width='2.2' fill='${accent}' fill-opacity='0.2'/>`;
      } else if (iconType === 'cycle') {
        inner = `<path d='M13,18 A10,10 0 0,1 30,15 M31,26 A10,10 0 0,1 14,29' stroke='${accent}' stroke-width='2.4' stroke-linecap='round' fill='none'/><polyline points='26,12 31,15 28,20' stroke='${accent}' stroke-width='2.2' fill='none'/>`;
      }
      const svgCode = `<svg viewBox='0 0 44 44' xmlns='http://www.w3.org/2000/svg'><circle cx='22' cy='22' r='20' fill='${surface}' stroke='${border}' stroke-width='1.5'/><circle cx='22' cy='22' r='17' fill='${accent}' opacity='0.1'/>${inner}</svg>`;
      return {
        kind: 'icon_badge',
        svgCode,
        recommendedWidth: 46,
        recommendedHeight: 46,
        recommendedZIndex: 35,
        recommendedOpacity: 1,
        usageTip: '带实心白底的语义图标徽章，可直接骑缝压在卡片顶角或图片右下角',
      };
    }
  }
}

function tokenizeQuery(text: string): string[] {
  const clean = text.toLowerCase().trim();
  const ascii = clean.match(/[a-z0-9.+-]{2,}/g) || [];
  const cjk = clean.replace(/[^\u4e00-\u9fff]/g, '');
  const bigrams: string[] = [];
  for (let i = 0; i < cjk.length - 1; i++) {
    bigrams.push(cjk.slice(i, i + 2));
  }
  return Array.from(new Set([...ascii, ...bigrams]));
}

export function searchMaterialsForAgent(
  materials: MaterialSource[],
  query: string,
  topK = 4
): Array<{
  chunkId: string;
  sourceName: string;
  title: string;
  keyMetrics: string[];
  content: string;
}> {
  const chunks: Array<{ sourceName: string; chunk: MaterialChunk }> = [];
  for (const m of materials) {
    for (const c of m.chunks) {
      if (c.selected) chunks.push({ sourceName: m.name, chunk: c });
    }
  }
  if (chunks.length === 0) return [];

  const tokens = tokenizeQuery(query);
  const scored = chunks
    .map((entry, idx) => {
      const hay = `${entry.sourceName} ${entry.chunk.title || ''} ${entry.chunk.content} ${(entry.chunk.keyMetrics || []).join(' ')}`.toLowerCase();
      let score = 0;
      for (const tk of tokens) {
        if (hay.includes(tk)) score += tk.length >= 3 ? 2 : 1;
      }
      return { ...entry, score, idx };
    })
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx))
    .slice(0, Math.max(1, Math.min(8, topK)));

  return scored.map(({ sourceName, chunk }) => ({
    chunkId: chunk.id,
    sourceName,
    title: chunk.title || chunk.pageOrSection || '资料片段',
    keyMetrics: chunk.keyMetrics || [],
    content: chunk.content,
  }));
}

export interface CompositionCheckInputElement {
  id?: string;
  type: string;
  name?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex?: number;
  opacity?: number;
  text?: string;
  plainTextFallback?: string;
  fontSize?: number;
}

export interface CompositionCheckResult {
  coveragePercent: number;
  elementCount: number;
  imageCount: number;
  svgCount: number;
  layeredOverlapCount: number;
  foregroundTextConflictCount: number;
  outOfBoundsCount: number;
  issues: string[];
  praise: string[];
  passed: boolean;
}

function rectIntersectionArea(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  if (x2 <= x1 || y2 <= y1) return 0;
  return (x2 - x1) * (y2 - y1);
}

/**
 * 画布构图与叠层自检：量化覆盖率与良性设计叠层，仅拦截真正的文字撞车、画布偏空或越界问题
 */
export function inspectSlideComposition(
  elements: CompositionCheckInputElement[]
): CompositionCheckResult {
  const cols = 64;
  const rows = 36;
  const cellW = LOGICAL_WIDTH / cols;
  const cellH = LOGICAL_HEIGHT / rows;
  let coveredCells = 0;

  for (let r = 0; r < rows; r++) {
    const cy = (r + 0.5) * cellH;
    for (let c = 0; c < cols; c++) {
      const cx = (c + 0.5) * cellW;
      const hit = elements.some(
        (el) => cx >= el.x && cx <= el.x + el.width && cy >= el.y && cy <= el.y + el.height
      );
      if (hit) coveredCells += 1;
    }
  }

  const coveragePercent = Math.round((coveredCells / (cols * rows)) * 100);
  const imageCount = elements.filter((e) => e.type === 'image').length;
  const svgCount = elements.filter((e) => e.type === 'svg').length;

  let layeredOverlapCount = 0;
  let foregroundTextConflictCount = 0;
  let outOfBoundsCount = 0;
  const conflictPairs: string[] = [];

  for (const el of elements) {
    if (el.x < -4 || el.y < -4 || el.x + el.width > LOGICAL_WIDTH + 4 || el.y + el.height > LOGICAL_HEIGHT + 4) {
      outOfBoundsCount += 1;
    }
  }

  for (let i = 0; i < elements.length; i++) {
    for (let j = i + 1; j < elements.length; j++) {
      const a = elements[i];
      const b = elements[j];
      const area = rectIntersectionArea(a, b);
      if (area <= 0) continue;

      const minArea = Math.max(1, Math.min(a.width * a.height, b.width * b.height));
      const overlapRatio = area / minArea;

      const aIsFgText = a.type === 'text' && (a.opacity ?? 1) > 0.35;
      const bIsFgText = b.type === 'text' && (b.opacity ?? 1) > 0.35;

      if (aIsFgText && bIsFgText) {
        if (overlapRatio > 0.12) {
          foregroundTextConflictCount += 1;
          conflictPairs.push(`${a.name || a.id || '文本'} 与 ${b.name || b.id || '文本'}`);
        }
      } else if (overlapRatio > 0.05) {
        // 卡片、配图、底层点阵、骑缝 SVG、水印之间的叠压均为良性设计叠层
        layeredOverlapCount += 1;
      }
    }
  }

  const issues: string[] = [];
  const praise: string[] = [];

  if (foregroundTextConflictCount > 0) {
    issues.push(`前景可读文本发生重叠冲突：${conflictPairs.slice(0, 3).join('；')}，请错开文本框坐标。`);
  }
  if (coveragePercent < 58) {
    issues.push(`当前画布视觉覆盖率仅 ${coveragePercent}% 偏空旷，建议用 build_svg_widget 补充底层点阵/同心圆底纹，或增加配图与悬浮卡片叠层。`);
  }
  if (outOfBoundsCount > 0) {
    issues.push(`有 ${outOfBoundsCount} 个元素超出 1280x720 安全边界，请微调坐标。`);
  }
  if (layeredOverlapCount === 0 && elements.length < 8) {
    issues.push('当前版面元素之间零叠层且数量偏少，容易显得平淡单一；可让 SVG 徽章骑缝压在配图边缘、或添加底层几何衬底提升层次感。');
  }

  if (layeredOverlapCount >= 2) {
    praise.push(`包含 ${layeredOverlapCount} 组视觉叠层设计，版面纵深丰富`);
  }
  if (svgCount >= 2) {
    praise.push(`包含 ${svgCount} 组 SVG 矢量图解`);
  }
  if (imageCount >= 2) {
    praise.push(`包含 ${imageCount} 张互补视觉配图`);
  }

  return {
    coveragePercent,
    elementCount: elements.length,
    imageCount,
    svgCount,
    layeredOverlapCount,
    foregroundTextConflictCount,
    outOfBoundsCount,
    issues,
    praise,
    passed: foregroundTextConflictCount === 0 && outOfBoundsCount === 0 && coveragePercent >= 58,
  };
}

export const PPT_LAYOUT_TOOL_DEFINITIONS: AgentToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'search_materials',
      description: '按关键词深度检索用户上传的原始资料片段，获取完整原文、技术名词、数据指标和案例细节。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '检索关键词或问题短语，如「高光谱 QGIS」或「营收 留存率」' },
          topK: { type: 'number', description: '返回最相关片段数，默认 3' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'build_svg_widget',
      description:
        '一键生成与当前主题配色协调的单行规范 SVG 矢量组件（底层点阵/同心圆/斜切色带底纹、弧形上升箭头、流向箭头、VS 徽章、进度环、三层漏斗、时间轴、骑缝图标徽章），推荐直接放入 elements 营造真实 PPT 叠层美学。',
      parameters: {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            enum: [
              'dot_grid_bg',
              'concentric_rings',
              'diagonal_band',
              'flow_arrow',
              'curved_up_arrow',
              'vs_badge',
              'ring_gauge',
              'funnel_3step',
              'timeline_bar',
              'icon_badge',
            ],
            description: '矢量组件类型',
          },
          label: { type: 'string', description: '可选徽章文字，如 VS 或 86%' },
          percent: { type: 'number', description: '当 kind 为 ring_gauge 时传入百分比 0-100' },
          iconType: {
            type: 'string',
            enum: ['trend', 'target', 'shield', 'grid', 'spark', 'cycle'],
            description: '当 kind 为 icon_badge 时选择语义图标样式',
          },
        },
        required: ['kind'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'inspect_slide_composition',
      description:
        '在输出最终 JSON 前先体检你规划的元素列表：检测画布覆盖率（是否太空）、良性叠层数量以及是否存在前景文本互相遮挡。',
      parameters: {
        type: 'object',
        properties: {
          elements: {
            type: 'array',
            description: '当前草拟的 elements 坐标列表',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string' },
                name: { type: 'string' },
                x: { type: 'number' },
                y: { type: 'number' },
                width: { type: 'number' },
                height: { type: 'number' },
                zIndex: { type: 'number' },
                opacity: { type: 'number' },
              },
              required: ['type', 'x', 'y', 'width', 'height'],
            },
          },
        },
        required: ['elements'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'inspect_template_layouts',
      description: '查看当前选中母版主题的设计 Tokens、配色比例以及参考版式构图提示。',
      parameters: {
        type: 'object',
        properties: {
          roleType: { type: 'string', description: '当前页面角色，如 content / data / comparison' },
        },
      },
    },
  },
];

export const PPT_EDITOR_TOOL_DEFINITIONS: AgentToolDefinition[] = [
  ...PPT_LAYOUT_TOOL_DEFINITIONS,
  {
    type: 'function',
    function: {
      name: 'mutate_slide_elements',
      description:
        '直接对当前画布执行增、删、改操作（可新增 SVG 底纹/箭头/徽章、新增配图占位、新增悬浮叠层卡片、调整坐标或修改文案），修改后自动归一化并返回结果。',
      parameters: {
        type: 'object',
        properties: {
          addElements: {
            type: 'array',
            description: '要添加到画布的新元素列表',
            items: { type: 'object' },
          },
          updateElements: {
            type: 'array',
            description: '按 id 修改现有元素坐标、层级、文案、颜色或 svgCode',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                x: { type: 'number' },
                y: { type: 'number' },
                width: { type: 'number' },
                height: { type: 'number' },
                zIndex: { type: 'number' },
                opacity: { type: 'number' },
                text: { type: 'string' },
                fontSize: { type: 'number' },
                color: { type: 'string' },
                fillColor: { type: 'string' },
                prompt: { type: 'string' },
                svgCode: { type: 'string' },
              },
              required: ['id'],
            },
          },
          deleteElementIds: {
            type: 'array',
            items: { type: 'string' },
            description: '需要删除的元素 ID 列表',
          },
        },
      },
    },
  },
];

function hydrateAddedElement(raw: Record<string, unknown>, idx: number, theme: ThemeConfig): SlideElement | null {
  const type = String(raw.type || '');
  const id = String(raw.id || `tool_el_${Date.now()}_${idx}`);
  const base = {
    id,
    name: String(raw.name || `新增元素 ${idx + 1}`),
    x: Number(raw.x ?? 80),
    y: Number(raw.y ?? 160),
    width: Number(raw.width ?? 240),
    height: Number(raw.height ?? 140),
    rotation: 0,
    zIndex: Number.isFinite(Number(raw.zIndex)) ? Number(raw.zIndex) : 28,
    opacity: typeof raw.opacity === 'number' ? Math.max(0.05, Math.min(1, raw.opacity)) : 1,
    locked: false,
    hidden: false,
  };

  if (type === 'svg') {
    const cleaned = sanitizeSvgCode(String(raw.svgCode || raw.svg || ''));
    if (!cleaned) return null;
    const svgEl: SvgElement = {
      ...base,
      type: 'svg',
      svgCode: cleaned,
      caption: typeof raw.caption === 'string' ? raw.caption : undefined,
    };
    return svgEl;
  }

  if (type === 'shape') {
    const shapeEl: ShapeElement = {
      ...base,
      type: 'shape',
      shapeKind: (raw.shapeKind as ShapeElement['shapeKind']) || 'rounded_rect',
      fillColor: String(raw.fillColor || theme.colors.surface),
      strokeColor: String(raw.strokeColor || theme.colors.border),
      strokeWidth: Number(raw.strokeWidth ?? 1),
      cornerRadius: Number(raw.cornerRadius ?? theme.visualStyle.defaultCornerRadius),
      shadow: (raw.shadow as 'none' | 'sm' | 'md') || 'sm',
    };
    return shapeEl;
  }

  if (type === 'image') {
    const role = (raw.placeholderRole as PlaceholderRole) || 'illustration';
    const imgEl: ImageElement = {
      ...base,
      type: 'image',
      sourceMode: 'placeholder',
      placeholderMeta: {
        role,
        prompt: String(raw.prompt || '高清质感商业概念视觉插画，风格与页面主题和谐统一'),
        styleHint: theme.visualStyle.stylePromptSuffix,
        boundDataContext: Array.isArray(raw.boundDataContext) ? raw.boundDataContext.map(String) : [],
        boundChunkIds: [],
        aspectRatioLabel: computeAspectRatioLabel(base.width, base.height),
      },
      generationStatus: 'idle',
      candidates: [],
      crop: { objectFit: role === 'diagram' || role === 'data_visual' ? 'contain' : 'cover', focalPointX: 0.5, focalPointY: 0.5, scale: 1 },
      cornerRadius: theme.visualStyle.defaultCornerRadius,
      overlay: { enabled: false, color: '#09090b', opacity: 0.35 },
    };
    return imgEl;
  }

  if (type === 'text') {
    const text = String(raw.text || '补充内容');
    return {
      ...base,
      type: 'text',
      content: plainTextToTipTapDoc(text),
      plainTextFallback: text,
      textStyle: {
        fontFamily: theme.typography.bodyFont,
        fontSize: Number(raw.fontSize ?? 16),
        fontWeight: (raw.fontWeight as 'normal' | 'medium' | 'semibold' | 'bold') || 'normal',
        color: String(raw.color || theme.colors.textPrimary),
        lineHeight: Number(raw.lineHeight ?? 1.45),
        textAlign: (raw.textAlign as 'left' | 'center' | 'right') || 'left',
        verticalAlign: (raw.verticalAlign as 'top' | 'middle' | 'bottom') || 'top',
        padding: { top: 8, right: 12, bottom: 8, left: 12 },
        autoFit: 'shrink_text',
      },
      fillColor: typeof raw.fillColor === 'string' ? raw.fillColor : undefined,
      borderColor: typeof raw.borderColor === 'string' ? raw.borderColor : undefined,
      borderWidth: typeof raw.borderWidth === 'number' ? raw.borderWidth : undefined,
      cornerRadius: typeof raw.cornerRadius === 'number' ? raw.cornerRadius : undefined,
    };
  }

  return null;
}

export function getToolDisplayLabel(toolName: string): string {
  switch (toolName) {
    case 'search_materials':
      return '检索原始资料';
    case 'build_svg_widget':
      return '生成 SVG 矢量组件';
    case 'inspect_slide_composition':
      return '画布叠层与饱满度体检';
    case 'inspect_template_layouts':
      return '查询母版视觉规范';
    case 'mutate_slide_elements':
      return '操控画布叠层元素';
    default:
      return toolName;
  }
}

export function executeAgentTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  ctx: AgentToolExecutionContext
): { output: unknown; summary: string } {
  if (toolName === 'search_materials') {
    const query = String(rawArgs.query || '');
    const topK = typeof rawArgs.topK === 'number' ? rawArgs.topK : 3;
    const hits = searchMaterialsForAgent(ctx.materials, query, topK);
    return {
      output: { hits, totalMatched: hits.length },
      summary: hits.length > 0 ? `命中 ${hits.length} 条原文片段（${hits[0].title}）` : '暂无匹配资料片段',
    };
  }

  if (toolName === 'build_svg_widget') {
    const widget = buildSvgWidget(
      {
        kind: (rawArgs.kind as SvgWidgetKind) || 'icon_badge',
        primaryColor: typeof rawArgs.primaryColor === 'string' ? rawArgs.primaryColor : undefined,
        accentColor: typeof rawArgs.accentColor === 'string' ? rawArgs.accentColor : undefined,
        label: typeof rawArgs.label === 'string' ? rawArgs.label : undefined,
        percent: typeof rawArgs.percent === 'number' ? rawArgs.percent : undefined,
        iconType: (rawArgs.iconType as SvgWidgetIconType) || undefined,
      },
      ctx.theme
    );
    return {
      output: widget,
      summary: `已构建 ${widget.kind}（${widget.recommendedWidth}×${widget.recommendedHeight}, z=${widget.recommendedZIndex}）`,
    };
  }

  if (toolName === 'inspect_slide_composition') {
    const elements = Array.isArray(rawArgs.elements)
      ? (rawArgs.elements as CompositionCheckInputElement[])
      : [];
    const report = inspectSlideComposition(elements);
    return {
      output: report,
      summary: `覆盖率 ${report.coveragePercent}% · ${report.layeredOverlapCount} 处叠层 · ${
        report.issues.length === 0 ? '通过' : `${report.issues.length} 项建议`
      }`,
    };
  }

  if (toolName === 'inspect_template_layouts') {
    const roleType = typeof rawArgs.roleType === 'string' ? rawArgs.roleType : 'content';
    const matchingBlueprints = ctx.theme.skillReference
      ? pickReferenceLayoutsForRole(ctx.theme.skillReference, roleType, 4).map((bp) => ({
          slideNumber: bp.slideNumber,
          role: bp.role,
          useFor: bp.useFor,
          layout: bp.layout,
        }))
      : [];
    return {
      output: {
        themeName: ctx.theme.name,
        colors: ctx.theme.colors,
        typography: ctx.theme.typography,
        visualStyle: ctx.theme.visualStyle,
        styleProfile: ctx.theme.styleProfile ?? null,
        hasReferenceImages: Boolean(ctx.theme.referenceImages?.length),
        visualElements: ctx.theme.skillReference?.visualElements,
        designPhilosophy: ctx.theme.skillReference?.designPhilosophy,
        masterChrome: ctx.theme.skillReference?.masterChrome,
        blueprints: matchingBlueprints,
      },
      summary: `读取主题「${ctx.theme.name}」规范（${
        ctx.theme.styleProfile?.aestheticName
          ? `${ctx.theme.styleProfile.aestheticName} · `
          : ''
      }主色 ${ctx.theme.colors.primary} / 强调色 ${ctx.theme.colors.accent}）`,
    };
  }

  if (toolName === 'mutate_slide_elements' && ctx.currentSlide) {
    const deleteSet = new Set(
      Array.isArray(rawArgs.deleteElementIds) ? rawArgs.deleteElementIds.map(String) : []
    );
    const updateList = Array.isArray(rawArgs.updateElements)
      ? (rawArgs.updateElements as Array<Record<string, unknown>>)
      : [];
    const updateMap = new Map(updateList.map((u) => [String(u.id), u]));

    let nextElements: SlideElement[] = ctx.currentSlide.elements
      .filter((el) => !deleteSet.has(el.id))
      .map((el) => {
        const u = updateMap.get(el.id);
        if (!u) return el;
        const patched: SlideElement = {
          ...el,
          x: typeof u.x === 'number' ? u.x : el.x,
          y: typeof u.y === 'number' ? u.y : el.y,
          width: typeof u.width === 'number' ? u.width : el.width,
          height: typeof u.height === 'number' ? u.height : el.height,
          zIndex: typeof u.zIndex === 'number' ? u.zIndex : el.zIndex,
          opacity: typeof u.opacity === 'number' ? u.opacity : el.opacity,
        };
        if (patched.type === 'text') {
          return {
            ...patched,
            plainTextFallback: typeof u.text === 'string' ? u.text : patched.plainTextFallback,
            content: typeof u.text === 'string' ? plainTextToTipTapDoc(u.text) : patched.content,
            textStyle: {
              ...patched.textStyle,
              ...(typeof u.fontSize === 'number' ? { fontSize: u.fontSize } : {}),
              ...(typeof u.color === 'string' ? { color: u.color } : {}),
            },
            ...(typeof u.fillColor === 'string' ? { fillColor: u.fillColor } : {}),
          };
        }
        if (patched.type === 'shape' && typeof u.fillColor === 'string') {
          return { ...patched, fillColor: u.fillColor };
        }
        if (patched.type === 'image' && typeof u.prompt === 'string') {
          return {
            ...patched,
            placeholderMeta: { ...patched.placeholderMeta, prompt: u.prompt },
          };
        }
        if (patched.type === 'svg' && typeof u.svgCode === 'string') {
          return { ...patched, svgCode: sanitizeSvgCode(u.svgCode) || patched.svgCode };
        }
        return patched;
      });

    const addRaw = Array.isArray(rawArgs.addElements)
      ? (rawArgs.addElements as Array<Record<string, unknown>>)
      : [];
    let addedCount = 0;
    addRaw.forEach((rawEl, idx) => {
      const hydrated = hydrateAddedElement(rawEl, idx, ctx.theme);
      if (hydrated) {
        nextElements = [...nextElements, hydrated];
        addedCount += 1;
      }
    });

    const normalized = normalizeSlideFromLLM({
      ...ctx.currentSlide,
      elements: nextElements,
      layoutDirtyForImageGen: true,
    });
    ctx.onSlideMutated?.(normalized);

    const report = inspectSlideComposition(normalized.elements);
    return {
      output: {
        updatedElementCount: normalized.elements.length,
        addedCount,
        deletedCount: deleteSet.size,
        composition: report,
      },
      summary: `已更新画布（+${addedCount} / -${deleteSet.size}，覆盖率 ${report.coveragePercent}%）`,
    };
  }

  return {
    output: { error: `未知工具或当前上下文不可用: ${toolName}` },
    summary: `工具 ${toolName} 未执行`,
  };
}
