import type { DeckVisualDirection, PlaceholderRole } from './deck';

export type SlideRoleType =
  | 'cover'
  | 'agenda'
  | 'section'
  | 'content'
  | 'data'
  | 'comparison'
  | 'timeline'
  | 'summary'
  | 'ending';

export interface OutlineVisualHint {
  role: PlaceholderRole;
  description: string;
  suggestedDataBinding?: string;
}

export interface SlideOutlineItem {
  id: string;
  order: number;
  roleType: SlideRoleType;
  chapterLabel?: string;
  title: string;
  subtitle?: string;
  /** 面向用户的本页作用、具体材料干货与视觉呈现构想的完整详述，作为单框编辑与 Stage 2 生成的首要依据 */
  pageBrief?: string;
  keyTakeaway: string;
  bullets: string[];
  boundChunkIds: string[];
  visualHints: OutlineVisualHint[];
  speakerNotes?: string;
  presentationStrategy?: string;
  templateSlideNumber?: number;
  templateLayoutNote?: string;
}

export interface DeckOutline {
  id: string;
  deckTitle: string;
  narrativeArcSummary: string;
  visualDirection?: DeckVisualDirection;
  slides: SlideOutlineItem[];
  confirmedAt?: string;
}
