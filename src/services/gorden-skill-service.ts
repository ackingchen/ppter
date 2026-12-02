import { useSettingsStore } from '@/stores/settings.store';
import type {
  GordenSkillLayoutBlueprint,
  GordenSkillStyleRef,
  LearnedStyleProfile,
  MasterChromeDNA,
  SlideWireframeBlueprint,
  ThemeConfig,
} from '@/types/deck';
import type { DeckOutline, SlideOutlineItem, SlideRoleType } from '@/types/outline';
import type { GenerationPreferences, MaterialSource } from '@/types/project';
import {
  callChatCompletion,
  extractJsonFromLLMText,
  hasValidLlmConfig,
} from './real-agent-engine';

export interface GordenSkillStatus {
  available: boolean;
  skillInstalled: boolean;
  pythonPath: string | null;
  pythonVersion: string | null;
  hasPythonPptx: boolean;
  templateCount: number;
  version: string;
  error?: string;
}

export interface GordenTemplateSummary {
  slug: string;
  name: string;
  slideCount: number;
  aspect: string;
  style: string;
  themeColors: string[];
  fonts: { cn?: string; en?: string };
  summary: string;
  previewUrl: string;
  pageRoles: Record<string, number[]>;
  hasDataCharts: boolean;
}

export interface GordenSlotAddress {
  shape_id: number;
  paragraph: number;
  run?: number;
}

export interface GordenTextSlot {
  slot_id: string;
  role?: string;
  position?: string;
  address: GordenSlotAddress;
  current_text: string;
  max_chars?: number;
  chars_per_line?: number;
  max_lines?: number;
  font_size_pt?: number;
  level?: number;
  language?: string;
  editable?: boolean;
  guidance?: string;
}

export interface GordenPageDetail {
  slide_number: number;
  role: string;
  layout?: string;
  use_for?: string;
  cautions?: string[];
  text_slots: GordenTextSlot[];
}

export interface GordenTemplateDetail {
  $schema?: string;
  slug: string;
  name: string;
  slide_count: number;
  aspect: string;
  style?: string;
  theme_colors?: string[];
  fonts?: { cn?: string; en?: string };
  type_scale?: Array<{ level: number; size_pt: number; count?: number }>;
  editing_rules?: string[];
  skip_pages?: number[];
  shape_caution_pages?: number[];
  page_roles?: Record<string, number[]>;
  recommended_pages_for_short_deck?: number[];
  pages: GordenPageDetail[];
}

export interface GordenEditItem {
  slide: number;
  slot_id?: string;
  address?: GordenSlotAddress;
  expected_text?: string;
  new_text: string;
}

export interface GordenBuildResult {
  ok: boolean;
  filename: string;
  pptxBase64: string;
  slideCount: number;
  editCount: number;
  warnings: string[];
  logs: string;
}

export interface GordenTemplateRecommendation {
  slug: string;
  reason: string;
}

export interface GordenGenerationPlanItem {
  slide: number;
  topic: string;
}

// ============================================================================
// Pure capacity & schema helpers (ported from GordenPPTSkill compute_capacity.py)
// ============================================================================

export function estimateVisualWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      w += 1.0;
    } else if (ch === ' ') {
      w += 0.35;
    } else if (code <= 0x7f) {
      w += 0.5;
    } else {
      w += 0.8;
    }
  }
  return Number(w.toFixed(2));
}

export function compactPagesForSelection(detail: GordenTemplateDetail) {
  const skipSet = new Set(detail.skip_pages ?? []);
  return detail.pages
    .filter((p) => !skipSet.has(p.slide_number) && p.role !== 'template_promo')
    .map((p) => ({
      slide_number: p.slide_number,
      role: p.role,
      layout: p.layout || '',
      use_for: p.use_for || '',
      editable_slots_count: p.text_slots.filter((s) => s.editable !== false).length,
      sample_texts: p.text_slots
        .filter((s) => s.editable !== false && s.current_text.trim())
        .slice(0, 4)
        .map((s) => s.current_text.trim().slice(0, 28)),
    }));
}

export interface PageSlotsGroup {
  slide: number;
  role: string;
  use_for: string;
  slots: Array<{
    slot_id: string;
    role?: string;
    position?: string;
    current_text: string;
    max_chars?: number;
    level?: number;
    language?: string;
    guidance?: string;
    address?: GordenSlotAddress;
  }>;
}

export function extractEditableSlotsForSlides(
  detail: GordenTemplateDetail,
  selectedSlides: number[]
): PageSlotsGroup[] {
  const selectedSet = new Set(selectedSlides);
  const pageMap = new Map(detail.pages.map((p) => [p.slide_number, p]));
  const result: PageSlotsGroup[] = [];

  for (const slideNum of selectedSlides) {
    if (!selectedSet.has(slideNum)) continue;
    const page = pageMap.get(slideNum);
    if (!page) continue;
    const editableSlots = page.text_slots
      .filter((s) => s.editable !== false)
      .map((s) => ({
        slot_id: s.slot_id,
        role: s.role,
        position: s.position,
        current_text: s.current_text,
        max_chars: s.max_chars,
        level: s.level,
        language: s.language,
        guidance: s.guidance,
        address: s.address,
      }));
    result.push({
      slide: slideNum,
      role: page.role,
      use_for: page.use_for || '',
      slots: editableSlots,
    });
  }
  return result;
}

export function chunkSlotsIntoBatches(
  pagesWithSlots: PageSlotsGroup[],
  maxSlotsPerBatch = 28,
  maxPagesPerBatch = 2
): PageSlotsGroup[][] {
  const batches: PageSlotsGroup[][] = [];
  let currentBatch: PageSlotsGroup[] = [];
  let currentSlotCount = 0;

  for (const page of pagesWithSlots) {
    if (page.slots.length === 0) continue;

    if (page.slots.length > maxSlotsPerBatch) {
      if (currentBatch.length > 0) {
        batches.push(currentBatch);
        currentBatch = [];
        currentSlotCount = 0;
      }
      for (let i = 0; i < page.slots.length; i += maxSlotsPerBatch) {
        batches.push([
          {
            ...page,
            slots: page.slots.slice(i, i + maxSlotsPerBatch),
          },
        ]);
      }
      continue;
    }

    const wouldExceedSlots = currentSlotCount + page.slots.length > maxSlotsPerBatch;
    const wouldExceedPages = currentBatch.length >= maxPagesPerBatch;
    if (currentBatch.length > 0 && (wouldExceedSlots || wouldExceedPages)) {
      batches.push(currentBatch);
      currentBatch = [];
      currentSlotCount = 0;
    }

    currentBatch.push(page);
    currentSlotCount += page.slots.length;
  }

  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }

  return batches;
}

function compactSlotsForPrompt(batch: PageSlotsGroup[]) {
  return batch.map((p) => ({
    slide: p.slide,
    role: p.role,
    ...(p.use_for ? { use_for: p.use_for } : {}),
    slots: p.slots.map((s) => ({
      slot_id: s.slot_id,
      ...(s.role ? { role: s.role } : {}),
      current_text: s.current_text,
      ...(typeof s.max_chars === 'number' ? { max_chars: s.max_chars } : {}),
      ...(typeof s.level === 'number' ? { level: s.level } : {}),
      ...(s.language ? { language: s.language } : {}),
      ...(s.guidance ? { guidance: s.guidance } : {}),
    })),
  }));
}

