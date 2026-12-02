import type { SlideRoleType } from './outline';
import type { DesignMode } from './project';

export interface WireframeBlock {
  kind:
    | 'banner'
    | 'card'
    | 'divider'
    | 'badge'
    | 'title'
    | 'subtitle'
    | 'body'
    | 'visual_zone'
    | 'chart'
    | 'table';
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: string;
  stroke?: string;
  fontSize?: number;
  fontColor?: string;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  maxChars?: number;
}

export interface SlideWireframeBlueprint {
  slideNumber: number;
  bgColor?: string;
  blocks: WireframeBlock[];
}

export interface MasterChromeDNA {
  headerTitleZone?: {
    x: number;
    y: number;
    w: number;
    h: number;
    fontSize?: number;
    fontColor?: string;
  };
  headerDivider?: {
    x: number;
    y: number;
    w: number;
    h: number;
    color?: string;
  };
  footerBar?: {
    x: number;
    y: number;
    w: number;
    h: number;
    fill?: string;
  };
  accentSummary?: string;
}

export interface GordenSkillLayoutBlueprint {
  slideNumber: number;
  role: string;
  layout: string;
  useFor: string;
  structureHint: string;
  wireframe?: SlideWireframeBlueprint;
}

export interface GordenSkillStyleRef {
  slug: string;
  name: string;
  introSummary: string;
  visualElements: string;
  designPhilosophy?: string;
  editingRules: string[];
  typeScale: Array<{ level: number; sizePt: number }>;
  masterChrome?: MasterChromeDNA;
  layoutCatalog: GordenSkillLayoutBlueprint[];
  previewUrl?: string;
}

export interface LearnedStyleProfile {
  aestheticName: string;
  moodKeywords: string[];
  paletteRule: string;
  cardChromeStyle: string;
  svgMotifStyle: string;
  imageArtDirection: string;
  typographyStyle: string;
  layoutRhythm?: string;
  extractedByVision?: boolean;
}

export interface ThemeConfig {
  id: string;
  name: string;
  description: string;
  isCustomTemplate?: boolean;
  /** 模板参考截图（压缩后的 data:image/jpeg;base64,...），直接发给多模态 LLM 视觉学习风格 */
  referenceImages?: string[];
  skillReference?: GordenSkillStyleRef;
  styleProfile?: LearnedStyleProfile;
  colors: {
    primary: string;
    secondary: string;
    accent: string;
    background: string;
    surface: string;
    textPrimary: string;
    textSecondary: string;
    border: string;
  };
  typography: {
    headingFont: string;
    bodyFont: string;
    titleSizePx: number;
    headingSizePx: number;
    bodySizePx: number;
  };
  visualStyle: {
    presetId: string;
    stylePromptSuffix: string;
    defaultCornerRadius: number;
  };
}

export interface TipTapDocJSON {
  type: 'doc';
  content: Array<Record<string, unknown>>;
}

export interface BaseElement {
  id: string;
  type: 'text' | 'shape' | 'image' | 'table' | 'chart' | 'svg';
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  zIndex: number;
  opacity: number;
  locked: boolean;
  hidden: boolean;
  groupId?: string;
}

export interface TextElement extends BaseElement {
  type: 'text';
  content: TipTapDocJSON;
  plainTextFallback: string;
  textStyle: {
    fontFamily: string;
    fontSize: number;
    fontWeight?: 'normal' | 'medium' | 'semibold' | 'bold';
    color: string;
    lineHeight: number;
    letterSpacing?: number;
    textAlign: 'left' | 'center' | 'right' | 'justify';
    verticalAlign: 'top' | 'middle' | 'bottom';
    padding: { top: number; right: number; bottom: number; left: number };
    autoFit: 'none' | 'shrink_text' | 'expand_box';
  };
  fillColor?: string;
  borderColor?: string;
  borderWidth?: number;
  cornerRadius?: number;
  shadow?: 'none' | 'sm' | 'md';
}

export interface ShapeElement extends BaseElement {
  type: 'shape';
  shapeKind: 'rect' | 'rounded_rect' | 'ellipse' | 'line' | 'arrow' | 'triangle';
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  cornerRadius?: number;
  dashed?: boolean;
  shadow?: 'none' | 'sm' | 'md';
}

export type PlaceholderRole =
  | 'background'
  | 'illustration'
  | 'data_visual'
  | 'photo'
  | 'diagram'
  | 'art_title'
  | 'ui_asset';

