import { plainTextToTipTapDoc } from '@/engine/tiptap-static-renderer';
import type {
  AssetKitSlotKey,
  DeckAssetKit,
  DeckVisualDirection,
  ImageElement,
  ShapeElement,
  Slide,
  SlideElement,
  SlicedKitAsset,
  TextElement,
  ThemeConfig,
} from '@/types/deck';
import type { GenerationPreferences } from '@/types/project';

export const KIT_ASSET_LABELS: Record<AssetKitSlotKey, string> = {
  art_title: '封面艺术字',
  cover_bg: '封面渐隐底图',
  inner_bg: '内页复用底纹',
  card_frame: '卡片装饰边框',
  title_ribbon: '标题飘带横幅',
  metric_pill: '指标标签胶囊',
  bottom_stage: '底部发光底座',
};

function extractShortArtTitle(deckTitle: string, prompt: string, materialsText: string): string {
  const combined = `${deckTitle} ${prompt}`;
  // 优先抽取「」或 · 分隔前的 2~6 字核心品牌名（如 "智瞰茶境 · 数绘绿韵" -> "智瞰茶境"）
  const bracket = combined.match(/[「《]([^」》]{2,8})[」》]/);
  if (bracket?.[1]) {
    const clean = bracket[1].replace(/[·\s\-—:：]/g, '').slice(0, 6);
    if (clean.length >= 2) return clean;
  }
  const strippedDeckTitle = deckTitle
    .replace(/^(?:基于(?:已上传|上传的?|所选)?|关于|请帮我|帮我|制作一份?|生成一份?|做一份?|围绕|针对)+/g, '')
    .replace(/(?:报告|材料|方案|演示文稿|汇报|PPT).*$/g, '')
    .trim();
  const beforeDot = (strippedDeckTitle || deckTitle).split(/[·—\-:：|｜,，]/)[0].trim();
  const cjk = beforeDot.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '');
  if (cjk.length >= 2 && cjk.length <= 6) {
    return cjk;
  }
  if (cjk.length > 6) {
    return cjk.slice(0, 4);
  }
  if (/油|石油|化工/.test(materialsText)) return '控油所治';
  if (/茶|茶园/.test(materialsText)) return '智瞰茶境';
  if (/牙|齿|医疗/.test(materialsText)) return '齿轮AI';
  return '智启未来';
}