function stripAccidentalEllipsis(text: string): string {
  const trimmed = text.trim();
  // GordenPPTSkill 铁律：严禁以省略号结尾截断半句话
  return trimmed.replace(/(\.{3}|…{1,2})\s*$/, '').trim() || trimmed;
}

function addressKey(addr: GordenSlotAddress): string {
  return `${addr.shape_id}:${addr.paragraph}:${addr.run ?? 'all'}`;
}

export function normalizeGordenEdits(
  raw: unknown,
  detail: GordenTemplateDetail,
  selectedSlides: number[],
  isCustomMode: boolean
): GordenEditItem[] {
  const selectedSet = new Set(selectedSlides);
  const slotByKey = new Map<string, GordenTextSlot>();
  const slotByAddr = new Map<string, GordenTextSlot>();

  for (const page of detail.pages) {
    if (!selectedSet.has(page.slide_number)) continue;
    for (const slot of page.text_slots) {
      slotByKey.set(`${page.slide_number}::${slot.slot_id}`, slot);
      if (slot.address) {
        slotByAddr.set(`${page.slide_number}::${addressKey(slot.address)}`, slot);
      }
    }
  }

  const rawList: Array<Record<string, unknown>> = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { edits?: unknown }).edits)
      ? ((raw as { edits: Array<Record<string, unknown>> }).edits)
      : [];

  const deduped = new Map<string, GordenEditItem>();

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const slide = Number(item.slide);
    if (!Number.isInteger(slide) || !selectedSet.has(slide)) continue;

    const rawText = typeof item.new_text === 'string' ? item.new_text : '';
    if (!rawText.trim()) continue;
    const cleanText = stripAccidentalEllipsis(rawText);

    const slotId = typeof item.slot_id === 'string' ? item.slot_id.trim() : undefined;
    const rawAddr =
      item.address && typeof item.address === 'object'
        ? (item.address as GordenSlotAddress)
        : undefined;

    const matchedSlot =
      (slotId ? slotByKey.get(`${slide}::${slotId}`) : undefined) ||
      (rawAddr ? slotByAddr.get(`${slide}::${addressKey(rawAddr)}`) : undefined);

    if (isCustomMode) {
      const addr = matchedSlot?.address ?? rawAddr;
      if (!addr || typeof addr.shape_id !== 'number') continue;
      const dedupeKey = `${slide}::${addressKey(addr)}`;
      deduped.set(dedupeKey, {
        slide,
        address: addr,
        expected_text: matchedSlot?.current_text,
        new_text: cleanText,
      });
    } else {
      const resolvedSlotId = matchedSlot?.slot_id ?? slotId;
      if (!resolvedSlotId && !rawAddr) continue;
      const dedupeKey = resolvedSlotId
        ? `${slide}::${resolvedSlotId}`
        : `${slide}::${addressKey(rawAddr!)}`;
      deduped.set(dedupeKey, {
        slide,
        ...(resolvedSlotId ? { slot_id: resolvedSlotId } : {}),
        ...(!resolvedSlotId && rawAddr ? { address: rawAddr } : {}),
        new_text: cleanText,
      });
    }
  }

  return Array.from(deduped.values());
}

// ============================================================================
// Style & Layout Blueprint Extractor (AI learns style/layout without copying)
// ============================================================================

