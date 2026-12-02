import { create } from 'zustand';
import { THEME_TEMPLATES } from '@/mocks/templates';
import type { DeckVisualDirection, ThemeConfig } from '@/types/deck';
import type { DeckOutline, SlideOutlineItem } from '@/types/outline';
import type { DesignMode, GenerationPreferences, MaterialSource, WorkflowStage } from '@/types/project';

interface ProjectState {
  projectId: string;
  title: string;
  stage: WorkflowStage;
  unlockedMaxStageIndex: number;
  templateId: string;
  customThemes: ThemeConfig[];
  materials: MaterialSource[];
  preferences: GenerationPreferences;
  outline: DeckOutline | null;
  dirtySlideIds: string[];
  outlineStreaming: boolean;
  layoutStreaming: boolean;

  setTitle: (title: string) => void;
  setStage: (stage: WorkflowStage) => void;
  unlockStage: (stage: WorkflowStage) => void;
  setTemplateId: (templateId: string) => void;
  upsertCustomTheme: (theme: ThemeConfig, selectImmediately?: boolean) => void;
  updatePreferences: (patch: Partial<GenerationPreferences>) => void;
  setDesignMode: (mode: DesignMode) => void;
  addMaterialSource: (source: MaterialSource) => void;
  updateMaterialSource: (id: string, patch: Partial<MaterialSource>) => void;
  removeMaterialSource: (id: string) => void;
  toggleChunkSelected: (sourceId: string, chunkId: string) => void;
  setOutline: (outline: DeckOutline | null) => void;
  setOutlineVisualDirection: (vd: DeckVisualDirection) => void;
  upsertStreamedOutlineSlide: (deckTitle: string, summary: string, slide: SlideOutlineItem) => void;
  updateOutlineSlide: (slideId: string, patch: Partial<SlideOutlineItem>) => void;
  addOutlineSlide: (slide: SlideOutlineItem, afterSlideId?: string) => void;
  deleteOutlineSlide: (slideId: string) => void;
  reorderOutlineSlides: (orderedIds: string[]) => void;
  setOutlineStreaming: (streaming: boolean) => void;
  setLayoutStreaming: (streaming: boolean) => void;
  markSlideDirty: (slideId: string) => void;
  clearDirtySlides: () => void;
}

const STAGE_ORDER: WorkflowStage[] = ['input', 'outline', 'layout_edit', 'visual_gen'];

let activeOutlineAbortController: AbortController | null = null;

export function startOutlineAbortController(): AbortController {
  activeOutlineAbortController?.abort();
  const ctrl = new AbortController();
  activeOutlineAbortController = ctrl;
  return ctrl;
}

export function abortActiveOutlineGeneration(): void {
  activeOutlineAbortController?.abort();
  activeOutlineAbortController = null;
}

export function getStageIndex(stage: WorkflowStage): number {
  return STAGE_ORDER.indexOf(stage);
}

export function resolveThemeById(
  templateId: string,
  customThemes: ThemeConfig[] = []
): ThemeConfig {
  return (
    customThemes.find((t) => t.id === templateId) ??
    THEME_TEMPLATES.find((t) => t.id === templateId) ??
    THEME_TEMPLATES[0]
  );
}

