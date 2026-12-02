import { create } from 'zustand';
import { applyPatches, enablePatches, produceWithPatches, type Draft } from 'immer';

enablePatches();
import type {
  AssetKitSlotKey,
  ChartElement,
  DeckAssetKit,
  ImageCandidate,
  ImageElement,
  ImageGenerationStatus,
  ImageSlotPayload,
  PlaceholderMeta,
  PresentationDeck,
  Slide,
  SlideBackground,
  SlideElement,
  SlicedKitAsset,
  ThemeConfig,
} from '@/types/deck';
import { syncAssetKitIntoSlides } from '@/services/asset-kit-service';
import { computeAspectRatioLabel } from '@/engine/geometry';
import { useHistoryStore } from './history.store';

interface DeckState {
  deck: PresentationDeck | null;
  lastSavedAt: string | null;
  setDeck: (deck: PresentationDeck | null, clearHistory?: boolean) => void;
  upsertStreamedSlide: (slide: Slide) => void;
  mutateDeck: (label: string, recipe: (draft: Draft<PresentationDeck>) => void, recordHistory?: boolean) => void;
  undo: () => void;
  redo: () => void;
  updateElement: (slideId: string, elementId: string, updater: (el: Draft<SlideElement>) => void, label?: string) => void;
  batchUpdateElements: (slideId: string, updates: Array<{ id: string; patch: Partial<SlideElement> }>, label?: string) => void;
  addElement: (slideId: string, element: SlideElement) => void;
  deleteElements: (slideId: string, elementIds: string[]) => void;
  duplicateElements: (slideId: string, elementIds: string[]) => string[];
  reorderElementZIndex: (slideId: string, elementId: string, direction: 'front' | 'back' | 'forward' | 'backward') => void;
  groupElements: (slideId: string, elementIds: string[]) => void;
  ungroupElements: (slideId: string, elementIds: string[]) => void;
  updateSlideBackground: (slideId: string, updater: (bg: Draft<SlideBackground>) => void) => void;
  updateSlideSpeakerNotes: (slideId: string, notes: string) => void;
  addSlide: (slide: Slide, afterSlideId?: string) => void;
  duplicateSlide: (slideId: string) => string | null;
  deleteSlide: (slideId: string) => string | null;
  reorderSlides: (orderedSlideIds: string[]) => void;
  replaceSlide: (slideId: string, nextSlide: Slide, label?: string) => void;
  applyThemeToDeck: (theme: ThemeConfig) => void;
  setAssetKit: (assetKit: DeckAssetKit) => void;
  upsertKitAsset: (
    key: AssetKitSlotKey,
    asset: SlicedKitAsset,
    rawSheets?: { artTitle?: string; uiSheet?: string }
  ) => void;
  setSlotImageStatus: (
    slideId: string,
    target: 'background' | string,
    status: ImageGenerationStatus,
    progress?: number,
    errorMessage?: string
  ) => void;
  completeSlotImage: (
    slideId: string,
    target: 'background' | string,
    candidates: ImageCandidate[]
  ) => void;
  setActiveCandidate: (slideId: string, target: 'background' | string, candidateId: string) => void;
  toggleChartAndDataVisual: (slideId: string, elementId: string) => void;
}

