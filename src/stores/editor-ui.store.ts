import { create } from 'zustand';
import type { SnapGuide } from '@/engine/snapping';
import type { SlideElement } from '@/types/deck';

interface EditorUIState {
  activeSlideId: string | null;
  selectedElementIds: string[];
  /** 选中背景占位时使用 */
  backgroundSelected: boolean;
  editingTextElementId: string | null;
  zoom: number;
  fitMode: boolean;
  showGrid: boolean;
  snapGuides: SnapGuide[];
  clipboard: SlideElement[];
  leftTab: 'slides' | 'layers';
  visualPanelOpen: boolean;
  presenterOpen: boolean;
  exportModalOpen: boolean;
  gordenSkillModalOpen: boolean;
  beforeAfterPreviewIds: Record<string, boolean>;

  setActiveSlideId: (slideId: string | null) => void;
  setSelectedElementIds: (ids: string[]) => void;
  selectBackground: () => void;
  clearSelection: () => void;
  setEditingTextElementId: (id: string | null) => void;
  setZoom: (zoom: number, fitMode?: boolean) => void;
  setFitMode: (fitMode: boolean) => void;
  toggleGrid: () => void;
  setShowGrid: (show: boolean) => void;
  setSnapGuides: (guides: SnapGuide[]) => void;
  setClipboard: (elements: SlideElement[]) => void;
  setLeftTab: (tab: 'slides' | 'layers') => void;
  setVisualPanelOpen: (open: boolean) => void;
  setPresenterOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;
  setGordenSkillModalOpen: (open: boolean) => void;
  toggleBeforeAfter: (id: string) => void;
}

export const useEditorUIStore = create<EditorUIState>((set) => ({
  activeSlideId: null,
  selectedElementIds: [],
  backgroundSelected: false,
  editingTextElementId: null,
  zoom: 0.72,
  fitMode: true,
  showGrid: false,
  snapGuides: [],
  clipboard: [],
  leftTab: 'slides',
  visualPanelOpen: false,
  presenterOpen: false,
  exportModalOpen: false,
  gordenSkillModalOpen: false,
  beforeAfterPreviewIds: {},

  setActiveSlideId: (slideId) =>
    set({
      activeSlideId: slideId,
      selectedElementIds: [],
      backgroundSelected: false,
      editingTextElementId: null,
      snapGuides: [],
    }),

  setSelectedElementIds: (ids) =>
    set({
      selectedElementIds: ids,
      backgroundSelected: false,
    }),

  selectBackground: () =>
    set({
      selectedElementIds: [],
      backgroundSelected: true,
      editingTextElementId: null,
    }),

  clearSelection: () =>
    set({
      selectedElementIds: [],
      backgroundSelected: false,
      editingTextElementId: null,
    }),

  setEditingTextElementId: (id) => set({ editingTextElementId: id }),

  setZoom: (zoom, fitMode = false) =>
    set({ zoom: Math.max(0.25, Math.min(2.2, zoom)), fitMode }),

  setFitMode: (fitMode) => set({ fitMode }),
  toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),
  setShowGrid: (showGrid) => set({ showGrid }),
  setSnapGuides: (guides) => set({ snapGuides: guides }),
  setClipboard: (elements) => set({ clipboard: elements }),
  setLeftTab: (tab) => set({ leftTab: tab }),
  setVisualPanelOpen: (open) => set({ visualPanelOpen: open }),
  setPresenterOpen: (open) => set({ presenterOpen: open }),
  setExportModalOpen: (open) => set({ exportModalOpen: open }),
  setGordenSkillModalOpen: (open) => set({ gordenSkillModalOpen: open }),
  toggleBeforeAfter: (id) =>
    set((s) => ({
      beforeAfterPreviewIds: {
        ...s.beforeAfterPreviewIds,
        [id]: !s.beforeAfterPreviewIds[id],
      },
    })),
}));