function normalizeHexColor(raw: string): string | null {
  const m = raw.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let hex = m[1];
  if (hex.length === 3) {
    hex = hex
      .split('')
      .map((c) => c + c)
      .join('');
  }
  return `#${hex.toLowerCase()}`;
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function hexSaturation(hex: string): number {
  const clean = hex.replace('#', '');
  const r = (parseInt(clean.slice(0, 2), 16) || 0) / 255;
  const g = (parseInt(clean.slice(2, 4), 16) || 0) / 255;
  const b = (parseInt(clean.slice(4, 6), 16) || 0) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

function mixHexWithWhite(hex: string, whiteRatio = 0.92): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 24;
  const g = parseInt(clean.slice(2, 4), 16) || 24;
  const b = parseInt(clean.slice(4, 6), 16) || 27;
  const mix = (c: number) =>
    Math.round(c * (1 - whiteRatio) + 255 * whiteRatio)
      .toString(16)
      .padStart(2, '0');
  return `#${mix(r)}${mix(g)}${mix(b)}`;
}

function buildAccessiblePalette(
  rawColors: string[] | undefined,
  styleHint: string
): ThemeConfig['colors'] {
  const normalized = Array.from(
    new Set((rawColors ?? []).map(normalizeHexColor).filter((c): c is string => Boolean(c)))
  );

  const explicitDarkHint =
    /dark|obsidian|night|midnight|暗黑|暗夜|深黑|深色|黑金/i.test(styleHint);
  const noLightBackdrop =
    normalized.length > 0 &&
    !normalized.some((c) => hexLuminance(c) >= 0.9) &&
    normalized.some((c) => hexLuminance(c) < 0.25);
  const isDarkTheme = explicitDarkHint || noLightBackdrop;

  const nonWhite = normalized.filter((c) => hexLuminance(c) < 0.86);
  const lightTones = normalized.filter((c) => hexLuminance(c) >= 0.86);
  const softTints = normalized.filter((c) => {
    const l = hexLuminance(c);
    return l >= 0.78 && l < 0.97;
  });

  const background = isDarkTheme
    ? normalized.find((c) => hexLuminance(c) < 0.18) || '#09090b'
    : lightTones.find((c) => c === '#ffffff') || lightTones[0] || '#ffffff';

  const primary = isDarkTheme
    ? normalized.find((c) => c !== background && hexLuminance(c) > 0.25) || '#f4f4f5'
    : nonWhite[0] || '#1f3a68';
  const chromatic = [...nonWhite].sort((a, b) => hexSaturation(b) - hexSaturation(a));
  const accent =
    chromatic.find((c) => c !== primary && c !== background && hexLuminance(c) > 0.15) ||
    nonWhite.find((c) => c !== background) ||
    (isDarkTheme ? '#38bdf8' : '#2563eb');
  const secondary =
    nonWhite.find((c) => c !== primary && c !== accent && c !== background) ||
    (isDarkTheme ? '#a1a1aa' : '#334155');

  const surface = isDarkTheme
    ? '#18181b'
    : softTints.find((c) => c !== background) || mixHexWithWhite(primary, 0.93);

  return {
    primary,
    secondary,
    accent,
    background,
    surface,
    textPrimary: isDarkTheme ? '#fafafa' : '#0f172a',
    textSecondary: isDarkTheme ? '#a1a1aa' : '#475569',
    border: isDarkTheme ? '#27272a' : '#e2e8f0',
  };
}

function parseIntroSections(introMd: string): {
  introSummary: string;
  visualElements: string;
  designPhilosophy: string;
} {
  if (!introMd.trim()) {
    return { introSummary: '', visualElements: '', designPhilosophy: '' };
  }
  const lines = introMd.split(/\r?\n/);
  const getSectionLines = (headingPattern: RegExp) => {
    const startIdx = lines.findIndex((l) => headingPattern.test(l.trim()));
    if (startIdx < 0) return [];
    const collected: string[] = [];
    for (let i = startIdx + 1; i < lines.length; i++) {
      const t = lines[i].trim();
      if (/^##\s+/.test(t)) break;
      if (t) collected.push(t.replace(/\*\*/g, '').replace(/^[-*]\s*/, ''));
    }
    return collected;
  };

  const oneLiner = getSectionLines(/^##\s*一句话/);
  const styleLines = getSectionLines(/^##\s*风格标签/);
  const cautionLines = getSectionLines(/^##\s*注意事项/);

  return {
    introSummary: oneLiner[0] || '',
    visualElements: styleLines.slice(0, 4).join('；'),
    designPhilosophy: cautionLines.slice(0, 3).join('；'),
  };
}

function buildStructureHint(page: GordenPageDetail): string {
  const editable = page.text_slots.filter((s) => s.editable !== false);
  if (editable.length === 0) return '视觉图形或纯版式构图';
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const s of editable) {
    const pos = s.position || '';
    const role = s.role || '内容块';
    const label = pos ? `${pos}${role}` : role;
    if (!seen.has(label)) {
      seen.add(label);
      parts.push(label);
    }
    if (parts.length >= 6) break;
  }
  return `包含 ${editable.length} 个文本区（${parts.join('、')}）`;
}

export function synthesizeStyleProfile(input: {
  name: string;
  style?: string;
  introSummary?: string;
  visualElements?: string;
  designPhilosophy?: string;
  colors: ThemeConfig['colors'];
  masterChrome?: MasterChromeDNA;
  cnFont?: string;
  enFont?: string;
}): LearnedStyleProfile {
  const combined = `${input.style || ''} ${input.name} ${input.introSummary || ''} ${input.visualElements || ''} ${input.designPhilosophy || ''}`.toLowerCase();
  const bgLum = hexLuminance(input.colors.background);
  const isDark = bgLum < 0.35;
  const isWarmBg =
    !isDark &&
    (/^#(f[5-9a-f]|e[89a-f])[d-f][0-9a-f][b-d][0-9a-f]$/i.test(input.colors.background) ||
      /暖|米|纸|复古|editorial|warm|cream|beige|magazine|人文|文艺/i.test(combined));
  const isRedAcademic =
    /红|学术|教学|图解|党|crimson|red|academic|teaching/i.test(combined) ||
    /^#(a|b|c|d)[0-4][0-9a-f]{4}$/i.test(input.colors.accent);
  const isTechBlueprint =
    /科技|蓝图|智能|数据|cyber|tech|blueprint|ai|saas|future|数字/i.test(combined);
  const isWatercolor =
    /水彩|国风|手绘|水墨|watercolor|ink|brush|organic/i.test(combined);
  const is3D = /3d|立体|玻璃|glass|isometric|渲染/i.test(combined);
  const isMinimalConsult =
    /麦肯锡|咨询|极简|几何|mckinsey|consulting|swiss|minimal|geometric|商务/i.test(combined);

  let aestheticName = '现代精致编辑视觉风';
  let moodKeywords: string[] = ['editorial', 'clean Swiss grid', 'refined visual hierarchy', 'crisp contrast'];
  let cardChromeStyle = `通透白底或极浅表面卡（fillColor: "#ffffff"，borderColor: "${input.colors.border}"，1px 细边框，圆角 ${isMinimalConsult ? 6 : 10}px，顶部或左侧 3px "${input.colors.accent}" 细强调线），严禁大面积纯色填满块`;
  let svgMotifStyle = `1.5px~2.5px 精准矢量细线图标、流向虚实箭头与轻量级圆环徽章，配色严格取自 ${input.colors.primary} 与 ${input.colors.accent}`;
  let imageArtDirection = `modern editorial presentation photography and crisp minimal vector illustration, refined studio lighting, harmonious palette with ${input.colors.primary} and ${input.colors.accent} on clean ${input.colors.background} tone`;

  if (isDark) {
    aestheticName = isTechBlueprint ? '深邃科技玻璃暗黑风' : '沉稳暗夜高级质感风';
    moodKeywords = ['obsidian dark mode', 'subtle luminous rim light', 'sleek frosted glass', 'high-contrast cyan-blue glow'];
    cardChromeStyle = `深邃暗调半透卡面（fillColor: "${input.colors.surface}"，borderColor: "${input.colors.border}"，1px 细高光描边，配合 3px "${input.colors.accent}" 霓虹/亮色细强调线，保持暗黑通透感，严禁亮白刺眼或大块死黑硬块）`;
    svgMotifStyle = `精密发光细线（1.5px~2px ${input.colors.accent}）、稀疏暗调星点网格、科技环形雷达与细虚线拓扑连接`;
    imageArtDirection = `sleek obsidian dark futuristic editorial visual, subtle frosted glass reflection, dramatic rim lighting in ${input.colors.accent}, deep charcoal ambient background (${input.colors.background}), cinematic high contrast`;
  } else if (isWatercolor) {
    aestheticName = '人文艺术水彩纸韵风';
    moodKeywords = ['modern watercolor texture', 'warm rice-paper grain', 'organic botanical brushwork', 'poetic editorial calm'];
    cardChromeStyle = `温润纸感浅卡（fillColor: "#ffffff" 或极轻柔 "${input.colors.surface}"，细柔描边 "${input.colors.border}"，柔和圆角 12px~14px，配合手工感渐变细线装饰）`;
    svgMotifStyle = `有机流动曲线、轻盈水滴/叶片/圆弧线条与柔和双色细描边徽章`;
    imageArtDirection = `refined modern watercolor and gouache editorial illustration on textured warm paper grain, delicate brushwork, organic composition in ${input.colors.primary} and ${input.colors.accent}, soft diffused daylight`;
  } else if (isRedAcademic) {
    aestheticName = '精致红调学术与教学图解风';
    moodKeywords = ['crisp editorial infographic', 'authoritative crimson accent', 'clean ivory-white canvas', 'precision vector diagram'];
    cardChromeStyle = `高亮通透纯白信息卡（fillColor: "#ffffff"，1px 极细浅灰边框 "${input.colors.border}"，顶部或左侧 3px "${input.colors.accent}" 朱红细线勾勒，绝不用大块刺眼红/粉实心块糊卡片）`;
    svgMotifStyle = `高频精细线框图解、步骤序号圆形徽章、虚实引导箭头、同心圆环与严谨结构连线（主用 "${input.colors.accent}" 点缀 "${input.colors.primary}"）`;
    imageArtDirection = `clean authoritative editorial photography and crisp Swiss diagram aesthetic, bright natural studio light, clean white/ivory negative space accented by refined crimson (${input.colors.accent}) and charcoal (${input.colors.primary}), sharp detail`;
  } else if (isWarmBg) {
    aestheticName = '暖调人文杂志编辑风';
    moodKeywords = ['warm archival editorial', 'soft linen paper backdrop', 'typographic magazine contrast', 'natural daylight'];
    cardChromeStyle = `杂志画报式洁净白卡或无边框通透排版（fillColor: "#ffffff"，细线 "${input.colors.border}" 分割，善用大留白与 2px "${input.colors.accent}" 精致短分隔线）`;
    svgMotifStyle = `纤细优雅的衬线装饰角标、纤细流向曲线与低饱和度几何点阵`;
    imageArtDirection = `Kinfolk-inspired warm editorial lifestyle photography & minimalist ink-wash botanical illustration, natural window light, warm cream tones (${input.colors.background}) with ${input.colors.accent} accents`;
  } else if (is3D) {
    aestheticName = '轻盈商业 3D 磨砂材质风';
    moodKeywords = ['minimalist 3D isometric glass', 'soft matte clay & acrylic', 'clean studio softbox', 'subtle depth layering'];
    cardChromeStyle = `极简纯净白底立体卡片（fillColor: "#ffffff"，1px "${input.colors.border}" 细边 + shadow "sm"，搭配精致 3px "${input.colors.accent}" 顶线与悬浮小角标）`;
    svgMotifStyle = `透视感几何线框、圆角进度环、细虚线流动路径与轻透点阵衬底`;
    imageArtDirection = `minimalist 3D isometric matte clay and translucent frosted glass objects on clean ${input.colors.background} backdrop, soft studio softbox lighting, accents in ${input.colors.primary} and ${input.colors.accent}`;
  } else if (isTechBlueprint) {
    aestheticName = '精密蓝图数据与架构风';
    moodKeywords = ['precision Swiss tech grid', 'clean architectural blueprint', 'sharp isometric schematic', 'data-first clarity'];
    cardChromeStyle = `冷峻精密白底/极浅灰蓝边框卡片（fillColor: "#ffffff"，1px "${input.colors.border}"，小圆角 6px~8px，配 "${input.colors.accent}" 精密数据标尺细线）`;
    svgMotifStyle = `微距工程点阵（dot_grid_bg）、90° 折线拓扑连接、精密刻度进度环与清晰箭头流向`;
    imageArtDirection = `clean futuristic tech blueprint and architectural visualization, razor-sharp crisp lines, bright clinical studio light, palette anchored by ${input.colors.primary} and electric ${input.colors.accent}`;
  } else if (isMinimalConsult) {
    aestheticName = '高端咨询极简结构主义风';
    moodKeywords = ['McKinsey consulting clarity', 'disciplined Swiss typography', 'high-contrast rule lines', 'clean executive restraint'];
    cardChromeStyle = `克制规整的窄圆角白底模块（fillColor: "#ffffff"，1px 细灰框，小圆角 6px，顶部 3px "${input.colors.primary}" 严谨横线，重排版秩序轻重装饰）`;
    svgMotifStyle = `严谨比例尺线条、结构化递进箭头、极简徽章与紧凑圆环仪表`;
    imageArtDirection = `executive editorial documentary photography & clean architectural minimalism, crisp natural contrast, restrained palette of ${input.colors.primary} and ${input.colors.accent}, zero clutter`;
  }

  const paletteRule = `画布基准底色 ${input.colors.background}（占比 60%+ 保持呼吸感），卡片容器层 ${isDark ? input.colors.surface : '#ffffff'}（占比 25%~30%），主文字 ${input.colors.textPrimary} / 辅文字 ${input.colors.textSecondary}，主色 ${input.colors.primary} 与强调色 ${input.colors.accent} 严格克制在 10%~15% 重点数据、细线与 SVG 视觉锚点上。`;
  const typographyStyle = `中文优先 ${input.cnFont || 'Microsoft YaHei'} / 西文 ${input.enFont || 'Inter'}；页面大标题强粗对比（30~34px Bold），模块短标题与核心指标大数字清晰分级，正文宽松行距（1.45~1.6）。`;
  const layoutRhythm = [
    input.introSummary,
    input.visualElements ? `核心视觉元素：${input.visualElements}` : '',
    input.masterChrome?.accentSummary ? `版面骨架：${input.masterChrome.accentSummary}` : '',
  ]
    .filter(Boolean)
    .join('；') || '错落有致的多图+多SVG分层构图，相邻页切换 Bento/横向卡片/对照/环形图谱节奏';

  return {
    aestheticName,
    moodKeywords,
    paletteRule,
    cardChromeStyle,
    svgMotifStyle,
    imageArtDirection,
    typographyStyle,
    layoutRhythm,
    extractedByVision: false,
  };
}

export function buildThemeFromGordenSkill(
  detail: GordenTemplateDetail,
  introMd = '',
  previewUrl?: string,
  extras?: {
    masterChrome?: MasterChromeDNA;
    wireframes?: Record<string, SlideWireframeBlueprint>;
    referenceImages?: string[];
  }
): ThemeConfig {
  const { introSummary, visualElements, designPhilosophy } = parseIntroSections(introMd);
  const colors = buildAccessiblePalette(
    detail.theme_colors,
    `${detail.style || ''} ${detail.name}`
  );

  const skipSet = new Set(detail.skip_pages ?? []);
  const validPages = detail.pages.filter(
    (p) => !skipSet.has(p.slide_number) && p.role !== 'template_promo'
  );

  const getWireframe = (slideNum: number): SlideWireframeBlueprint | undefined => {
    const wf = extras?.wireframes?.[String(slideNum)];
    return wf && Array.isArray(wf.blocks) && wf.blocks.length > 0 ? wf : undefined;
  };

  const layoutCatalog: GordenSkillLayoutBlueprint[] = [];
  const seenSignatures = new Set<string>();
  const structuralRoles = ['cover', 'agenda', 'section_divider', 'ending'];

  for (const r of structuralRoles) {
    const candidates = validPages.filter((p) => p.role === r);
    const match = candidates.find((p) => Boolean(getWireframe(p.slide_number))) ?? candidates[0];
    if (match) {
      layoutCatalog.push({
        slideNumber: match.slide_number,
        role: match.role,
        layout: (match.layout || '').trim() || '结构页标准排版',
        useFor: (match.use_for || '').trim() || match.role,
        structureHint: buildStructureHint(match),
        wireframe: getWireframe(match.slide_number),
      });
      seenSignatures.add(`${match.role}::${match.layout || ''}`);
    }
  }

  const contentPages = validPages
    .filter((p) => !structuralRoles.includes(p.role))
    .sort((a, b) => {
      const hasA = getWireframe(a.slide_number) ? 1 : 0;
      const hasB = getWireframe(b.slide_number) ? 1 : 0;
      return hasB - hasA || a.slide_number - b.slide_number;
    });

  for (const page of contentPages) {
    if (layoutCatalog.length >= 16) break;
    const sig = `${page.role}::${(page.layout || '').slice(0, 32)}`;
    if (seenSignatures.has(sig)) continue;
    seenSignatures.add(sig);
    layoutCatalog.push({
      slideNumber: page.slide_number,
      role: page.role,
      layout: (page.layout || '').trim() || '均衡结构化排版',
      useFor: (page.use_for || '').trim() || '核心内容展示',
      structureHint: buildStructureHint(page),
      wireframe: getWireframe(page.slide_number),
    });
  }

  const cnFont = detail.fonts?.cn || 'Microsoft YaHei';
  const enFont = detail.fonts?.en || 'Inter';
  const fontStack = `"${enFont}", "${cnFont}", "PingFang SC", sans-serif`;

  const sortedScale = [...(detail.type_scale ?? [])]
    .filter((t) => typeof t.size_pt === 'number' && t.size_pt > 0)
    .sort((a, b) => a.level - b.level);

  const titlePt = sortedScale[0]?.size_pt ?? 36;
  const headingPt = sortedScale[1]?.size_pt ?? 24;
  const bodyPt = sortedScale[sortedScale.length - 1]?.size_pt ?? 15;

  // PPT pt 映射到 1280×720 前端像素字号
  const ptToCanvasPx = (pt: number, minPx: number, maxPx: number) =>
    Math.round(Math.max(minPx, Math.min(maxPx, pt * 1.15)));

  const styleProfile = synthesizeStyleProfile({
    name: detail.name,
    style: detail.style,
    introSummary,
    visualElements,
    designPhilosophy,
    colors,
    masterChrome: extras?.masterChrome,
    cnFont,
    enFont,
  });

  return {
    id: `gorden_${detail.slug}`,
    name: `${detail.name} (视觉参考)`,
    description: introSummary || `已深度提取「${detail.name}」的视觉风格基因与多模态参考截图`,
    isCustomTemplate: true,
    ...(extras?.referenceImages?.length ? { referenceImages: extras.referenceImages.slice(0, 4) } : {}),
    colors,
    typography: {
      headingFont: fontStack,
      bodyFont: fontStack,
      titleSizePx: ptToCanvasPx(titlePt, 38, 52),
      headingSizePx: ptToCanvasPx(headingPt, 24, 34),
      bodySizePx: ptToCanvasPx(bodyPt, 14, 18),
    },
    visualStyle: {
      presetId: /3d/i.test(detail.style || '') ? 'minimal-3d' : 'editorial-vector',
      stylePromptSuffix: styleProfile.imageArtDirection,
      defaultCornerRadius: /geometric|minimal|mckinsey/i.test(detail.style || '') ? 6 : 10,
    },
    styleProfile,
    skillReference: {
      slug: detail.slug,
      name: detail.name,
      introSummary: introSummary || detail.name,
      visualElements: visualElements || `主题配色 ${colors.primary} / ${colors.accent}`,
      designPhilosophy: designPhilosophy || undefined,
      editingRules: (detail.editing_rules ?? []).slice(0, 5),
      typeScale: sortedScale.slice(0, 5).map((s) => ({
        level: s.level,
        sizePt: Math.round(s.size_pt),
      })),
      masterChrome: extras?.masterChrome,
      layoutCatalog,
      previewUrl,
    },
  };
}

export function pickReferenceLayoutsForRole(
  skillRef: GordenSkillStyleRef,
  roleType: SlideRoleType | string,
  maxCount = 4
): GordenSkillLayoutBlueprint[] {
  const catalog = skillRef.layoutCatalog;
  if (catalog.length === 0) return [];

  const keywordMap: Record<string, RegExp> = {
    cover: /封面|cover|标题页/,
    agenda: /目录|agenda|导航|章节/,
    section: /过渡|扉页|section_divider|章节/,
    ending: /结束|致谢|ending|thank/,
    data: /数据|图表|业绩|柱|饼|折线|指标|漏斗|kpi|dashboard/i,
    comparison: /对比|双列|对照|左右|swot|优劣/i,
    timeline: /时间|路线|里程碑|阶段|流程|步骤|roadmap|循环/i,
    summary: /总结|结论|方法论|总分|金字塔|核心/i,
    content: /卡片|并列|图文|网格|内容|分点/,
  };

  const roleMap: Record<string, string[]> = {
    cover: ['cover'],
    agenda: ['agenda'],
    section: ['section_divider'],
    ending: ['ending'],
  };

  const targetRoles = roleMap[roleType] ?? ['content'];
  const kwRegex = keywordMap[roleType];

  const scored = catalog.map((bp, idx) => {
    let score = 0;
    if (targetRoles.includes(bp.role)) score += 5;
    if (kwRegex && kwRegex.test(`${bp.layout} ${bp.useFor} ${bp.role}`)) score += 4;
    if (bp.role === 'content' && !['cover', 'agenda', 'section', 'ending'].includes(roleType)) {
      score += 2;
    }
    return { bp, score, idx };
  });

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));
  return scored.slice(0, maxCount).map((item) => item.bp);
}

export function buildThemeFromReferenceImages(
  name: string,
  referenceImages: string[],
  colors?: Partial<ThemeConfig['colors']>,
  styleProfileOverride?: Partial<LearnedStyleProfile>,
  customDescription?: string
): ThemeConfig {
  const cleanName = name.trim() || '自定义视觉参考';
  const cleanImages = referenceImages
    .map((u) => u.trim())
    .filter((u) => /^(data:image\/|https?:\/\/)/i.test(u))
    .slice(0, 4);

  const resolvedColors: ThemeConfig['colors'] = {
    primary: colors?.primary || '#18181b',
    secondary: colors?.secondary || '#3f3f46',
    accent: colors?.accent || '#2563eb',
    background: colors?.background || '#ffffff',
    surface: colors?.surface || '#f8fafc',
    textPrimary: colors?.textPrimary || '#0f172a',
    textSecondary: colors?.textSecondary || '#475569',
    border: colors?.border || '#e2e8f0',
  };

  const baseProfile = synthesizeStyleProfile({
    name: cleanName,
    style: styleProfileOverride?.aestheticName || cleanName,
    introSummary: customDescription,
    colors: resolvedColors,
  });

  const mergedProfile: LearnedStyleProfile = {
    ...baseProfile,
    ...(styleProfileOverride || {}),
    moodKeywords:
      styleProfileOverride?.moodKeywords && styleProfileOverride.moodKeywords.length > 0
        ? styleProfileOverride.moodKeywords
        : baseProfile.moodKeywords,
  };

  return {
    id: `ref_${Date.now()}`,
    name: `${cleanName} (视觉参考)`,
    description:
      customDescription ||
      `已通过 ${cleanImages.length} 张参考截图提炼「${mergedProfile.aestheticName}」配色、SVG 语汇与配图画风`,
    isCustomTemplate: true,
    referenceImages: cleanImages,
    colors: resolvedColors,
    typography: {
      headingFont: '"Inter", "PingFang SC", "Microsoft YaHei", sans-serif',
      bodyFont: '"Inter", "PingFang SC", "Microsoft YaHei", sans-serif',
      titleSizePx: 44,
      headingSizePx: 28,
      bodySizePx: 16,
    },
    visualStyle: {
      presetId: 'editorial-vector',
      stylePromptSuffix: mergedProfile.imageArtDirection,
      defaultCornerRadius: 10,
    },
    styleProfile: mergedProfile,
  };
}

export async function compressImageSourceToJpegDataUrl(
  src: string,
  maxDim = 1400,
  quality = 0.84
): Promise<string> {
  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    return src;
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || 1280;
        const h = img.naturalHeight || img.height || 720;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const targetW = Math.max(64, Math.round(w * scale));
        const targetH = Math.max(64, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('图片加载失败，无法压缩参考截图'));
    img.src = src;
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片 Blob 失败'));
    reader.readAsDataURL(blob);
  });
}

