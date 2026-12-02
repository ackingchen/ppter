import React from 'react';
import { Loader2, Palette } from 'lucide-react';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from '@/engine/geometry';
import { cn } from '@/lib/utils';
import type { Slide, SlideElement, TextElement } from '@/types/deck';
import { ElementRenderer } from './ElementRenderer';

export function SlideStage({
  slide,
  zoom,
  interactive = true,
  editingTextElementId = null,
  beforeAfterPreviewIds = {},
  showGrid = false,
  transientOverrides,
  onStagePointerDown,
  onElementPointerDown,
  onElementDoubleClick,
  onCommitText,
  onCancelText,
  onRetryElementImage,
  children,
}: {
  slide: Slide;
  zoom: number;
  interactive?: boolean;
  editingTextElementId?: string | null;
  beforeAfterPreviewIds?: Record<string, boolean>;
  showGrid?: boolean;
  transientOverrides?: Record<
    string,
    { x: number; y: number; width: number; height: number; rotation: number }
  >;
  onStagePointerDown?: (e: React.PointerEvent) => void;
  onElementPointerDown?: (e: React.PointerEvent, el: SlideElement) => void;
  onElementDoubleClick?: (e: React.MouseEvent, el: SlideElement) => void;
  onCommitText?: (textEl: TextElement, doc: TextElement['content'], plain: string) => void;
  onCancelText?: () => void;
  onRetryElementImage?: (elementId: string) => void;
  children?: React.ReactNode;
}) {
  const bg = slide.background;
  const bgSlot = bg.imageSlot;
  const showBgBeforeAfter = beforeAfterPreviewIds['background'];

  const resolvedElements = [...slide.elements]
    .sort((a, b) => a.zIndex - b.zIndex)
    .map((el) => {
      const ov = transientOverrides?.[el.id];
      return ov ? { ...el, ...ov } : el;
    });

  return (
    <div
      style={{
        width: `${LOGICAL_WIDTH * zoom}px`,
        height: `${LOGICAL_HEIGHT * zoom}px`,
      }}
      className="relative shrink-0 shadow-xl rounded-sm ring-1 ring-black/10 dark:ring-white/15 overflow-hidden bg-white"
    >
      <div
        onPointerDown={onStagePointerDown}
        style={{
          width: `${LOGICAL_WIDTH}px`,
          height: `${LOGICAL_HEIGHT}px`,
          transform: `scale(${zoom})`,
          transformOrigin: 'top left',
          backgroundColor: bg.solidColor || '#ffffff',
          backgroundImage: bg.type === 'gradient' ? bg.gradientCss : undefined,
        }}
        className="relative overflow-hidden"
      >
        {/* Slide Background Layer (AI Placeholder or Generated Image) */}
        {(bg.type === 'image_placeholder' || bg.type === 'image') && bgSlot && (
          <div className="absolute inset-0 z-0 pointer-events-none">
            {bg.type === 'image' && bgSlot.imageUrl && !showBgBeforeAfter ? (
              <img
                src={bgSlot.imageUrl}
                alt="Slide Background"
                className="w-full h-full"
                style={{
                  objectFit: bgSlot.crop.objectFit,
                  objectPosition: `${bgSlot.crop.focalPointX * 100}% ${bgSlot.crop.focalPointY * 100}%`,
                }}
              />
            ) : (
              <div
                className={cn(
                  'w-full h-full relative',
                  bgSlot.generationStatus === 'generating' && 'animate-shimmer'
                )}
                style={{ backgroundColor: bg.solidColor || '#18181b' }}
              >
                {interactive && (
                  <div className="absolute top-3 right-3 px-2.5 py-1 rounded-md bg-black/55 border border-white/20 text-white/90 text-[11px] flex items-center gap-1.5 backdrop-blur-xs">
                    {bgSlot.generationStatus === 'generating' ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>背景生图中 {bgSlot.progress ?? 50}%</span>
                      </>
                    ) : (
                      <>
                        <Palette className="h-3 w-3" />
                        <span>背景视觉占位 · {bgSlot.placeholderMeta.prompt.slice(0, 26)}...</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {bgSlot.overlay.enabled && (
              <div
                className="absolute inset-0"
                style={{
                  backgroundColor: bgSlot.overlay.color,
                  opacity: bgSlot.overlay.opacity,
                  backdropFilter: bgSlot.overlay.blurPx
                    ? `blur(${bgSlot.overlay.blurPx}px)`
                    : undefined,
                }}
              />
            )}
          </div>
        )}

        {/* Optional Canvas Safe Grid */}
        {interactive && showGrid && (
          <div
            className="absolute inset-0 z-[1] pointer-events-none opacity-35"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(161,161,170,0.3) 1px, transparent 1px), linear-gradient(to bottom, rgba(161,161,170,0.3) 1px, transparent 1px)',
              backgroundSize: '40px 40px',
            }}
          />
        )}

        {/* Slide Elements */}
        {resolvedElements.map((el) => (
          <ElementRenderer
            key={el.id}
            element={el}
            interactive={interactive}
            isEditingText={editingTextElementId === el.id}
            showBeforeAfter={Boolean(beforeAfterPreviewIds[el.id])}
            onPointerDown={(e) => onElementPointerDown?.(e, el)}
            onDoubleClick={(e) => onElementDoubleClick?.(e, el)}
            onCommitText={onCommitText}
            onCancelText={onCancelText}
            onRetryImage={() => onRetryElementImage?.(el.id)}
          />
        ))}

        {/* Overlay Layer (Selection Handles, Snap Guides, Marquee) */}
        {children}
      </div>
    </div>
  );
}