export const useProjectStore = create<ProjectState>((set) => ({
  projectId: 'proj_ppter_01',
  title: '未命名智能演示文稿',
  stage: 'input',
  unlockedMaxStageIndex: 0,
  templateId: 'zinc-minimal',
  customThemes: [],
  materials: [],
  preferences: {
    prompt: '',
    targetPageCount: 8,
    audience: '评审专家 / 企业管理层与决策者',
    tone: 'professional',
    density: 'balanced',
    language: 'zh-CN',
    designMode: 'competition-kit',
  },
  outline: null,
  dirtySlideIds: [],
  outlineStreaming: false,
  layoutStreaming: false,

  setTitle: (title) => set({ title }),

  setStage: (stage) =>
    set((s) => ({
      stage,
      unlockedMaxStageIndex: Math.max(s.unlockedMaxStageIndex, getStageIndex(stage)),
    })),

  unlockStage: (stage) =>
    set((s) => ({
      unlockedMaxStageIndex: Math.max(s.unlockedMaxStageIndex, getStageIndex(stage)),
    })),

  setTemplateId: (templateId) => set({ templateId }),

  upsertCustomTheme: (theme, selectImmediately = false) =>
    set((s) => {
      const exists = s.customThemes.some((t) => t.id === theme.id);
      const customThemes = exists
        ? s.customThemes.map((t) => (t.id === theme.id ? theme : t))
        : [...s.customThemes, theme];
      return {
        customThemes,
        ...(selectImmediately ? { templateId: theme.id } : {}),
      };
    }),

  updatePreferences: (patch) =>
    set((s) => ({ preferences: { ...s.preferences, ...patch } })),

  setDesignMode: (designMode) =>
    set((s) => ({ preferences: { ...s.preferences, designMode } })),

  addMaterialSource: (source) =>
    set((s) => ({ materials: [...s.materials, source] })),

  updateMaterialSource: (id, patch) =>
    set((s) => ({
      materials: s.materials.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    })),

  removeMaterialSource: (id) =>
    set((s) => ({
      materials: s.materials.filter((m) => m.id !== id),
    })),

  toggleChunkSelected: (sourceId, chunkId) =>
    set((s) => ({
      materials: s.materials.map((m) => {
        if (m.id !== sourceId) return m;
        return {
          ...m,
          chunks: m.chunks.map((c) => (c.id === chunkId ? { ...c, selected: !c.selected } : c)),
        };
      }),
    })),

  setOutline: (outline) => set({ outline }),

  setOutlineVisualDirection: (vd) =>
    set((s) => {
      const base: DeckOutline = s.outline ?? {
        id: `outline_${Date.now()}`,
        deckTitle: s.title,
        narrativeArcSummary: '',
        slides: [],
      };
      return {
        outline: {
          ...base,
          visualDirection: vd,
        },
      };
    }),

  upsertStreamedOutlineSlide: (deckTitle, summary, slide) =>
    set((s) => {
      const base: DeckOutline = s.outline ?? {
        id: `outline_${Date.now()}`,
        deckTitle,
        narrativeArcSummary: summary,
        slides: [],
      };
      const idx = base.slides.findIndex((item) => item.id === slide.id);
      const nextSlides = [...base.slides];
      if (idx >= 0) {
        nextSlides[idx] = slide;
      } else {
        nextSlides.push(slide);
        nextSlides.sort((a, b) => a.order - b.order);
      }
      return {
        outline: {
          ...base,
          deckTitle: deckTitle || base.deckTitle,
          narrativeArcSummary: summary || base.narrativeArcSummary,
          slides: nextSlides,
        },
      };
    }),

  updateOutlineSlide: (slideId, patch) =>
    set((s) => {
      if (!s.outline) return s;
      return {
        outline: {
          ...s.outline,
          slides: s.outline.slides.map((sl) => (sl.id === slideId ? { ...sl, ...patch } : sl)),
        },
        dirtySlideIds: s.dirtySlideIds.includes(slideId)
          ? s.dirtySlideIds
          : [...s.dirtySlideIds, slideId],
      };
    }),

  addOutlineSlide: (slide, afterSlideId) =>
    set((s) => {
      if (!s.outline) return s;
      const slides = [...s.outline.slides];
      const idx = afterSlideId ? slides.findIndex((sl) => sl.id === afterSlideId) : -1;
      if (idx >= 0) {
        slides.splice(idx + 1, 0, slide);
      } else {
        slides.push(slide);
      }
      slides.forEach((sl, i) => {
        sl.order = i;
      });
      return { outline: { ...s.outline, slides } };
    }),

  deleteOutlineSlide: (slideId) =>
    set((s) => {
      if (!s.outline || s.outline.slides.length <= 1) return s;
      const slides = s.outline.slides
        .filter((sl) => sl.id !== slideId)
        .map((sl, i) => ({ ...sl, order: i }));
      return { outline: { ...s.outline, slides } };
    }),

  reorderOutlineSlides: (orderedIds) =>
    set((s) => {
      if (!s.outline) return s;
      const map = new Map(s.outline.slides.map((sl) => [sl.id, sl]));
      const next: SlideOutlineItem[] = [];
      orderedIds.forEach((id, i) => {
        const item = map.get(id);
        if (item) next.push({ ...item, order: i });
      });
      return { outline: { ...s.outline, slides: next } };
    }),

  setOutlineStreaming: (outlineStreaming) => set({ outlineStreaming }),
  setLayoutStreaming: (layoutStreaming) => set({ layoutStreaming }),

  markSlideDirty: (slideId) =>
    set((s) => ({
      dirtySlideIds: s.dirtySlideIds.includes(slideId)
        ? s.dirtySlideIds
        : [...s.dirtySlideIds, slideId],
    })),

  clearDirtySlides: () => set({ dirtySlideIds: [] }),
}));
