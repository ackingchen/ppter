import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, StickyNote, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from '@/engine/geometry';
import { SlideStage } from '@/features/editor/components/SlideStage';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';

export function PresenterModal() {
  const deck = useDeckStore((s) => s.deck);
  const presenterOpen = useEditorUIStore((s) => s.presenterOpen);
  const activeSlideId = useEditorUIStore((s) => s.activeSlideId);
  const setPresenterOpen = useEditorUIStore((s) => s.setPresenterOpen);

  const slides = deck ? [...deck.slides].sort((a, b) => a.order - b.order) : [];
  const [index, setIndex] = useState(0);
  const [showNotes, setShowNotes] = useState(false);
  const [stageZoom, setStageZoom] = useState(0.8);

  useEffect(() => {
    if (presenterOpen && activeSlideId) {
      const idx = slides.findIndex((s) => s.id === activeSlideId);
      setIndex(idx >= 0 ? idx : 0);
    }
  }, [presenterOpen, activeSlideId, slides.length]);

  useEffect(() => {
    if (!presenterOpen) return;
    const updateZoom = () => {
      const w = window.innerWidth - 64;
      const h = window.innerHeight - (showNotes ? 180 : 96);
      setStageZoom(Math.min(w / LOGICAL_WIDTH, h / LOGICAL_HEIGHT));
    };
    updateZoom();
    window.addEventListener('resize', updateZoom);
    return () => window.removeEventListener('resize', updateZoom);
  }, [presenterOpen, showNotes]);

  useEffect(() => {
    if (!presenterOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        setIndex((i) => Math.min(slides.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        setIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'Escape') {
        setPresenterOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [presenterOpen, slides.length, setPresenterOpen]);

  const currentSlide = slides[index];

  return (
    <Dialog open={presenterOpen} onOpenChange={setPresenterOpen}>
      <DialogContent
        hideClose
        className="max-w-[100vw] w-screen h-screen rounded-none border-0 bg-zinc-950 text-zinc-100 p-0 flex flex-col justify-between"
      >
        {/* Top Bar */}
        <div className="h-12 px-4 flex items-center justify-between border-b border-zinc-800/80 shrink-0">
          <span className="text-xs font-medium text-zinc-400">
            {deck?.title} · 第 {index + 1} / {slides.length} 页
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="xs"
              className="text-zinc-300 hover:text-white hover:bg-zinc-800"
              onClick={() => setShowNotes((v) => !v)}
            >
              <StickyNote className="h-3.5 w-3.5" />
              {showNotes ? '隐藏备注' : '演讲者备注'}
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-zinc-300 hover:text-white hover:bg-zinc-800"
              onClick={() => setPresenterOpen(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Slide Stage */}
        <div className="flex-1 flex items-center justify-center relative overflow-hidden">
          {currentSlide && <SlideStage slide={currentSlide} zoom={stageZoom} interactive={false} />}

          <button
            type="button"
            disabled={index === 0}
            onClick={() => setIndex((i) => Math.max(0, i - 1))}
            className="absolute left-4 p-2 rounded-full bg-black/50 hover:bg-black/80 text-white disabled:opacity-20 cursor-pointer"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button
            type="button"
            disabled={index >= slides.length - 1}
            onClick={() => setIndex((i) => Math.min(slides.length - 1, i + 1))}
            className="absolute right-4 p-2 rounded-full bg-black/50 hover:bg-black/80 text-white disabled:opacity-20 cursor-pointer"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        </div>

        {showNotes && currentSlide && (
          <div className="h-24 border-t border-zinc-800 bg-zinc-900/90 px-6 py-3 text-sm text-zinc-300 overflow-y-auto shrink-0">
            <span className="text-xs text-zinc-500 block mb-1">演讲者备注：</span>
            {currentSlide.speakerNotes || '本页暂无演讲者备注'}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
