import React, { useEffect } from 'react';
import { generateBatchImagesStream } from '@/services/agent-service';
import { useAgentChatStore } from '@/stores/agent-chat.store';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import { useImageGenStore } from '@/stores/image-gen.store';
import { VisualGenDrawer } from '../visual-gen/VisualGenDrawer';
import { BottomFilmstrip } from './components/BottomFilmstrip';
import { CanvasViewport } from './components/CanvasViewport';
import { InspectorPanel } from './components/InspectorPanel';
import { TopToolbar } from './components/TopToolbar';

export function EditorWorkspace() {
  const deck = useDeckStore((s) => s.deck);
  const undo = useDeckStore((s) => s.undo);
  const redo = useDeckStore((s) => s.redo);
  const deleteElements = useDeckStore((s) => s.deleteElements);
  const duplicateElements = useDeckStore((s) => s.duplicateElements);
  const batchUpdateElements = useDeckStore((s) => s.batchUpdateElements);
  const groupElements = useDeckStore((s) => s.groupElements);
  const ungroupElements = useDeckStore((s) => s.ungroupElements);
  const addElement = useDeckStore((s) => s.addElement);
  const setSlotImageStatus = useDeckStore((s) => s.setSlotImageStatus);
  const completeSlotImage = useDeckStore((s) => s.completeSlotImage);

  const activeSlideId = useEditorUIStore((s) => s.activeSlideId);
  const selectedElementIds = useEditorUIStore((s) => s.selectedElementIds);
  const editingTextElementId = useEditorUIStore((s) => s.editingTextElementId);
  const clipboard = useEditorUIStore((s) => s.clipboard);
  const visualPanelOpen = useEditorUIStore((s) => s.visualPanelOpen);

  const setActiveSlideId = useEditorUIStore((s) => s.setActiveSlideId);
  const setSelectedElementIds = useEditorUIStore((s) => s.setSelectedElementIds);
  const clearSelection = useEditorUIStore((s) => s.clearSelection);
  const setClipboard = useEditorUIStore((s) => s.setClipboard);
  const setFitMode = useEditorUIStore((s) => s.setFitMode);

  const inspectorOpen = useAgentChatStore((s) => s.inspectorOpen);

  const globalStylePreset = useImageGenStore((s) => s.globalStylePreset);
  const lockThemePalette = useImageGenStore((s) => s.lockThemePalette);
  const variantCount = useImageGenStore((s) => s.variantCount);

  useEffect(() => {
    if (deck && deck.slides.length > 0 && !deck.slides.some((s) => s.id === activeSlideId)) {
      setActiveSlideId(deck.slides[0].id);
    }
  }, [deck, activeSlideId, setActiveSlideId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        Boolean(target?.isContentEditable);

      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 'z' && !isTyping) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }

      if (mod && e.key.toLowerCase() === 'y' && !isTyping) {
        e.preventDefault();
        redo();
        return;
      }

      if (mod && e.key === '0' && !isTyping) {
        e.preventDefault();
        setFitMode(true);
        return;
      }

      if (isTyping || editingTextElementId) return;
      if (!deck || !activeSlideId) return;
      const activeSlide = deck.slides.find((s) => s.id === activeSlideId);
      if (!activeSlide) return;

      if (e.key === 'Escape') {
        clearSelection();
        return;
      }

      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedElementIds(activeSlide.elements.filter((el) => !el.hidden).map((el) => el.id));
        return;
      }

      if (mod && e.key.toLowerCase() === 'c' && selectedElementIds.length > 0) {
        e.preventDefault();
        const copied = activeSlide.elements.filter((el) => selectedElementIds.includes(el.id));
        setClipboard(JSON.parse(JSON.stringify(copied)));
        return;
      }

      if (mod && e.key.toLowerCase() === 'v' && clipboard.length > 0) {
        e.preventDefault();
        const pastedIds: string[] = [];
        for (const item of clipboard) {
          const clone = JSON.parse(JSON.stringify(item));
          clone.id = `el_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          clone.x += 24;
          clone.y += 24;
          addElement(activeSlide.id, clone);
          pastedIds.push(clone.id);
        }
        setSelectedElementIds(pastedIds);
        return;
      }

      if (mod && e.key.toLowerCase() === 'd' && selectedElementIds.length > 0) {
        e.preventDefault();
        const created = duplicateElements(activeSlide.id, selectedElementIds);
        if (created.length > 0) setSelectedElementIds(created);
        return;
      }

      if (mod && e.key.toLowerCase() === 'g' && selectedElementIds.length > 0) {
        e.preventDefault();
        if (e.shiftKey) ungroupElements(activeSlide.id, selectedElementIds);
        else if (selectedElementIds.length >= 2) groupElements(activeSlide.id, selectedElementIds);
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedElementIds.length > 0) {
        e.preventDefault();
        deleteElements(activeSlide.id, selectedElementIds);
        setSelectedElementIds([]);
        return;
      }

      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) &&
        selectedElementIds.length > 0
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const targets = activeSlide.elements.filter(
          (el) => selectedElementIds.includes(el.id) && !el.locked
        );
        if (targets.length > 0) {
          batchUpdateElements(
            activeSlide.id,
            targets.map((el) => ({
              id: el.id,
              patch: { x: el.x + dx, y: el.y + dy },
            })),
            `nudge:${e.key}`
          );
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeSlideId,
    addElement,
    batchUpdateElements,
    clearSelection,
    clipboard,
    deck,
    deleteElements,
    duplicateElements,
    editingTextElementId,
    groupElements,
    redo,
    selectedElementIds,
    setClipboard,
    setFitMode,
    setSelectedElementIds,
    undo,
    ungroupElements,
  ]);

  const handleRetryElementImage = async (slideId: string, elementId: string) => {
    if (!deck) return;
    const slide = deck.slides.find((s) => s.id === slideId);
    const el = slide?.elements.find((e) => e.id === elementId);
    if (!slide || !el || el.type !== 'image') return;

    await generateBatchImagesStream(
      [
        {
          slideId,
          target: elementId,
          role: el.placeholderMeta.role,
          prompt: el.placeholderMeta.prompt,
          boundDataContext: el.placeholderMeta.boundDataContext,
          width: el.width,
          height: el.height,
        },
      ],
      deck.theme,
      { globalStylePreset, lockThemePalette, variantCount },
      {
        onStatus: (sId, t, status, p) => setSlotImageStatus(sId, t, status, p),
        onComplete: (sId, t, cands) => completeSlotImage(sId, t, cands),
        onError: (sId, t, msg) => setSlotImageStatus(sId, t, 'failed', 0, msg),
      }
    );
  };

  return (
    <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
      {/* Center Column: Contained Toolbar + Large Canvas + Bottom Horizontal Filmstrip */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        <div className="h-11 shrink-0 border-b bg-background/95 px-2.5 flex items-center justify-center overflow-x-auto overflow-y-hidden">
          <TopToolbar />
        </div>

        <CanvasViewport onRetryElementImage={handleRetryElementImage} />
        <BottomFilmstrip />
      </div>

      {/* Right Column: Visual Gen Console OR Inspector Panel */}
      {visualPanelOpen ? (
        <VisualGenDrawer />
      ) : inspectorOpen ? (
        <InspectorPanel />
      ) : null}
    </div>
  );
}