export async function fetchTemplatePreviewAsDataUrl(previewUrl: string): Promise<string> {
  const resp = await fetch(previewUrl);
  if (!resp.ok) {
    throw new Error(`拉取模板预览截图失败 (${resp.status})`);
  }
  const blob = await resp.blob();
  const objUrl = URL.createObjectURL(blob);
  try {
    return await compressImageSourceToJpegDataUrl(objUrl, 1400, 0.84);
  } catch {
    return blobToDataUrl(blob);
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export async function imageFileToCompressedDataUrl(file: File): Promise<string> {
  const objUrl = URL.createObjectURL(file);
  try {
    return await compressImageSourceToJpegDataUrl(objUrl, 1400, 0.84);
  } catch {
    return blobToDataUrl(file);
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export function buildThemeFromTemplateSummaryWithImages(
  tpl: GordenTemplateSummary,
  referenceImages: string[]
): ThemeConfig {
  const colors = buildAccessiblePalette(tpl.themeColors, `${tpl.style} ${tpl.name}`);
  const cnFont = tpl.fonts?.cn || 'Microsoft YaHei';
  const enFont = tpl.fonts?.en || 'Inter';
  const fontStack = `"${enFont}", "${cnFont}", "PingFang SC", sans-serif`;
  const styleProfile = synthesizeStyleProfile({
    name: tpl.name,
    style: tpl.style,
    introSummary: tpl.summary,
    colors,
    cnFont,
    enFont,
  });

  return {
    id: `gorden_${tpl.slug}`,
    name: `${tpl.name} (视觉参考)`,
    description: tpl.summary || `已挂载「${tpl.name}」参考截图并提炼视觉风格基因`,
    isCustomTemplate: true,
    referenceImages: referenceImages.slice(0, 4),
    colors,
    typography: {
      headingFont: fontStack,
      bodyFont: fontStack,
      titleSizePx: 44,
      headingSizePx: 28,
      bodySizePx: 16,
    },
    visualStyle: {
      presetId: /3d/i.test(tpl.style || '') ? 'minimal-3d' : 'editorial-vector',
      stylePromptSuffix: styleProfile.imageArtDirection,
      defaultCornerRadius: /geometric|minimal|mckinsey/i.test(tpl.style || '') ? 6 : 10,
    },
    styleProfile,
  };
}

export function pickPrimaryBlueprintForSlide(
  skillRef: GordenSkillStyleRef,
  item: Pick<SlideOutlineItem, 'roleType' | 'templateSlideNumber'>
): GordenSkillLayoutBlueprint | null {
  if (item.templateSlideNumber) {
    const exact = skillRef.layoutCatalog.find(
      (bp) => bp.slideNumber === item.templateSlideNumber
    );
    if (exact) return exact;
  }
  const candidates = pickReferenceLayoutsForRole(skillRef, item.roleType, 4);
  return candidates.find((bp) => Boolean(bp.wireframe?.blocks?.length)) ?? candidates[0] ?? null;
}

// ============================================================================
// Local Bridge API Clients
// ============================================================================

async function readBridgeJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, init);
  const text = await resp.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`桥接服务响应异常 (${resp.status}): ${text.slice(0, 160)}`);
  }
  if (!resp.ok) {
    const errMsg =
      (parsed as { error?: string })?.error || `请求失败 (${resp.status})`;
    throw new Error(errMsg);
  }
  return parsed as T;
}