export function inferFallbackVisualDirection(
  deckTitle: string,
  materialsText: string,
  preferences?: Partial<GenerationPreferences>,
  baseTheme?: ThemeConfig
): DeckVisualDirection {
  const hay = `${deckTitle} ${preferences?.prompt || ''} ${materialsText.slice(0, 1200)}`.toLowerCase();
  const artTitleText = extractShortArtTitle(
    deckTitle || preferences?.prompt || '智启未来',
    preferences?.prompt || '',
    hay
  );

  // 按材料行业主题智能匹配国赛色板与材质气质（黑金工业 / 冰蓝医疗AI / 翡翠农旅生态 / 朱红非遗政企）
  let presetKey: 'black_gold' | 'ice_blue' | 'emerald_eco' | 'crimson_heritage' = 'black_gold';
  if (/非遗|红色|红旅|党建|支教|古籍|文化|传承|戏剧|醒狮/.test(hay)) {
    presetKey = 'crimson_heritage';
  } else if (/医疗|医学|芯片|生物|健康|医院|牙|ai|人工智能|机器人|量子|算法|软件|saas|金融|商业/.test(hay)) {
    presetKey = 'ice_blue';
  } else if (/茶|农|生态|林业|乡村|文旅|种植|果|海洋|养殖|环保|碳汇|绿/.test(hay)) {
    presetKey = 'emerald_eco';
  } else if (/油|石油|能源|工业|制造|无人机|工程|装备|航天|航母|新材料|电力|机械/.test(hay)) {
    presetKey = 'black_gold';
  }

  // 如果用户在输入阶段已选定了定制主题，也尊重其明暗/配色倾向
  const hasExplicitCustomTheme = Boolean(baseTheme?.isCustomTemplate);
  const bgDarkFromTheme =
    hasExplicitCustomTheme && baseTheme
      ? parseInt(baseTheme.colors.background.replace('#', '').slice(0, 2), 16) < 90
      : false;

  const palettes = {
    black_gold: {
      isDarkTheme: true,
      palette: {
        primary: '#f5c451',
        secondary: '#94a3b8',
        accent: '#d97706',
        highlight: '#fbbf24',
        background: '#0b0f17',
        surface: '#141a26',
        textPrimary: '#f8fafc',
        textSecondary: '#cbd5e1',
        border: '#475569',
      },
      materialDesc: '深邃黑曜石质感配合拉丝流光金描边、斜切金属几何与暖琥珀辉光底座',
      coverScene:
        'cinematic industrial dusk landscape on the right third transitioning smoothly via dark curved metallic ribbon into deep obsidian black void on the left two-thirds for title text',
      innerScene:
        'minimalist obsidian charcoal slide background with ultra-subtle faint golden dust particles and distant dark vignette lighting along bottom corners, clean dark center area for text',
      artStyle:
        'staggered dynamic brush-metallic gold Chinese calligraphy typography with specular golden rim highlights and subtle lens flare',
      uiStyle:
        'dark obsidian & brushed championship gold metallic bevel frames, glowing amber rim borders on pure pitch-black #000000 background',
    },
    ice_blue: {
      isDarkTheme: false,
      palette: {
        primary: '#0284c7',
        secondary: '#334155',
        accent: '#f97316',
        highlight: '#0284c7',
        background: '#f4f8fc',
        surface: '#ffffff',
        textPrimary: '#0f172a',
        textSecondary: '#475569',
        border: '#bae6fd',
      },
      materialDesc: '通透冰蓝实验室渐变底色、精致立体倒角蓝白卡片框与活力橙数据重点高光',
      coverScene:
        'bright futuristic clean tech laboratory & smart terminal scene on right side fading smoothly into luminous ice-blue and pure white negative space on left side',
      innerScene:
        'ultra-clean bright frost white and pale ice-blue presentation slide background with very faint hexagonal molecular mesh texture at outer corners, clean bright center for readability',
      artStyle:
        'sleek futuristic sky-blue to deep-cobalt 3D glossy Chinese display lettering with crisp orange dynamic swoosh accent',
      uiStyle:
        'clean ice-blue frosted glass and crisp cobalt bevel UI frames with glossy cyan highlights isolated on pure solid white #FFFFFF background',
    },
    emerald_eco: {
      isDarkTheme: false,
      palette: {
        primary: '#047857',
        secondary: '#374151',
        accent: '#d97706',
        highlight: '#059669',
        background: '#f6faf7',
        surface: '#ffffff',
        textPrimary: '#0f291e',
        textSecondary: '#4b5563',
        border: '#a7f3d0',
      },
      materialDesc: '清润翡翠绿生态质感配合晨光金细描边、轻盈山峦轮廓底座与通透自然留白',
      coverScene:
        'aerial emerald terraced valley & smart drone agricultural innovation in golden morning mist on the right fading smoothly into deep teal-emerald & warm ivory negative space on left',
      innerScene:
        'clean soft pale sage-ivory presentation slide background with ultra-faint misty mountain silhouette watermark along bottom edge and clean bright readable center',
      artStyle:
        'modern expressive emerald-jade & warm sunrise gold artistic Chinese display lettering with flowing organic brushstroke rhythm',
      uiStyle:
        'modern translucent jade-green and champagne-gold chamfered UI border frames with crisp emerald rim highlights on pure solid white #FFFFFF background',
    },
    crimson_heritage: {
      isDarkTheme: false,
      palette: {
        primary: '#991b1b',
        secondary: '#44403c',
        accent: '#d97706',
        highlight: '#b91c1c',
        background: '#fcfaf7',
        surface: '#ffffff',
        textPrimary: '#1c1917',
        textSecondary: '#57534e',
        border: '#fecaca',
      },
      materialDesc: '故宫朱红与雅致暖金云纹描边质感，宣纸米白通透画布配合东方对称徽章',
      coverScene:
        'grand warm crimson and antique gold cultural heritage architectural light rays on the right transitioning gently into clean warm ivory parchment negative space on left',
      innerScene:
        'clean warm ivory rice-paper texture presentation background with faint antique gold corner lattice accent and clean bright center for crisp legibility',
      artStyle:
        'bold monumental crimson and antique brushed-gold expressive Chinese calligraphy art lettering with dynamic size contrast',
      uiStyle:
        'refined imperial crimson & antique brushed-gold beveled frame panels with subtle eastern corner ornaments on pure solid white #FFFFFF background',
    },
  };

  const chosen = palettes[presetKey];
  const isDarkTheme = hasExplicitCustomTheme ? bgDarkFromTheme : chosen.isDarkTheme;
  const finalPalette =
    hasExplicitCustomTheme && baseTheme
      ? {
          ...baseTheme.colors,
          highlight: baseTheme.colors.accent,
        }
      : chosen.palette;

  const bgHintForIsolation = isDarkTheme
    ? 'isolated cleanly on pure uniform pitch-black #000000 background'
    : 'isolated cleanly on pure uniform bright white #FFFFFF background';

  return {
    artTitleText,
    artTitlePlacement: 'left-center',
    competitionBadge: '创新大赛路演汇报',
    endingSlogan: `${artTitleText} · 以实证创新赋能产业高质量发展`,
    chapterNav: ['项目背景', '行业痛点', '核心方案', '技术壁垒', '应用成效', '未来规划'],
    isDarkTheme,
    palette: finalPalette,
    materialTextureDesc: chosen.materialDesc,
    coverBgPrompt: `16:9 atmospheric presentation cover backdrop for ${deckTitle || artTitleText}, ${chosen.coverScene}, high contrast clean negative space on left half, zero text, photorealistic editorial quality`,
    innerBgPrompt: `16:9 low-interference interior presentation slide background, ${chosen.innerScene}, 85% quiet low-contrast center zone so dark or light typography remains effortlessly legible, zero text`,
    artTitlePrompt: `Expressive staggered-size Chinese display art title lettering reading "${artTitleText}", ${chosen.artStyle}, harmonious dynamic character scale and kerning, centered with generous padding, ${bgHintForIsolation}`,
    uiKitPrompt: `2x2 evenly spaced grid of 4 distinct luxury presentation UI container ornaments with ZERO grid divider lines and ZERO text or letters: top-left clean rectangular beveled tech card frame with wide empty center; top-right sleek horizontal asymmetric title ribbon banner; bottom-left elongated chamfered data metric pill frame; bottom-right futuristic glowing pedestal/horizon base arc, ${chosen.uiStyle}, ${bgHintForIsolation}`,
  };
}