export type AssetKitSlotKey =
  | 'art_title'
  | 'cover_bg'
  | 'inner_bg'
  | 'card_frame'
  | 'title_ribbon'
  | 'metric_pill'
  | 'bottom_stage';

export type AssetMattingMode = 'auto' | 'black_glow' | 'flood_light' | 'none';

export interface DeckVisualDirection {
  artTitleText: string;
  artTitlePlacement: 'top-left' | 'left-center' | 'center';
  competitionBadge?: string;
  endingSlogan: string;
  chapterNav: string[];
  isDarkTheme: boolean;
  palette: ThemeConfig['colors'] & { highlight?: string };
  materialTextureDesc: string;
  coverBgPrompt: string;
  innerBgPrompt: string;
  artTitlePrompt: string;
  uiKitPrompt: string;
}

export interface SlicedKitAsset {
  key: AssetKitSlotKey;
  label: string;
  url: string;
  width: number;
  height: number;
  mattingMode: AssetMattingMode;
  updatedAt: string;
}

export interface DeckAssetKit {
  visualDirection: DeckVisualDirection;
  status: 'idle' | 'generating' | 'ready' | 'partial' | 'error';
  errorMessage?: string;
  rawSheets?: {
    artTitle?: string;
    uiSheet?: string;
  };
  assets: Partial<Record<AssetKitSlotKey, SlicedKitAsset>>;
}

export type ImageGenerationStatus =
  | 'idle'
  | 'queued'
  | 'generating'
  | 'completed'
  | 'failed';

export interface ImageCandidate {
  id: string;
  url: string;
  promptUsed: string;
  seed?: number;
  width: number;
  height: number;
  createdAt: string;
}

export interface PlaceholderMeta {
  role: PlaceholderRole;
  prompt: string;
  styleHint: string;
  boundDataContext: string[];
  boundChunkIds: string[];
  aspectRatioLabel: string;
  isStale?: boolean;
}

export interface ImageSlotPayload {
  sourceMode: 'placeholder' | 'ai_generated' | 'uploaded';
  placeholderMeta: PlaceholderMeta;
  assetKitKey?: AssetKitSlotKey;
  generationStatus: ImageGenerationStatus;
  progress?: number;
  errorMessage?: string;
  candidates: ImageCandidate[];
  activeCandidateId?: string;
  imageUrl?: string;
  crop: {
    objectFit: 'cover' | 'contain' | 'fill';
    focalPointX: number;
    focalPointY: number;
    scale: number;
  };
  cornerRadius: number;
  overlay: {
    enabled: boolean;
    color: string;
    opacity: number;
    blurPx?: number;
  };
}

export interface ImageElement extends BaseElement, ImageSlotPayload {
  type: 'image';
}

export interface TableElement extends BaseElement {
  type: 'table';
  rows: Array<{
    cells: Array<{
      text: string;
      isHeader?: boolean;
      fillColor?: string;
      textColor?: string;
      align?: 'left' | 'center' | 'right';
    }>;
  }>;
  borderColor: string;
  headerFillColor: string;
}

export interface ChartElement extends BaseElement {
  type: 'chart';
  chartKind: 'bar' | 'line' | 'pie' | 'donut';
  title?: string;
  labels: string[];
  series: Array<{
    name: string;
    data: number[];
    color?: string;
  }>;
  showLegend: boolean;
  fallbackPlaceholderMeta?: PlaceholderMeta;
}

export interface SvgElement extends BaseElement {
  type: 'svg';
  svgCode: string;
  caption?: string;
}

export type SlideElement =
  | TextElement
  | ShapeElement
  | ImageElement
  | TableElement
  | ChartElement
  | SvgElement;

export interface SlideBackground {
  type: 'solid' | 'gradient' | 'image_placeholder' | 'image';
  solidColor?: string;
  gradientCss?: string;
  imageSlot?: ImageSlotPayload;
}

export interface Slide {
  id: string;
  outlineId: string;
  order: number;
  roleType: SlideRoleType;
  title: string;
  background: SlideBackground;
  elements: SlideElement[];
  speakerNotes: string;
  layoutDirtyForImageGen?: boolean;
}

export interface PresentationDeck {
  id: string;
  title: string;
  logicalWidth: 1280;
  logicalHeight: 720;
  designMode?: DesignMode;
  theme: ThemeConfig;
  assetKit?: DeckAssetKit;
  slides: Slide[];
}