export const useDeckStore = create<DeckState>((set, get) => ({
  deck: null,
  lastSavedAt: null,

  setDeck: (deck, clearHistory = true) => {
    if (clearHistory) {
      useHistoryStore.getState().clear();
    }
    set({ deck, lastSavedAt: new Date().toISOString() });
  },

  upsertStreamedSlide: (slide) => {
    set((state) => {
      if (!state.deck) return state;
      const idx = state.deck.slides.findIndex((s) => s.id === slide.id);
      const nextSlides = [...state.deck.slides];
      if (idx >= 0) {
        nextSlides[idx] = slide;
      } else {
        nextSlides.push(slide);
        nextSlides.sort((a, b) => a.order - b.order);
      }
      return {
        deck: { ...state.deck, slides: nextSlides },
        lastSavedAt: new Date().toISOString(),
      };
    });
  },

  mutateDeck: (label, recipe, recordHistory = true) => {
    const current = get().deck;
    if (!current) return;
    const [nextDeck, patches, inversePatches] = produceWithPatches(current, recipe);
    if (patches.length === 0) return;
    if (recordHistory) {
      useHistoryStore.getState().record({ label, patches, inversePatches });
    }
    set({ deck: nextDeck, lastSavedAt: new Date().toISOString() });
  },

  undo: () => {
    const current = get().deck;
    if (!current) return;
    const entry = useHistoryStore.getState().popUndo();
    if (!entry) return;
    const prevDeck = applyPatches(current, entry.inversePatches);
    set({ deck: prevDeck, lastSavedAt: new Date().toISOString() });
  },

  redo: () => {
    const current = get().deck;
    if (!current) return;
    const entry = useHistoryStore.getState().popRedo();
    if (!entry) return;
    const nextDeck = applyPatches(current, entry.patches);
    set({ deck: nextDeck, lastSavedAt: new Date().toISOString() });
  },

  updateElement: (slideId, elementId, updater, label = 'update-element') => {
    get().mutateDeck(label, (draft) => {
      const slide = draft.slides.find((s) => s.id === slideId);
      if (!slide) return;
      const el = slide.elements.find((e) => e.id === elementId);
      if (!el) return;
      const prevW = el.width;
      const prevH = el.height;
      updater(el);
      if (el.type === 'image' && (el.width !== prevW || el.height !== prevH)) {
        el.placeholderMeta.aspectRatioLabel = computeAspectRatioLabel(el.width, el.height);
        if (el.sourceMode === 'ai_generated') {
          el.placeholderMeta.isStale = true;
        }
      }
    });
  },


  batchUpdateElements: (slideId, updates, label = 'batch-update-elements') => {
    get().mutateDeck(label, (draft) => {
      const slide = draft.slides.find((s) => s.id === slideId);
      if (!slide) return;
      for (const { id, patch } of updates) {
        const el = slide.elements.find((e) => e.id === id);
        if (!el) continue;
        Object.assign(el, patch);
        if (el.type === 'image') {
          el.placeholderMeta.aspectRatioLabel = computeAspectRatioLabel(el.width, el.height);
        }
      }
    });
  },


  addElement: (slideId, element) => {
    get().mutateDeck('add-element', (draft) => {
      const slide = draft.slides.find((s) => s.id === slideId);
      if (!slide) return;
      const maxZ = slide.elements.reduce((m, e) => Math.max(m, e.zIndex), 10);
      element.zIndex = maxZ + 1;
      slide.elements.push(element);
    });
  },

  deleteElements: (slideId, elementIds) => {
    const idSet = new Set(elementIds);
    get().mutateDeck('delete-elements', (draft) => {
      const slide = draft.slides.find((s) => s.id === slideId);
      if (!slide) return;
      slide.elements = slide.elements.filter((e) => !idSet.has(e.id) || e.locked);
    });
  },

  duplicateElements: (slideId, elementIds) => {
    const createdIds: string[] = [];
    get().mutateDeck('duplicate-elements', (draft) => {
      const slide = draft.slides.find((s) => s.id === slideId);
      if (!slide) return;
      let maxZ = slide.elements.reduce((m, e) => Math.max(m, e.zIndex), 10);
      const idSet = new Set(elementIds);
      const targets = slide.elements.filter((e) => idSet.has(e.id));
      for (const src of targets) {
        const clone = JSON.parse(JSON.stringify(src)) as SlideElement;
        clone.id = `el_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        clone.name = `${clone.name} 副本`;
        clone.x = Math.min(1240 - clone.width, clone.x + 24);
        clone.y = Math.min(700 - clone.height, clone.y + 24);
        clone.locked = false;
        clone.zIndex = ++maxZ;
        slide.elements.push(clone);
        createdIds.push(clone.id);
      }
    });
    return createdIds;
  },

  reorderElementZIndex: (slideId, elementId, direction) => {
    get().mutateDeck('reorder-layer', (draft) => {
      const slide = draft.slides.find((s) => s.id === slideId);
      if (!slide) return;
      const sorted = [...slide.elements].sort((a, b) => a.zIndex - b.zIndex);
      const idx = sorted.findIndex((e) => e.id === elementId);
      if (idx < 0) return;
      const [item] = sorted.splice(idx, 1);
      if (direction === 'front') sorted.push(item);
      if (direction === 'back') sorted.unshift(item);
      if (direction === 'forward') sorted.splice(Math.min(sorted.length, idx + 1), 0, item);
      if (direction === 'backward') sorted.splice(Math.max(0, idx - 1), 0, item);
      sorted.forEach((el, i) => {
        const target = slide.elements.find((e) => e.id === el.id);
        if (target) target.zIndex = i + 1;
      });
    });
  },

  groupElements: (slideId, elementIds) => {
    if (elementIds.length < 2) return;
    const gid = `grp_${Date.now().toString(36)}`;
    const idSet = new Set(elementIds);
    get().mutateDeck('group-elements', (draft) => {
      const slide = draft.slides.find((s) => s.id === slideId);
      if (!slide) return;
      for (const el of slide.elements) {
        if (idSet.has(el.id)) el.groupId = gid;
      }
    });
  },


  ungroupElements: (slideId, elementIds) => {
    const idSet = new Set(elementIds);
    get().mutateDeck('ungroup-elements', (draft) => {
      const slide = draft.slides.find((s) => s.id === slideId);
      if (!slide) return;
      for (const el of slide.elements) {
        if (idSet.has(el.id)) el.groupId = undefined;
      }
    });
  },


  updateSlideBackground: (slideId, updater) => {
    get().mutateDeck('update-background', (draft) => {
      const slide = draft.slides.find((s) => s.id === slideId);
      if (!slide) return;
      updater(slide.background);
    });
  },

  updateSlideSpeakerNotes: (slideId, notes) => {
    get().mutateDeck('update-notes', (draft) => {
      const slide = draft.slides.find((s) => s.id === slideId);
      if (slide) slide.speakerNotes = notes;
    });
  },

  addSlide: (slide, afterSlideId) => {
    get().mutateDeck('add-slide', (draft) => {
      const idx = afterSlideId ? draft.slides.findIndex((s) => s.id === afterSlideId) : -1;
      if (idx >= 0) {
        draft.slides.splice(idx + 1, 0, slide);
      } else {
        draft.slides.push(slide);
      }
      draft.slides.forEach((s, i) => {
        s.order = i;
      });
    });
  },

  duplicateSlide: (slideId) => {
    let createdId: string | null = null;
    get().mutateDeck('duplicate-slide', (draft) => {
      const idx = draft.slides.findIndex((s) => s.id === slideId);
      if (idx < 0) return;
      const src = draft.slides[idx];
      const clone = JSON.parse(JSON.stringify(src)) as Slide;
      clone.id = `slide_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      clone.title = `${clone.title} (副本)`;
      clone.elements = clone.elements.map((e, i) => ({
        ...e,
        id: `el_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
      }));
      draft.slides.splice(idx + 1, 0, clone);
      draft.slides.forEach((s, i) => {
        s.order = i;
      });
      createdId = clone.id;
    });
    return createdId;
  },

  deleteSlide: (slideId) => {
    let fallbackId: string | null = null;
    get().mutateDeck('delete-slide', (draft) => {
      if (draft.slides.length <= 1) return;
      const idx = draft.slides.findIndex((s) => s.id === slideId);
      if (idx < 0) return;
      draft.slides.splice(idx, 1);
      draft.slides.forEach((s, i) => {
        s.order = i;
      });
      fallbackId = draft.slides[Math.min(idx, draft.slides.length - 1)]?.id ?? null;
    });
    return fallbackId;
  },

  reorderSlides: (orderedSlideIds) => {
    get().mutateDeck('reorder-slides', (draft) => {
      const map = new Map(draft.slides.map((s) => [s.id, s]));
      const next: Slide[] = [];
      orderedSlideIds.forEach((id, i) => {
        const s = map.get(id);
        if (s) {
          s.order = i;
          next.push(s);
        }
      });
      draft.slides = next;
    });
  },

  replaceSlide: (slideId, nextSlide, label = 'replace-slide') => {
    get().mutateDeck(label, (draft) => {
      const idx = draft.slides.findIndex((s) => s.id === slideId);
      if (idx >= 0) {
        draft.slides[idx] = nextSlide;
      }
    });
  },


  applyThemeToDeck: (theme) => {
    get().mutateDeck('apply-theme', (draft) => {
      const prevTheme = draft.theme;
      const isDarkBg = (() => {
        const clean = (theme.colors.background || '#ffffff').trim().replace('#', '');
        if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
        const r = parseInt(clean.slice(0, 2), 16);
        const g = parseInt(clean.slice(2, 4), 16);
        const b = parseInt(clean.slice(4, 6), 16);
        return 0.299 * r + 0.587 * g + 0.114 * b < 128;
      })();
      const targetCardFill = isDarkBg ? theme.colors.surface : '#ffffff';
      const targetCardBorder = isDarkBg ? theme.colors.border : '#e5e7eb';
      const prevSurfaceLower = prevTheme.colors.surface.toLowerCase();
      const prevAccentLower = prevTheme.colors.accent.toLowerCase();
      const prevPrimaryLower = prevTheme.colors.primary.toLowerCase();

      draft.theme = theme;
      for (const slide of draft.slides) {
        if (slide.background.type === 'solid') {
          slide.background.solidColor = theme.colors.background;
        }
        for (const el of slide.elements) {
          if (el.type === 'shape') {
            const fillLower = (el.fillColor || '').toLowerCase();
            const isThinAccent = el.width <= 6 || el.height <= 6;
            if (isThinAccent) {
              el.fillColor = theme.colors.accent;
            } else if (
              fillLower === '#ffffff' ||
              fillLower === prevSurfaceLower ||
              fillLower === prevTheme.colors.background.toLowerCase()
            ) {
              el.fillColor = targetCardFill;
              if (el.strokeWidth > 0) {
                el.strokeColor =
                  (el.strokeColor || '').toLowerCase() === prevAccentLower
                    ? theme.colors.accent
                    : targetCardBorder;
              }
            } else if (fillLower === prevPrimaryLower || fillLower === prevAccentLower) {
              el.fillColor = theme.colors.primary;
            }
          }
          if (el.type === 'text') {
            el.textStyle.fontFamily =
              el.textStyle.fontSize >= 28 ? theme.typography.headingFont : theme.typography.bodyFont;
            const currentColor = (el.textStyle.color || '').toLowerCase();
            const hasColoredFill =
              Boolean(el.fillColor && el.fillColor !== 'transparent') &&
              (el.fillColor || '').toLowerCase() !== '#ffffff' &&
              (el.fillColor || '').toLowerCase() !== prevSurfaceLower;
            if ((el.opacity ?? 1) <= 0.35) {
              el.textStyle.color = theme.colors.accent;
            } else if (
              slide.roleType !== 'cover' &&
              slide.roleType !== 'ending' &&
              !(currentColor === '#ffffff' && hasColoredFill)
            ) {
              el.textStyle.color =
                el.textStyle.fontSize >= 17 ? theme.colors.textPrimary : theme.colors.textSecondary;
              if (el.fillColor) {
                const textFillLower = el.fillColor.toLowerCase();
                if (
                  textFillLower === '#ffffff' ||
                  textFillLower === prevSurfaceLower ||
                  textFillLower === prevTheme.colors.background.toLowerCase()
                ) {
                  el.fillColor = targetCardFill;
                  if (el.borderColor) {
                    el.borderColor = targetCardBorder;
                  }
                }
              }
            }
          }
          if (el.type === 'table') {
            el.borderColor = theme.colors.border;
            el.headerFillColor = theme.colors.primary;
          }
        }
      }
    });
  },


  setAssetKit: (assetKit) => {
    get().mutateDeck(
      'set-asset-kit',
      (draft) => {
        draft.assetKit = assetKit;
        draft.slides = syncAssetKitIntoSlides(draft.slides, assetKit);
      },
      false
    );
  },

  upsertKitAsset: (key, asset, rawSheets) => {
    get().mutateDeck(
      'upsert-kit-asset',
      (draft) => {
        if (!draft.assetKit) return;
        draft.assetKit.assets[key] = asset;
        if (rawSheets) {
          draft.assetKit.rawSheets = {
            ...draft.assetKit.rawSheets,
            ...rawSheets,
          };
        }
        const readyCount = Object.keys(draft.assetKit.assets).length;
        draft.assetKit.status = readyCount >= 6 ? 'ready' : readyCount > 0 ? 'partial' : draft.assetKit.status;
        draft.slides = syncAssetKitIntoSlides(draft.slides, draft.assetKit);
      },
      false
    );
  },

  setSlotImageStatus: (slideId, target, status, progress, errorMessage) => {
    get().mutateDeck(
      'image-status',
      (draft) => {
        const slide = draft.slides.find((s) => s.id === slideId);
        if (!slide) return;
        const slot: ImageSlotPayload | undefined =
          target === 'background'
            ? slide.background.imageSlot
            : (slide.elements.find((e) => e.id === target && e.type === 'image') as ImageElement | undefined);
        if (!slot) return;
        slot.generationStatus = status;
        slot.progress = progress;
        slot.errorMessage = errorMessage;
      },
      false
    );
  },

  completeSlotImage: (slideId, target, candidates) => {
    get().mutateDeck(
      'complete-image-gen',
      (draft) => {
        const slide = draft.slides.find((s) => s.id === slideId);
        if (!slide) return;
        const first = candidates[0];
        if (!first) return;

        if (target === 'background') {
          if (!slide.background.imageSlot) return;
          slide.background.type = 'image';
          slide.background.imageSlot.sourceMode = 'ai_generated';
          slide.background.imageSlot.generationStatus = 'completed';
          slide.background.imageSlot.progress = 100;
          slide.background.imageSlot.errorMessage = undefined;
          slide.background.imageSlot.candidates = candidates;
          slide.background.imageSlot.activeCandidateId = first.id;
          slide.background.imageSlot.imageUrl = first.url;
          slide.background.imageSlot.placeholderMeta.isStale = false;
          return;
        }

        const el = slide.elements.find((e) => e.id === target && e.type === 'image') as ImageElement | undefined;
        if (!el) return;
        el.sourceMode = 'ai_generated';
        el.generationStatus = 'completed';
        el.progress = 100;
        el.errorMessage = undefined;
        el.candidates = candidates;
        el.activeCandidateId = first.id;
        el.imageUrl = first.url;
        el.placeholderMeta.isStale = false;
      },
      true
    );
  },

  setActiveCandidate: (slideId, target, candidateId) => {
    get().mutateDeck('switch-image-candidate', (draft) => {
      const slide = draft.slides.find((s) => s.id === slideId);
      if (!slide) return;
      const slot: ImageSlotPayload | undefined =
        target === 'background'
          ? slide.background.imageSlot
          : (slide.elements.find((e) => e.id === target && e.type === 'image') as ImageElement | undefined);
      if (!slot) return;
      const found = slot.candidates.find((c) => c.id === candidateId);
      if (!found) return;
      slot.activeCandidateId = found.id;
      slot.imageUrl = found.url;
    });
  },

  toggleChartAndDataVisual: (slideId, elementId) => {
    get().mutateDeck('toggle-chart-placeholder', (draft) => {
      const slide = draft.slides.find((s) => s.id === slideId);
      if (!slide) return;
      const idx = slide.elements.findIndex((e) => e.id === elementId);
      if (idx < 0) return;
      const current = slide.elements[idx];

      if (current.type === 'image' && current.placeholderMeta.role === 'data_visual') {
        const chart: ChartElement = {
          id: current.id,
          type: 'chart',
          name: `${current.name} (可编辑图表)`,
          x: current.x,
          y: current.y,
          width: current.width,
          height: current.height,
          rotation: current.rotation,
          zIndex: current.zIndex,
          opacity: current.opacity,
          locked: current.locked,
          hidden: current.hidden,
          chartKind: 'bar',
          title: '核心业务指标对比',
          labels: ['Q1', 'Q2', 'Q3', 'Q4(预估)'],
          series: [
            { name: '营收 (百万)', data: [112, 138, 180, 215], color: draft.theme.colors.primary },
            { name: 'AI 业务占比 (%)', data: [24, 31, 42, 51], color: draft.theme.colors.accent },
          ],
          showLegend: true,
          fallbackPlaceholderMeta: JSON.parse(JSON.stringify(current.placeholderMeta)) as PlaceholderMeta,
        };
        slide.elements[idx] = chart;
      } else if (current.type === 'chart') {
        const meta: PlaceholderMeta = current.fallbackPlaceholderMeta ?? {
          role: 'data_visual',
          prompt: `${current.title || '数据洞察'} 商业信息图，清晰标出 ${current.labels.join('/')} 趋势`,
          styleHint: draft.theme.visualStyle.stylePromptSuffix,
          boundDataContext: current.series.map((s) => `${s.name}: ${s.data.join(', ')}`),
          boundChunkIds: [],
          aspectRatioLabel: computeAspectRatioLabel(current.width, current.height),
        };
        const imgPlaceholder: ImageElement = {
          id: current.id,
          type: 'image',
          name: '数据视觉占位',
          x: current.x,
          y: current.y,
          width: current.width,
          height: current.height,
          rotation: current.rotation,
          zIndex: current.zIndex,
          opacity: current.opacity,
          locked: current.locked,
          hidden: current.hidden,
          sourceMode: 'placeholder',
          placeholderMeta: meta,
          generationStatus: 'idle',
          candidates: [],
          crop: { objectFit: 'cover', focalPointX: 0.5, focalPointY: 0.5, scale: 1 },
          cornerRadius: 10,
          overlay: { enabled: false, color: '#09090b', opacity: 0.3 },
        };
        slide.elements[idx] = imgPlaceholder;
      }
    });
  },

}));