export function buildThemeFromVisualDirection(
  direction: DeckVisualDirection,
  baseTheme?: ThemeConfig
): ThemeConfig {
  const c = direction.palette;
  return {
    id: baseTheme?.isCustomTemplate ? baseTheme.id : `comp_kit_${Date.now()}`,
    name: `${direction.artTitleText} · 国赛高定视觉`,
    description: direction.materialTextureDesc,
    isCustomTemplate: baseTheme?.isCustomTemplate,
    referenceImages: baseTheme?.referenceImages,
    colors: {
      primary: c.primary,
      secondary: c.secondary,
      accent: c.accent,
      background: c.background,
      surface: c.surface,
      textPrimary: c.textPrimary,
      textSecondary: c.textSecondary,
      border: c.border,
    },
    typography: baseTheme?.typography ?? {
      headingFont: '"PingFang SC", "Microsoft YaHei", "Inter", sans-serif',
      bodyFont: '"Microsoft YaHei", "PingFang SC", "Inter", sans-serif',
      titleSizePx: 44,
      headingSizePx: 28,
      bodySizePx: 16,
    },
    visualStyle: {
      presetId: 'match-template',
      stylePromptSuffix: `${direction.materialTextureDesc}, palette ${c.primary} & ${c.accent} on ${c.background}`,
      defaultCornerRadius: 10,
    },
    styleProfile: {
      aestheticName: `${direction.artTitleText} · 国赛视觉高定`,
      moodKeywords: direction.isDarkTheme
        ? ['obsidian luxury', 'metallic gold rim light', 'championship pitch']
        : ['luminous tech editorial', 'clean beveled frames', 'national competition'],
      paletteRule: `底色 ${c.background}，主色 ${c.primary}，高亮数据词使用 ${c.highlight || c.accent}`,
      cardChromeStyle: '生图透明质感边框叠加可编辑富文本层',
      svgMotifStyle: '无（纯生图资产包模式）',
      imageArtDirection: direction.coverBgPrompt,
      typographyStyle: '核心词艺术字 + 正文双色高亮加粗',
      layoutRhythm: '顶部全套章节导航 + 资产边框卡片 + 底部发光底座结论金句',
    },
  };
}