export async function fetchGordenSkillStatus(): Promise<GordenSkillStatus> {
  return readBridgeJson<GordenSkillStatus>('/api/gorden-skill/status');
}

export async function fetchGordenTemplates(): Promise<GordenTemplateSummary[]> {
  const data = await readBridgeJson<{ templates: GordenTemplateSummary[] }>(
    '/api/gorden-skill/templates'
  );
  return data.templates || [];
}

export async function fetchGordenTemplateDetail(slug: string): Promise<{
  slug: string;
  introMd: string;
  detail: GordenTemplateDetail;
  masterChrome?: MasterChromeDNA;
  wireframes?: Record<string, SlideWireframeBlueprint>;
}> {
  return readBridgeJson(`/api/gorden-skill/templates/${encodeURIComponent(slug)}/detail`);
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`读取文件 ${file.name} 失败`));
    reader.readAsDataURL(file);
  });
}

export async function inspectCustomPptxTemplate(file: File): Promise<{
  detail: GordenTemplateDetail;
  pptxBase64: string;
  masterChrome?: MasterChromeDNA;
  wireframes?: Record<string, SlideWireframeBlueprint>;
}> {
  const pptxBase64 = await fileToBase64(file);
  const { detail, masterChrome, wireframes } = await readBridgeJson<{
    detail: GordenTemplateDetail;
    masterChrome?: MasterChromeDNA;
    wireframes?: Record<string, SlideWireframeBlueprint>;
  }>(
    '/api/gorden-skill/inspect-custom',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: file.name,
        pptxBase64,
      }),
    }
  );
  return { detail, pptxBase64, masterChrome, wireframes };
}

