import { describe, expect, it } from 'vitest';
import {
  computeTightContentBounds,
  hasExistingTransparency,
  matteBlackGlowPixels,
  matteFloodFillLightPixels,
} from '@/services/asset-matting';
import {
  buildTopChapterNavElements,
  buildThemeFromVisualDirection,
  inferFallbackVisualDirection,
} from '@/services/asset-kit-service';

function makeSolidRgba(w: number, h: number, r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  const arr = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    arr[i * 4] = r;
    arr[i * 4 + 1] = g;
    arr[i * 4 + 2] = b;
    arr[i * 4 + 3] = a;
  }
  return arr;
}

describe('Asset Matting & Competition Kit Helpers', () => {
  it('distinguishes opaque RGBA buffers from native transparent buffers', () => {
    const opaque = makeSolidRgba(20, 20, 0, 0, 0, 255);
    expect(hasExistingTransparency(opaque, 20, 20)).toBe(false);

    const nativeAlpha = makeSolidRgba(20, 20, 240, 200, 80, 255);
    for (let x = 0; x < 20; x++) {
      for (let y = 0; y < 4; y++) {
        nativeAlpha[(y * 20 + x) * 4 + 3] = 0;
      }
    }
    expect(hasExistingTransparency(nativeAlpha, 20, 20)).toBe(true);
  });

  it('removes pure black background while preserving bright metallic gold glow alpha and hue', () => {
    const w = 10;
    const h = 10;
    const pixels = makeSolidRgba(w, h, 0, 0, 0, 255);
    // Paint a bright gold stroke in the center
    const centerIdx = (5 * w + 5) * 4;
    pixels[centerIdx] = 245;
    pixels[centerIdx + 1] = 196;
    pixels[centerIdx + 2] = 81;
    pixels[centerIdx + 3] = 255;

    const matted = matteBlackGlowPixels(pixels, w, h);
    expect(matted[3]).toBe(0); // outer pure black cleared cleanly
    expect(matted[centerIdx + 3]).toBeGreaterThan(220); // bright gold preserved
    expect(matted[centerIdx]).toBeGreaterThan(200);
  });

  it('flood-fills only outer light background while strictly preserving enclosed frame interiors', () => {
    const w = 24;
    const h = 24;
    // Start all pure white
    const pixels = makeSolidRgba(w, h, 255, 255, 255, 255);
    // Draw a closed dark blue rectangular border from (4,4) to (19,19)
    for (let y = 4; y <= 19; y++) {
      for (let x = 4; x <= 19; x++) {
        const isEdge = x === 4 || x === 19 || y === 4 || y === 19;
        if (isEdge) {
          const o = (y * w + x) * 4;
          pixels[o] = 2;
          pixels[o + 1] = 132;
          pixels[o + 2] = 199;
        }
      }
    }

    const matted = matteFloodFillLightPixels(pixels, w, h, 36);
    // Outer top-left corner must be transparent
    expect(matted[3]).toBe(0);
    // Border pixel stays opaque
    expect(matted[(4 * w + 10) * 4 + 3]).toBeGreaterThan(200);
    // Interior white pixel (12, 12) must remain opaque!
    expect(matted[(12 * w + 12) * 4 + 3]).toBe(255);
  });

  it('computes tight bounding box around non-transparent pixels', () => {
    const w = 30;
    const h = 30;
    const pixels = makeSolidRgba(w, h, 0, 0, 0, 0);
    for (let y = 8; y <= 18; y++) {
      for (let x = 10; x <= 22; x++) {
        pixels[(y * w + x) * 4 + 3] = 255;
      }
    }
    const bounds = computeTightContentBounds(pixels, w, h, 14, 2);
    expect(bounds).toEqual({ x: 8, y: 6, width: 17, height: 15 });
  });

  it('infers distinct industry palettes and highlights active chapter in top nav bar', () => {
    const oilDir = inferFallbackVisualDirection('控油所治', '石油开采污染修复工程与油污治理指标');
    expect(oilDir.isDarkTheme).toBe(true);
    expect(oilDir.artTitleText).toBe('控油所治');

    const medDir = inferFallbackVisualDirection('齿轮AI', '基于口腔医疗影像AI牙齿诊断系统研发');
    expect(medDir.isDarkTheme).toBe(false);
    expect(medDir.palette.primary).not.toEqual(oilDir.palette.primary);

    const teaDir = inferFallbackVisualDirection('智瞰茶境', '低空无人机助力生态茶园研学与碳汇监测');
    expect(teaDir.palette.primary).toBe('#047857');

    const promptDir = inferFallbackVisualDirection(
      '基于上传的经营数据报告，生成一份面向管理层的复盘',
      'Q3 AI 产品线营收增长'
    );
    expect(promptDir.artTitleText).toBe('经营数据');

    const theme = buildThemeFromVisualDirection(oilDir);
    const navEls = buildTopChapterNavElements(
      ['命题介绍', '命题解析', '技术壁垒', '应用成效'],
      '技术壁垒',
      theme,
      'out_4'
    );
    const activeBadge = navEls.find((e) => e.id === 'out_4_nav_curr');
    expect(activeBadge?.type === 'text' ? activeBadge.plainTextFallback : '').toBe('技术壁垒');
    expect(navEls.some((e) => e.id.includes('nav_pill_2'))).toBe(true);
  });
});