function encodeSvgAsDataUrl(svg: string): string {
  const utf8 = encodeURIComponent(svg).replace(/%([0-9A-F]{2})/g, (_, p1) =>
    String.fromCharCode(parseInt(p1, 16))
  );
  return `data:image/svg+xml;base64,${btoa(utf8)}`;
}

/**
 * 在 Mock 演示模式下，合成一套视觉饱满的透明国赛资产包（无需 API Key 即可完整预览资产包流转与裁切）
 */
export function generateMockAssetKit(direction: DeckVisualDirection): DeckAssetKit {
  const { palette: p, isDarkTheme, artTitleText } = direction;
  const now = new Date().toISOString();
  const hi = p.highlight || p.accent;
  const cardBgFill = isDarkTheme ? 'rgba(20,26,38,0.82)' : 'rgba(255,255,255,0.92)';

  const chars = Array.from(artTitleText.slice(0, 6));
  const charSvg = chars
    .map((ch, idx) => {
      const size = idx === 0 || idx === chars.length - 1 ? 104 : 84;
      const x = 60 + idx * 116;
      const y = idx % 2 === 0 ? 118 : 138;
      const rot = idx % 2 === 0 ? -4 : 3;
      return `<text x="${x}" y="${y}" font-size="${size}" font-weight="900" font-family="'Microsoft YaHei','PingFang SC',sans-serif" fill="url(#artGrad)" stroke="${isDarkTheme ? '#fef3c7' : '#ffffff'}" stroke-width="2" transform="rotate(${rot} ${x} ${y})" filter="url(#glow)">${ch}</text>`;
    })
    .join('');

  const artTitleUrl = encodeSvgAsDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 780 210">
      <defs>
        <linearGradient id="artGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${p.primary}"/>
          <stop offset="55%" stop-color="${hi}"/>
          <stop offset="100%" stop-color="${isDarkTheme ? '#fde68a' : p.secondary}"/>
        </linearGradient>
        <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="6" stdDeviation="6" flood-color="${p.accent}" flood-opacity="0.45"/>
        </filter>
      </defs>
      ${charSvg}
      <path d="M 40 176 Q 380 156 720 184" stroke="${p.primary}" stroke-width="4" stroke-linecap="round" fill="none" opacity="0.75"/>
    </svg>
  `);

  const coverBgUrl = encodeSvgAsDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
      <defs>
        <linearGradient id="cb" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${isDarkTheme ? '#090d14' : '#e0f2fe'}"/>
          <stop offset="52%" stop-color="${isDarkTheme ? '#111827' : '#f8fafc'}"/>
          <stop offset="100%" stop-color="${isDarkTheme ? '#451a03' : '#bae6fd'}"/>
        </linearGradient>
        <radialGradient id="cGlow" cx="78%" cy="42%" r="48%">
          <stop offset="0%" stop-color="${hi}" stop-opacity="0.58"/>
          <stop offset="100%" stop-color="${hi}" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="1280" height="720" fill="url(#cb)"/>
      <rect width="1280" height="720" fill="url(#cGlow)"/>
      <path d="M 760 0 Q 670 360 720 720" stroke="${p.primary}" stroke-width="14" fill="none" opacity="0.55"/>
      <circle cx="960" cy="360" r="220" stroke="${p.primary}" stroke-width="2" stroke-dasharray="10 8" fill="none" opacity="0.35"/>
      <circle cx="960" cy="360" r="145" stroke="${hi}" stroke-width="3" fill="none" opacity="0.4"/>
      <polygon points="860,540 960,340 1070,540" fill="${p.primary}" opacity="0.22"/>
    </svg>
  `);

  const innerBgUrl = encodeSvgAsDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
      <defs>
        <radialGradient id="ib1" cx="15%" cy="18%" r="45%">
          <stop offset="0%" stop-color="${p.primary}" stop-opacity="${isDarkTheme ? '0.14' : '0.12'}"/>
          <stop offset="100%" stop-color="${p.background}" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="ib2" cx="88%" cy="88%" r="45%">
          <stop offset="0%" stop-color="${p.accent}" stop-opacity="${isDarkTheme ? '0.16' : '0.1'}"/>
          <stop offset="100%" stop-color="${p.background}" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="1280" height="720" fill="${p.background}"/>
      <rect width="1280" height="720" fill="url(#ib1)"/>
      <rect width="1280" height="720" fill="url(#ib2)"/>
      <circle cx="1180" cy="640" r="180" stroke="${p.border}" stroke-width="1" fill="none" opacity="0.28"/>
    </svg>
  `);

  const cardFrameUrl = encodeSvgAsDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 400" preserveAspectRatio="none">
      <polygon points="18,4 542,4 556,18 556,382 542,396 18,396 4,382 4,18" fill="${cardBgFill}" stroke="${p.primary}" stroke-width="2.5" stroke-opacity="0.72"/>
      <polygon points="24,10 536,10 550,24 550,376 536,390 24,390 10,376 10,24" fill="none" stroke="${p.border}" stroke-width="1" stroke-opacity="0.45"/>
      <polyline points="4,46 4,18 18,4 64,4" fill="none" stroke="${hi}" stroke-width="4.5"/>
      <polyline points="496,396 542,396 556,382 556,354" fill="none" stroke="${hi}" stroke-width="4.5"/>
    </svg>
  `);

  const titleRibbonUrl = encodeSvgAsDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 76" preserveAspectRatio="none">
      <defs>
        <linearGradient id="rib" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="${p.primary}"/>
          <stop offset="70%" stop-color="${hi}"/>
          <stop offset="100%" stop-color="${p.primary}" stop-opacity="0.15"/>
        </linearGradient>
      </defs>
      <polygon points="14,6 600,6 632,38 600,70 14,70 4,38" fill="url(#rib)" fill-opacity="0.22" stroke="${p.primary}" stroke-width="2"/>
      <polygon points="22,12 180,12 166,64 22,64 10,38" fill="${p.primary}" opacity="0.28"/>
    </svg>
  `);

  const metricPillUrl = encodeSvgAsDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 72" preserveAspectRatio="none">
      <polygon points="16,4 404,4 416,36 404,68 16,68 4,36" fill="${cardBgFill}" stroke="${p.primary}" stroke-width="2.2"/>
      <polygon points="16,4 128,4 114,68 16,68 4,36" fill="${p.primary}" opacity="0.25"/>
    </svg>
  `);

  const bottomStageUrl = encodeSvgAsDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 128" preserveAspectRatio="none">
      <defs>
        <linearGradient id="bs" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="${p.primary}" stop-opacity="0"/>
          <stop offset="50%" stop-color="${hi}" stop-opacity="0.85"/>
          <stop offset="100%" stop-color="${p.primary}" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <ellipse cx="560" cy="84" rx="520" ry="34" fill="${p.primary}" opacity="${isDarkTheme ? '0.2' : '0.12'}" stroke="url(#bs)" stroke-width="3"/>
      <ellipse cx="560" cy="78" rx="420" ry="20" fill="none" stroke="${hi}" stroke-width="1.5" opacity="0.55"/>
    </svg>
  `);

  const makeAsset = (
    key: AssetKitSlotKey,
    url: string,
    width: number,
    height: number
  ): SlicedKitAsset => ({
    key,
    label: KIT_ASSET_LABELS[key],
    url,
    width,
    height,
    mattingMode: 'none',
    updatedAt: now,
  });

  return {
    visualDirection: direction,
    status: 'ready',
    assets: {
      art_title: makeAsset('art_title', artTitleUrl, 780, 210),
      cover_bg: makeAsset('cover_bg', coverBgUrl, 1280, 720),
      inner_bg: makeAsset('inner_bg', innerBgUrl, 1280, 720),
      card_frame: makeAsset('card_frame', cardFrameUrl, 560, 400),
      title_ribbon: makeAsset('title_ribbon', titleRibbonUrl, 640, 76),
      metric_pill: makeAsset('metric_pill', metricPillUrl, 420, 72),
      bottom_stage: makeAsset('bottom_stage', bottomStageUrl, 1120, 128),
    },
  };
}

/**
 * 为内页确定性生成国赛顶部章节导航栏元素（顶部 y: 0..54），支持当前章节精准高亮
 */
export function buildTopChapterNavElements(
  chapters: string[],
  activeChapter: string | undefined,
  theme: ThemeConfig,
  slideIdPrefix: string
): SlideElement[] {
  const cleanChapters = (chapters || []).map((c) => c.trim()).filter(Boolean).slice(0, 7);
  if (cleanChapters.length === 0) return [];

  const isDark =
    parseInt(theme.colors.background.replace('#', '').slice(0, 2), 16) < 90;

  const activeIdx = Math.max(
    0,
    cleanChapters.findIndex(
      (c) =>
        activeChapter &&
        (c === activeChapter || c.includes(activeChapter) || activeChapter.includes(c))
    )
  );
  const activeTitle = cleanChapters[activeIdx];

  const barBg: ShapeElement = {
    id: `${slideIdPrefix}_nav_bar`,
    type: 'shape',
    name: '顶部导航底条',
    x: 0,
    y: 0,
    width: 1280,
    height: 52,
    rotation: 0,
    zIndex: 8,
    opacity: 0.94,
    locked: true,
    hidden: false,
    shapeKind: 'rect',
    fillColor: isDark ? '#0f1623' : '#ffffff',
    strokeColor: theme.colors.border,
    strokeWidth: 1,
    cornerRadius: 0,
  };

  const accentLine: ShapeElement = {
    id: `${slideIdPrefix}_nav_line`,
    type: 'shape',
    name: '导航分隔细线',
    x: 0,
    y: 51,
    width: 1280,
    height: 2,
    rotation: 0,
    zIndex: 10,
    opacity: 0.85,
    locked: true,
    hidden: false,
    shapeKind: 'rect',
    fillColor: theme.colors.primary,
    strokeColor: 'transparent',
    strokeWidth: 0,
  };

  const leftActiveBadge: TextElement = {
    id: `${slideIdPrefix}_nav_curr`,
    type: 'text',
    name: '当前章节标识',
    x: 36,
    y: 8,
    width: 240,
    height: 36,
    rotation: 0,
    zIndex: 42,
    opacity: 1,
    locked: false,
    hidden: false,
    content: plainTextToTipTapDoc(activeTitle),
    plainTextFallback: activeTitle,
    textStyle: {
      fontFamily: theme.typography.headingFont,
      fontSize: 18,
      fontWeight: 'bold',
      color: isDark ? '#090d14' : '#ffffff',
      lineHeight: 1.2,
      textAlign: 'center',
      verticalAlign: 'middle',
      padding: { top: 4, right: 12, bottom: 4, left: 12 },
      autoFit: 'shrink_text',
    },
    fillColor: theme.colors.primary,
    cornerRadius: 6,
  };

  const rightAreaStart = 310;
  const rightAreaWidth = 934;
  const slotW = Math.floor(rightAreaWidth / cleanChapters.length);

  const navItems: SlideElement[] = cleanChapters.flatMap((label, idx) => {
    const isAct = idx === activeIdx;
    const tx = rightAreaStart + idx * slotW;
    const itemEls: SlideElement[] = [];

    if (isAct) {
      itemEls.push({
        id: `${slideIdPrefix}_nav_pill_${idx}`,
        type: 'shape',
        name: `激活章节高亮 ${label}`,
        x: tx + 6,
        y: 8,
        width: Math.max(72, slotW - 12),
        height: 36,
        rotation: 0,
        zIndex: 12,
        opacity: 0.2,
        locked: false,
        hidden: false,
        shapeKind: 'rounded_rect',
        fillColor: theme.colors.primary,
        strokeColor: theme.colors.primary,
        strokeWidth: 1,
        cornerRadius: 6,
      });
    }

    itemEls.push({
      id: `${slideIdPrefix}_nav_item_${idx}`,
      type: 'text',
      name: `导航项-${label}`,
      x: tx + 6,
      y: 8,
      width: Math.max(72, slotW - 12),
      height: 36,
      rotation: 0,
      zIndex: 43,
      opacity: 1,
      locked: false,
      hidden: false,
      content: plainTextToTipTapDoc(label),
      plainTextFallback: label,
      textStyle: {
        fontFamily: theme.typography.bodyFont,
        fontSize: 13,
        fontWeight: isAct ? 'bold' : 'medium',
        color: isAct ? theme.colors.primary : theme.colors.textSecondary,
        lineHeight: 1.2,
        textAlign: 'center',
        verticalAlign: 'middle',
        padding: { top: 2, right: 4, bottom: 2, left: 4 },
        autoFit: 'shrink_text',
      },
    });
    return itemEls;
  });

  return [barBg, accentLine, leftActiveBadge, ...navItems];
}

/**
 * 将 assetKit 中已就绪的透明抠图/底图自动同步到所有绑定了 assetKitKey 的页面背景与元素上
 */
export function syncAssetKitIntoSlides(slides: Slide[], assetKit: DeckAssetKit): Slide[] {
  const assets = assetKit.assets;
  return slides.map((slide) => {
    let changed = false;
    let nextBg = slide.background;
    if (nextBg.imageSlot?.assetKitKey) {
      const kitItem = assets[nextBg.imageSlot.assetKitKey];
      if (kitItem && nextBg.imageSlot.imageUrl !== kitItem.url) {
        changed = true;
        nextBg = {
          ...nextBg,
          type: 'image',
          imageSlot: {
            ...nextBg.imageSlot,
            sourceMode: 'ai_generated',
            generationStatus: 'completed',
            progress: 100,
            imageUrl: kitItem.url,
            candidates: [
              {
                id: `kit_${kitItem.key}_${Date.now()}`,
                url: kitItem.url,
                promptUsed: nextBg.imageSlot.placeholderMeta.prompt,
                width: kitItem.width,
                height: kitItem.height,
                createdAt: kitItem.updatedAt,
              },
            ],
          },
        };
      }
    }

    const nextElements = slide.elements.map((el) => {
      if (el.type !== 'image' || !el.assetKitKey) return el;
      const kitItem = assets[el.assetKitKey];
      if (!kitItem || el.imageUrl === kitItem.url) return el;
      changed = true;
      const updated: ImageElement = {
        ...el,
        sourceMode: 'ai_generated',
        generationStatus: 'completed',
        progress: 100,
        imageUrl: kitItem.url,
        crop: {
          ...el.crop,
          objectFit: el.assetKitKey === 'art_title' ? 'contain' : 'fill',
        },
        candidates: [
          {
            id: `kit_${kitItem.key}_${Date.now()}`,
            url: kitItem.url,
            promptUsed: el.placeholderMeta.prompt,
            width: kitItem.width,
            height: kitItem.height,
            createdAt: kitItem.updatedAt,
          },
        ],
      };
      return updated;
    });

    return changed ? { ...slide, background: nextBg, elements: nextElements } : slide;
  });
}