export async function buildGordenPptx(payload: {
  templateSlug?: string;
  customTemplateBase64?: string;
  customTemplateName?: string;
  selectedSlides: number[];
  edits: GordenEditItem[];
  outputName?: string;
}): Promise<GordenBuildResult> {
  return readBridgeJson<GordenBuildResult>('/api/gorden-skill/build', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function downloadBase64Pptx(base64: string, filename: string) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.pptx') ? filename : `${filename}.pptx`;
  a.click();
  URL.revokeObjectURL(url);
}

// ============================================================================
// LLM-Driven Template Recommendation & Two-Step In-Place Generation
// ============================================================================

function summarizeMaterials(materials: MaterialSource[], maxChars = 4200): string {
  const selectedChunks = materials.flatMap((m) =>
    m.chunks
      .filter((c) => c.selected)
      .map((c) => `[${m.name} | ${c.title || c.pageOrSection || ''}] ${c.content}`)
  );
  if (selectedChunks.length === 0) return '（未上传外部资料，请依据用户主题需求生成专业演示内容）';
  const joined = selectedChunks.join('\n\n');
  return joined.length > maxChars ? `${joined.slice(0, maxChars)}\n...（资料已精简截选）` : joined;
}

async function callLlmWithRetry(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: Parameters<typeof callChatCompletion>[1]
): Promise<string> {
  const isRetryable = (err: unknown) => {
    const msg = (err as Error)?.message || '';
    return /502|503|504|fetch failed|ECONNRESET|ETIMEDOUT|timeout|socket|upstream/i.test(msg);
  };
  try {
    return await callChatCompletion(messages, options);
  } catch (err) {
    if (!isRetryable(err)) throw err;
    await new Promise((r) => setTimeout(r, 1200));
    return callChatCompletion(messages, options);
  }
}

export async function recommendGordenTemplates(
  prompt: string,
  materials: MaterialSource[],
  templates: GordenTemplateSummary[],
  excludeSlugs: string[] = []
): Promise<GordenTemplateRecommendation[]> {
  const pool = templates.filter((t) => !excludeSlugs.includes(t.slug));
  const candidates = pool.length >= 3 ? pool : templates;
  if (candidates.length === 0) return [];

  const { useMockMode } = useSettingsStore.getState();
  if (useMockMode || !hasValidLlmConfig()) {
    const query = `${prompt} ${materials.map((m) => m.name).join(' ')}`.toLowerCase();
    const scored = [...candidates].sort((a, b) => {
      const score = (t: GordenTemplateSummary) => {
        let s = 0;
        const hay = `${t.name} ${t.summary} ${t.style}`.toLowerCase();
        if (/总结|汇报|复盘|商务/.test(query) && /汇报|总结|商务/.test(hay)) s += 3;
        if (/答辩|开题|论文|研究/.test(query) && /开题|学术|thesis/.test(hay)) s += 3;
        if (/架构|系统|技术|ai/i.test(query) && /架构|data|科技/.test(hay)) s += 3;
        if (/教学|培训|课程|学校/.test(query) && /教学|卡通/.test(hay)) s += 3;
        if (/党政|红色|青年/.test(query) && /红|党政/.test(hay)) s += 3;
        return s;
      };
      return score(b) - score(a);
    });
    return scored.slice(0, 3).map((t) => ({
      slug: t.slug,
      reason: `${t.slideCount} 页 · ${t.summary || t.style}`,
    }));
  }

  const catalog = candidates.map((t) => ({
    slug: t.slug,
    name: t.name,
    slideCount: t.slideCount,
    themeColors: t.themeColors,
    summary: t.summary,
  }));

  const raw = await callLlmWithRetry(
    [
      {
        role: 'system',
        content:
          '你是资深演示顾问（遵循 GordenPPTSkill 推荐规范）。只输出纯 JSON 对象，不要包含任何 Markdown 代码块。',
      },
      {
        role: 'user',
        content: `请从以下模板候选池中，结合用户需求选出**正好 3 个**最匹配的模板，并各给出一句中文推荐理由（结合风格/场景/主色/页数）。

【用户需求】
${prompt || '生成一份结构清晰、专业的演示文稿'}

【参考资料标题】
${materials.map((m) => m.name).join('、') || '无'}

【模板候选列表】
${JSON.stringify(catalog)}

请严格输出 JSON：
{
  "recommendations": [
    { "slug": "模板slug", "reason": "一句话推荐理由" }
  ]
}`,
      },
    ],
    { expectJson: true, stream: true, temperature: 0.3, maxTokens: 1200 }
  );

  const parsed = extractJsonFromLLMText<{
    recommendations?: Array<{ slug?: string; reason?: string }>;
  }>(raw);

  const validSlugs = new Set(candidates.map((t) => t.slug));
  const picked: GordenTemplateRecommendation[] = [];
  for (const r of parsed.recommendations || []) {
    if (r.slug && validSlugs.has(r.slug) && !picked.some((p) => p.slug === r.slug)) {
      picked.push({
        slug: r.slug,
        reason: (r.reason || '').trim() || '风格与当前演示场景契合',
      });
    }
  }
  for (const t of candidates) {
    if (picked.length >= 3) break;
    if (!picked.some((p) => p.slug === t.slug)) {
      picked.push({ slug: t.slug, reason: `${t.slideCount} 页 · ${t.summary || t.style}` });
    }
  }
  return picked.slice(0, 3);
}

function buildFallbackSelectedSlides(
  detail: GordenTemplateDetail,
  targetPageCount: number | 'auto'
): number[] {
  if (
    detail.recommended_pages_for_short_deck &&
    detail.recommended_pages_for_short_deck.length > 0 &&
    (targetPageCount === 'auto' || targetPageCount <= 12)
  ) {
    return detail.recommended_pages_for_short_deck;
  }
  const skipSet = new Set(detail.skip_pages ?? []);
  const valid = detail.pages
    .filter((p) => !skipSet.has(p.slide_number) && p.role !== 'template_promo')
    .map((p) => p.slide_number);
  const limit = targetPageCount === 'auto' ? Math.min(10, valid.length) : Math.min(targetPageCount, valid.length);
  return valid.slice(0, Math.max(1, limit));
}

export async function generateGordenEditsWithLLM(params: {
  prompt: string;
  materials: MaterialSource[];
  outline: DeckOutline | null;
  detail: GordenTemplateDetail;
  introMd?: string;
  isCustomMode: boolean;
  preferences: GenerationPreferences;
  onProgress?: (step: 'selecting_pages' | 'filling_slots', message: string) => void;
}): Promise<{
  deckTitle: string;
  selectedSlides: number[];
  pagePlan: GordenGenerationPlanItem[];
  edits: GordenEditItem[];
}> {
  const {
    prompt,
    materials,
    outline,
    detail,
    introMd,
    isCustomMode,
    preferences,
    onProgress,
  } = params;

  const { useMockMode } = useSettingsStore.getState();
  const skipSet = new Set(detail.skip_pages ?? []);
  const validPageNumbers = new Set(
    detail.pages
      .filter((p) => !skipSet.has(p.slide_number) && p.role !== 'template_promo')
      .map((p) => p.slide_number)
  );

  const outlineSummary = outline
    ? `【用户已确认的大纲结构（请优先对齐每页主题）】\n标题：${outline.deckTitle}\n叙事：${outline.narrativeArcSummary}\n` +
      outline.slides
        .map(
          (s, idx) =>
            `P${idx + 1} [${s.roleType}] ${s.title}${s.subtitle ? ` — ${s.subtitle}` : ''}\n要点：${s.bullets.join('；')}`
        )
        .join('\n')
    : '';

  const materialsText = summarizeMaterials(materials);

  // Mock 兜底模式
  if (useMockMode || !hasValidLlmConfig()) {
    onProgress?.('selecting_pages', '正在离线筛选模板页面...');
    const selectedSlides = buildFallbackSelectedSlides(detail, preferences.targetPageCount);
    const title = outline?.deckTitle || prompt.slice(0, 24) || detail.name;
    onProgress?.('filling_slots', '正在生成模板文本替换方案...');
    const pageData = extractEditableSlotsForSlides(detail, selectedSlides);
    const edits: GordenEditItem[] = [];
    pageData.forEach((p, idx) => {
      const refSlide = outline?.slides[idx];
      p.slots.forEach((slot, sIdx) => {
        const text =
          sIdx === 0
            ? refSlide?.title || (idx === 0 ? title : `核心章节 ${idx}`)
            : refSlide?.bullets[sIdx - 1] || `${prompt.slice(0, 14) || '核心业务'}要点 ${sIdx}`;
        edits.push({
          slide: p.slide,
          ...(isCustomMode
            ? { address: slot.address, expected_text: slot.current_text }
            : { slot_id: slot.slot_id }),
          new_text: text,
        });
      });
    });
    return {
      deckTitle: title,
      selectedSlides,
      pagePlan: selectedSlides.map((s, i) => ({ slide: s, topic: `第 ${i + 1} 页` })),
      edits,
    };
  }

  // Step 1: AI 选页（严格遵守 GordenPPTSkill「模板有什么角色就用什么角色」）
  onProgress?.('selecting_pages', `正在分析「${detail.name}」的 ${detail.pages.length} 页版式并挑选最佳页面...`);

  const targetCountDesc =
    outline && outline.slides.length > 0
      ? `${outline.slides.length} 页左右（对齐已有大纲）`
      : preferences.targetPageCount === 'auto'
        ? '8~12 页'
        : `${preferences.targetPageCount} 页左右`;

  const compactPages = compactPagesForSelection(detail);
  const step1Raw = await callLlmWithRetry(
    [
      {
        role: 'system',
        content:
          '你是资深演示文稿架构师（GordenPPTSkill 模式执行引擎）。必须仅输出合法纯 JSON，不要包含 Markdown 围栏或多余说明。',
      },
      {
        role: 'user',
        content: `请为以下演示需求从当前真实 .pptx 模板中挑选最合适的页面（按展示先后顺序排列 1-based 原模板页码）。

【GordenPPTSkill 选页铁律（必须严格遵守）】
1. **模板有什么角色就用什么角色**：观察下方 page_roles，如果 cover 为空则直接从内容页开始，绝不拿内容页强充封面；ending 为空则不强凑致谢页；agenda/section_divider 为空则不强加。
2. 禁止选择 skip_pages 与 template_promo 页；可按演示需要重复同一张内容/扉页编号，但通常按目录章节逻辑顺序挑选即可。
3. 请结合每页 \`layout\` 与 \`use_for\` 匹配用户内容结构（目标篇幅：${targetCountDesc}）。

【模板信息】
- 模板名：${detail.name} (${detail.slug})
- 简介：${(introMd || '').slice(0, 600)}
- page_roles：${JSON.stringify(detail.page_roles || {})}
- recommended_pages_for_short_deck：${JSON.stringify(detail.recommended_pages_for_short_deck || [])}
- 可选页面列表：
${JSON.stringify(compactPages)}

【用户需求】
主题要求：${prompt || '结合下方资料与大纲生成专业演示文稿'}
受众：${preferences.audience} | 语气：${preferences.tone}

${outlineSummary}

【参考资料摘要】
${materialsText.slice(0, 2200)}

请严格输出 JSON：
{
  "deckTitle": "精炼演示标题",
  "selected_slides": [1, 2, 4, 5],
  "pagePlan": [
    { "slide": 1, "topic": "该页具体讲述内容与要点规划" }
  ]
}`,
      },
    ],
    {
      expectJson: true,
      stream: true,
      temperature: 0.3,
      maxTokens: 3000,
      onToken: (acc) => {
        if (acc.length % 120 < 20) {
          onProgress?.('selecting_pages', `1. 正在分析模板版式并筛选页面（已接收 ${acc.length} 字）...`);
        }
      },
    }
  );

  const step1Parsed = extractJsonFromLLMText<{
    deckTitle?: string;
    selected_slides?: number[];
    pagePlan?: Array<{ slide?: number; topic?: string }>;
  }>(step1Raw);

  let selectedSlides = Array.isArray(step1Parsed.selected_slides)
    ? step1Parsed.selected_slides
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && validPageNumbers.has(n))
    : [];

  // 去重保留顺序（避免单模板页重复过多造成 slot_id 碰撞，Gorden build_pptx 同一页编号仅应出现一次以免同页改写覆盖）
  selectedSlides = Array.from(new Set(selectedSlides));
  if (selectedSlides.length === 0) {
    selectedSlides = buildFallbackSelectedSlides(detail, preferences.targetPageCount);
  }

  const deckTitle = (step1Parsed.deckTitle || outline?.deckTitle || prompt.slice(0, 28) || detail.name).trim();
  const pagePlan: GordenGenerationPlanItem[] = selectedSlides.map((slideNum) => {
    const found = step1Parsed.pagePlan?.find((p) => Number(p.slide) === slideNum);
    return {
      slide: slideNum,
      topic: (found?.topic || '').trim() || `第 ${slideNum} 页内容`,
    };
  });

  // Step 2: 按槽位预算动态拆分小批次流式填词（防止高密度模板超时断连）
  const pagesWithSlots = extractEditableSlotsForSlides(detail, selectedSlides);
  const slotBatches = chunkSlotsIntoBatches(pagesWithSlots, 28, 2);
  const allEdits: GordenEditItem[] = [];
  const totalBatches = slotBatches.length;

  for (let b = 0; b < totalBatches; b++) {
    const batch = slotBatches[b];
    const batchSlides = Array.from(new Set(batch.map((p) => p.slide)));
    const batchSlotCount = batch.reduce((sum, p) => sum + p.slots.length, 0);
    const batchLabel = `2. 正在流式填充文本（第 ${b + 1}/${totalBatches} 批，P${batchSlides.join(', ')}，共 ${batchSlotCount} 槽位）`;
    onProgress?.('filling_slots', `${batchLabel}...`);

    const batchSlots = compactSlotsForPrompt(batch);
    const batchPlan = pagePlan.filter((p) => batchSlides.includes(p.slide));

    const step2Raw = await callLlmWithRetry(
      [
        {
          role: 'system',
          content:
            '你是严格执行 GordenPPTSkill 文本替换协议的 PPT 撰稿专家。必须仅输出合法纯 JSON，不输出任何代码块或说明。',
        },
        {
          role: 'user',
          content: `请为选定页面的每一个可编辑文本槽位（slot）撰写高质量真实中文/双语内容。

【GordenPPTSkill 编辑铁律（逐条严格执行）】
1. **覆盖全部槽位**：下方列出的每一个 \`slot_id\` 都必须输出对应的替换文本，严禁遗留 "Question 1"、"Vivamus"、"Lorem"、"在此输入"、"项目名称" 等任何模板占位词！
2. **\`max_chars\` 是软性容量参考，严禁用省略号截断**：
   - 中文 1 字 = 1，英文/数字 ≈ 0.5。尽量贴近 \`max_chars\` 让版面饱满又不溢出。
   - **绝对禁止为凑长度而在句尾加 \`...\` / \`…\` / \`等等\`**。太长请用更凝练的措辞重写。
3. **同级字号一致 & 章节呼应**：各页同 \`level\` 的标题保持相近字数与对仗结构；目录章节名与分章扉页、面包屑名称保持一致。
4. **语言匹配**：若槽位 \`language: "en"\` 或原模板为极短英文副标（如 \`Annual Review\`），请写简短地道的英文点题；其余用 ${preferences.language}。
5. **真实依据**：严禁编造资料中不存在的具体数据；如无具体数字，请写定性结论与行动要点。

【整份文稿标题】${deckTitle}
【整体选页顺序与主题规划】${JSON.stringify(pagePlan)}
【当前批次页面规划】${JSON.stringify(batchPlan)}
${outlineSummary ? `\n${outlineSummary}\n` : ''}
【参考资料内容】
${materialsText}

【本批次待填充文本槽位（必须逐个返回 edits）】
${JSON.stringify(batchSlots)}

请严格输出以下纯 JSON 格式（每条包含 slide、slot_id 与 new_text）：
{
  "edits": [
    { "slide": ${batchSlides[0]}, "slot_id": "对应slot_id", "new_text": "替换后的完整精炼文本" }
  ]
}`,
        },
      ],
      {
        expectJson: true,
        stream: true,
        temperature: 0.35,
        maxTokens: 8192,
        onToken: (acc) => {
          if (acc.length % 150 < 25) {
            onProgress?.('filling_slots', `${batchLabel} · 已输出 ${acc.length} 字...`);
          }
        },
      }
    );

    const parsedBatch = extractJsonFromLLMText(step2Raw);
    const normalizedBatch = normalizeGordenEdits(
      parsedBatch,
      detail,
      batchSlides,
      isCustomMode
    );
    allEdits.push(...normalizedBatch);
  }

  return {
    deckTitle,
    selectedSlides,
    pagePlan,
    edits: allEdits,
  };
}
