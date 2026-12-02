import { describe, expect, it } from 'vitest';
import { computeAspectRatioLabel, getSelectionBounds, LOGICAL_HEIGHT, LOGICAL_WIDTH } from '@/engine/geometry';
import { resolveExportImageSource } from '@/engine/pptx-exporter';
import { computeSnap } from '@/engine/snapping';
import { plainTextToTipTapDoc } from '@/engine/tiptap-static-renderer';
import { THEME_TEMPLATES } from '@/mocks/templates';
import { normalizeSlideFromLLM } from '@/schemas/deck.schema';
import { useDeckStore } from '@/stores/deck.store';
import type { Slide } from '@/types/deck';

describe('Canvas Geometry & Snapping Engine', () => {
  it('computes standard aspect ratio labels accurately', () => {
    expect(computeAspectRatioLabel(1280, 720)).toBe('16:9');
    expect(computeAspectRatioLabel(800, 600)).toBe('4:3');
    expect(computeAspectRatioLabel(500, 500)).toBe('1:1');
  });

  it('computes combined selection bounds', () => {
    const bounds = getSelectionBounds([
      {
        id: 'a',
        type: 'shape',
        name: 'A',
        x: 100,
        y: 80,
        width: 200,
        height: 100,
        rotation: 0,
        zIndex: 1,
        opacity: 1,
        locked: false,
        hidden: false,
        shapeKind: 'rect',
        fillColor: '#fff',
        strokeColor: '#000',
        strokeWidth: 1,
      },
      {
        id: 'b',
        type: 'shape',
        name: 'B',
        x: 400,
        y: 200,
        width: 150,
        height: 120,
        rotation: 0,
        zIndex: 2,
        opacity: 1,
        locked: false,
        hidden: false,
        shapeKind: 'rect',
        fillColor: '#fff',
        strokeColor: '#000',
        strokeWidth: 1,
      },
    ]);

    expect(bounds).toEqual({ x: 100, y: 80, width: 450, height: 240 });
  });

  it('snaps to slide center and safe margins within threshold', () => {
    const res = computeSnap(
      { x: 542, y: 50, width: 200, height: 100 }, // center x = 642 -> snaps to 640
      [],
      6
    );
    expect(res.x).toBe(540);
    expect(res.y).toBe(48); // snaps to 48px safe margin
    expect(res.guides.length).toBe(2);
  });

  it('normalizes out-of-bounds LLM slide coordinates into 1280x720 canvas', () => {
    const raw: Slide = {
      id: 's1',
      outlineId: 'o1',
      order: 0,
      roleType: 'content',
      title: 'Test',
      background: { type: 'solid', solidColor: '#ffffff' },
      speakerNotes: '',
      elements: [
        {
          id: 'img1',
          type: 'image',
          name: 'Img',
          x: -120,
          y: 900,
          width: 1600,
          height: 900,
          rotation: 0,
          zIndex: NaN,
          opacity: 1,
          locked: false,
          hidden: false,
          sourceMode: 'placeholder',
          placeholderMeta: {
            role: 'illustration',
            prompt: 'test',
            styleHint: 'minimal',
            boundDataContext: [],
            boundChunkIds: [],
            aspectRatioLabel: '1:1',
          },
          generationStatus: 'idle',
          candidates: [],
          crop: { objectFit: 'cover', focalPointX: 0.5, focalPointY: 0.5, scale: 1 },
          cornerRadius: 8,
          overlay: { enabled: false, color: '#000', opacity: 0.3 },
        },
      ],
    };

    const normalized = normalizeSlideFromLLM(raw);
    const el = normalized.elements[0];
    expect(el.x).toBeGreaterThanOrEqual(0);
    expect(el.y).toBeGreaterThanOrEqual(0);
    expect(el.width).toBeLessThanOrEqual(LOGICAL_WIDTH);
    expect(el.height).toBeLessThanOrEqual(LOGICAL_HEIGHT);
    expect(Number.isFinite(el.zIndex)).toBe(true);
    if (el.type === 'image') {
      expect(el.placeholderMeta.aspectRatioLabel).toBe('16:9');
    }
  });

  it('expands undersized text box height and forces shapes below text zIndex', () => {
    const raw: Slide = {
      id: 's2',
      outlineId: 'o2',
      order: 1,
      roleType: 'content',
      title: 'Test Occlusion',
      background: { type: 'solid', solidColor: '#ffffff' },
      speakerNotes: '',
      elements: [
        {
          id: 'shp1',
          type: 'shape',
          name: 'Card',
          x: 56,
          y: 160,
          width: 360,
          height: 300,
          rotation: 0,
          zIndex: 50,
          opacity: 1,
          locked: false,
          hidden: false,
          shapeKind: 'rounded_rect',
          fillColor: '#f4f4f5',
          strokeColor: '#e4e4e7',
          strokeWidth: 1,
        },
        {
          id: 'txt1',
          type: 'text',
          name: 'Subtitle',
          x: 56,
          y: 120,
          width: 400,
          height: 24, // too short for 18px + padding
          rotation: 0,
          zIndex: 10, // lower than shape!
          opacity: 1,
          locked: false,
          hidden: false,
          content: plainTextToTipTapDoc('空中看茶 · 屏上读茶 · 手中做茶，三个模块对应不同研学人群与体验目标'),
          plainTextFallback: '空中看茶 · 屏上读茶 · 手中做茶，三个模块对应不同研学人群与体验目标',
          textStyle: {
            fontFamily: 'sans-serif',
            fontSize: 18,
            color: '#18181b',
            lineHeight: 1.5,
            textAlign: 'left',
            verticalAlign: 'top',
            padding: { top: 8, right: 12, bottom: 8, left: 12 },
            autoFit: 'shrink_text',
          },
        },
      ],
    };

    const normalized = normalizeSlideFromLLM(raw);
    const shp = normalized.elements[0];
    const txt = normalized.elements[1];
    expect(txt.height).toBeGreaterThan(24);
    expect(txt.zIndex).toBeGreaterThan(shp.zIndex);
  });

  it('adapts white cards, thin accent bars, and inverted text safely when switching to a dark theme', () => {
    const lightTheme = THEME_TEMPLATES[0]; // zinc-minimal (#ffffff bg)
    const darkTheme = THEME_TEMPLATES.find((t) => t.id === 'obsidian-pro')!;
    expect(darkTheme).toBeDefined();

    useDeckStore.getState().setDeck({
      id: 'deck_theme_test',
      title: 'Theme Test',
      logicalWidth: 1280,
      logicalHeight: 720,
      theme: lightTheme,
      slides: [
        {
          id: 's_theme',
          outlineId: 'o_1',
          order: 1,
          roleType: 'content',
          title: '内容页',
          background: { type: 'solid', solidColor: lightTheme.colors.background },
          speakerNotes: '',
          elements: [
            {
              id: 'card_white',
              type: 'shape',
              name: '白底卡片',
              x: 56,
              y: 160,
              width: 360,
              height: 300,
              rotation: 0,
              zIndex: 5,
              opacity: 1,
              locked: false,
              hidden: false,
              shapeKind: 'rounded_rect',
              fillColor: '#ffffff',
              strokeColor: '#e5e7eb',
              strokeWidth: 1,
            },
            {
              id: 'accent_bar',
              type: 'shape',
              name: '顶部细强调线',
              x: 56,
              y: 160,
              width: 360,
              height: 4,
              rotation: 0,
              zIndex: 8,
              opacity: 1,
              locked: false,
              hidden: false,
              shapeKind: 'rect',
              fillColor: lightTheme.colors.accent,
              strokeColor: 'transparent',
              strokeWidth: 0,
            },
            {
              id: 'badge_txt',
              type: 'text',
              name: '反白标签',
              x: 80,
              y: 500,
              width: 160,
              height: 40,
              rotation: 0,
              zIndex: 45,
              opacity: 1,
              locked: false,
              hidden: false,
              content: plainTextToTipTapDoc('86% 采纳率'),
              plainTextFallback: '86% 采纳率',
              textStyle: {
                fontFamily: 'sans-serif',
                fontSize: 16,
                color: '#ffffff',
                lineHeight: 1.4,
                textAlign: 'center',
                verticalAlign: 'middle',
                padding: { top: 4, right: 8, bottom: 4, left: 8 },
                autoFit: 'shrink_text',
              },
              fillColor: lightTheme.colors.primary,
            },
          ],
        },
      ],
    });

    useDeckStore.getState().applyThemeToDeck(darkTheme);
    const updatedSlide = useDeckStore.getState().deck!.slides[0];
    const card = updatedSlide.elements.find((e) => e.id === 'card_white')!;
    const bar = updatedSlide.elements.find((e) => e.id === 'accent_bar')!;
    const badge = updatedSlide.elements.find((e) => e.id === 'badge_txt')!;

    expect(updatedSlide.background.solidColor).toBe(darkTheme.colors.background);
    if (card.type === 'shape') {
      expect(card.fillColor).toBe(darkTheme.colors.surface);
    }
    if (bar.type === 'shape') {
      expect(bar.fillColor).toBe(darkTheme.colors.accent);
    }
    if (badge.type === 'text') {
      expect(badge.textStyle.color).toBe('#ffffff');
    }
  });

  it('resolves base64 data URI images directly for PPTX export', async () => {
    const pngData = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ';
    await expect(resolveExportImageSource(pngData, 400, 300)).resolves.toEqual({ data: pngData });
    await expect(resolveExportImageSource('', 400, 300)).resolves.toEqual({});
  });
});
