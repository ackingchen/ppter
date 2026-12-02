import type {
  AssetKitSlotKey,
  AssetMattingMode,
  SlicedKitAsset,
} from '@/types/deck';

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 判断 RGBA 图像是否已经具备原生透明背景（例如 gpt-image-2.5 直接开启 transparent background 时）
 */
export function hasExistingTransparency(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): boolean {
  const totalPixels = Math.max(1, width * height);
  const step = Math.max(1, Math.floor(totalPixels / 12000));
  let sampled = 0;
  let transparentCount = 0;

  for (let p = 0; p < totalPixels; p += step) {
    sampled += 1;
    const alpha = rgba[p * 4 + 3];
    if (alpha < 200) {
      transparentCount += 1;
    }
  }

  // 至少 5% 采样像素处于明显半透/全透，或四角均为透明像素，视为已有原生 Alpha 通道
  if (transparentCount / Math.max(1, sampled) >= 0.05) {
    return true;
  }

  const cornerCoords: Array<[number, number]> = [
    [2, 2],
    [Math.max(0, width - 3), 2],
    [2, Math.max(0, height - 3)],
    [Math.max(0, width - 3), Math.max(0, height - 3)],
  ];
  let transparentCorners = 0;
  for (const [cx, cy] of cornerCoords) {
    const idx = (cy * width + cx) * 4 + 3;
    if (idx < rgba.length && rgba[idx] < 40) {
      transparentCorners += 1;
    }
  }
  return transparentCorners >= 3;
}

/**
 * 自动探测图像四周背景平均亮度，用于决策“去黑留光”或“浅底边缘洪泛抠图”
 */
export function detectCornerIsDarkBackground(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): boolean {
  const samplePoints: Array<[number, number]> = [];
  const marginX = Math.max(1, Math.min(8, Math.floor(width * 0.02)));
  const marginY = Math.max(1, Math.min(8, Math.floor(height * 0.02)));
  const xs = [marginX, Math.floor(width * 0.5), Math.max(0, width - 1 - marginX)];
  const ys = [marginY, Math.floor(height * 0.5), Math.max(0, height - 1 - marginY)];

  for (const x of xs) {
    samplePoints.push([x, marginY], [x, Math.max(0, height - 1 - marginY)]);
  }
  for (const y of ys) {
    samplePoints.push([marginX, y], [Math.max(0, width - 1 - marginX), y]);
  }

  let lumSum = 0;
  let valid = 0;
  for (const [px, py] of samplePoints) {
    const idx = (py * width + px) * 4;
    if (idx + 3 < rgba.length && rgba[idx + 3] > 30) {
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      lumSum += 0.299 * r + 0.587 * g + 0.114 * b;
      valid += 1;
    }
  }

  if (valid === 0) return false;
  return lumSum / valid < 72;
}

/**
 * 暗黑/黑金发光素材专用：亮度提取 Alpha + 颜色反乘去黑（Screen/Glow Matting）
 * 将纯黑背景平滑转为 alpha=0，完整保留金色高光、渐隐光束、发光底座的半透明辉光
 */
export function matteBlackGlowPixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  floor = 14,
  ceiling = 96
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  const total = width * height;
  const span = Math.max(1, ceiling - floor);

  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    const srcA = rgba[o + 3] / 255;

    if (srcA <= 0.01) {
      out[o + 3] = 0;
      continue;
    }

    // 取 RGB 最大分量保留高饱和彩色辉光（如蓝光/金光/紫光）
    const maxChannel = Math.max(r, g, b);
    if (maxChannel <= floor) {
      out[o] = 0;
      out[o + 1] = 0;
      out[o + 2] = 0;
      out[o + 3] = 0;
      continue;
    }

    let alphaNorm = (maxChannel - floor) / span;
    if (alphaNorm > 1) alphaNorm = 1;
    // 稍微压陡 gamma 让实心金属边框更扎实、微弱暗噪点更干净
    const shapedAlpha = Math.min(1, Math.pow(alphaNorm, 0.85)) * srcA;
    const invAlpha = Math.max(0.18, shapedAlpha);

    out[o] = Math.min(255, Math.round(r / invAlpha));
    out[o + 1] = Math.min(255, Math.round(g / invAlpha));
    out[o + 2] = Math.min(255, Math.round(b / invAlpha));
    out[o + 3] = Math.min(255, Math.max(0, Math.round(shapedAlpha * 255)));
  }

  return out;
}

/**
 * 浅色/均匀纯色底实体素材专用：从四条外边界 BFS 洪泛抠图 + 1px 抗锯齿羽化
 * 只去除与外缘连通的背景像素，严格保留闭合卡片框内部的白色/浅色正文承载区
 */
export function matteFloodFillLightPixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance = 38
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  const total = width * height;
  if (total === 0) return out;

  // 采样四角背景颜色均值
  const corners = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    ((height - 1) * width + (width - 1)) * 4,
  ];
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let count = 0;
  for (const idx of corners) {
    if (rgba[idx + 3] > 128) {
      bgR += rgba[idx];
      bgG += rgba[idx + 1];
      bgB += rgba[idx + 2];
      count += 1;
    }
  }
  if (count === 0) return out;
  bgR /= count;
  bgG /= count;
  bgB /= count;

  const visited = new Uint8Array(total);
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const tolSq = tolerance * tolerance;
  const colorDistSq = (pixelIndex: number): number => {
    const o = pixelIndex * 4;
    if (rgba[o + 3] < 24) return 0;
    const dr = rgba[o] - bgR;
    const dg = rgba[o + 1] - bgG;
    const db = rgba[o + 2] - bgB;
    return dr * dr + dg * dg + db * db;
  };

  const tryPush = (px: number, py: number) => {
    if (px < 0 || py < 0 || px >= width || py >= height) return;
    const idx = py * width + px;
    if (visited[idx]) return;
    visited[idx] = 1;
    if (colorDistSq(idx) <= tolSq) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < width; x++) {
    tryPush(x, 0);
    tryPush(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    tryPush(0, y);
    tryPush(width - 1, y);
  }

  while (head < tail) {
    const curr = queue[head++];
    const cx = curr % width;
    const cy = Math.floor(curr / width);
    if (cx > 0) tryPush(cx - 1, cy);
    if (cx + 1 < width) tryPush(cx + 1, cy);
    if (cy > 0) tryPush(cx, cy - 1);
    if (cy + 1 < height) tryPush(cx, cy + 1);
  }

  for (let i = 0; i < total; i++) {
    if (isBg[i]) {
      out[i * 4 + 3] = 0;
    }
  }

  // 对紧邻背景的前景 1px 边缘像素做柔和半透羽化，减少锯齿
  const featherTolSq = (tolerance * 1.45) * (tolerance * 1.45);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      if (isBg[idx]) continue;
      const touchesBg =
        isBg[idx - 1] || isBg[idx + 1] || isBg[idx - width] || isBg[idx + width];
      if (!touchesBg) continue;
      const distSq = colorDistSq(idx);
      if (distSq < featherTolSq) {
        const factor = Math.max(0.25, Math.sqrt(distSq) / (tolerance * 1.45));
        out[idx * 4 + 3] = Math.round(out[idx * 4 + 3] * factor);
      }
    }
  }

  return out;
}

/**
 * 计算非透明有效内容的最小紧致外接矩形，自动裁除多余透明白边
 */
export function computeTightContentBounds(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold = 14,
  padding = 4
): PixelRect {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = rgba[(y * width + x) * 4 + 3];
      if (alpha >= alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, width, height };
  }

  const rx = Math.max(0, minX - padding);
  const ry = Math.max(0, minY - padding);
  const rw = Math.min(width - rx, maxX - minX + 1 + padding * 2);
  const rh = Math.min(height - ry, maxY - minY + 1 + padding * 2);
  return { x: rx, y: ry, width: Math.max(1, rw), height: Math.max(1, rh) };
}

async function resolveSafeCanvasImageSrc(url: string): Promise<string> {
  const clean = url.trim();
  if (clean.startsWith('data:') || !/^https?:\/\//i.test(clean)) {
    return clean;
  }
  try {
    const isDev = typeof import.meta !== 'undefined' && Boolean(import.meta.env?.DEV);
    const resp = isDev
      ? await fetch('/api/proxy', { headers: { 'x-target-url': clean } })
      : await fetch(clean);
    if (!resp.ok) return clean;
    const blob = await resp.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : clean);
      reader.onerror = () => resolve(clean);
      reader.readAsDataURL(blob);
    });
  } catch {
    return clean;
  }
}

async function loadImageToCanvas(imageUrl: string): Promise<HTMLCanvasElement> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('当前非浏览器环境，无法执行 Canvas 图像裁切');
  }
  const safeSrc = await resolveSafeCanvasImageSrc(imageUrl);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = Math.max(1, img.naturalWidth || img.width);
      const h = Math.max(1, img.naturalHeight || img.height);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('无法创建 Canvas 2D 上下文'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas);
    };
    img.onerror = () => reject(new Error('图片加载失败，无法执行自动抠图'));
    img.src = safeSrc;
  });
}

function processCanvasMattingAndTrim(
  sourceCanvas: HTMLCanvasElement,
  mode: AssetMattingMode,
  isDarkTheme: boolean
): { url: string; width: number; height: number; appliedMode: AssetMattingMode } {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const ctx = sourceCanvas.getContext('2d');
  if (!ctx) {
    return {
      url: sourceCanvas.toDataURL('image/png'),
      width: w,
      height: h,
      appliedMode: 'none',
    };
  }

  const imageData = ctx.getImageData(0, 0, w, h);
  const srcPixels = imageData.data;

  let appliedMode: AssetMattingMode = mode;
  let processedPixels: Uint8ClampedArray = srcPixels;

  if (mode !== 'none') {
    if (hasExistingTransparency(srcPixels, w, h)) {
      appliedMode = 'none';
    } else {
      if (mode === 'auto') {
        const cornerIsDark = detectCornerIsDarkBackground(srcPixels, w, h);
        appliedMode = cornerIsDark || isDarkTheme ? 'black_glow' : 'flood_light';
        if (!cornerIsDark && isDarkTheme) {
          appliedMode = 'flood_light';
        }
      }
      processedPixels =
        appliedMode === 'black_glow'
          ? matteBlackGlowPixels(srcPixels, w, h)
          : matteFloodFillLightPixels(srcPixels, w, h);
    }
  }

  const bounds = computeTightContentBounds(processedPixels, w, h, 14, 6);
  const outCanvas = document.createElement('canvas');
  outCanvas.width = bounds.width;
  outCanvas.height = bounds.height;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    return {
      url: sourceCanvas.toDataURL('image/png'),
      width: w,
      height: h,
      appliedMode,
    };
  }

  const workCanvas = document.createElement('canvas');
  workCanvas.width = w;
  workCanvas.height = h;
  const workCtx = workCanvas.getContext('2d');
  if (workCtx) {
    const outImgData = new ImageData(new Uint8ClampedArray(processedPixels), w, h);
    workCtx.putImageData(outImgData, 0, 0);
    outCtx.drawImage(
      workCanvas,
      bounds.x,
      bounds.y,
      bounds.width,
      bounds.height,
      0,
      0,
      bounds.width,
      bounds.height
    );
  }

  return {
    url: outCanvas.toDataURL('image/png'),
    width: bounds.width,
    height: bounds.height,
    appliedMode,
  };
}

/**
 * 对单张图片（如封面艺术字）执行自动去底抠图 + 紧致裁边，返回透明 PNG DataURL
 */
export async function matteSingleImageDataUrl(
  imageUrl: string,
  mode: AssetMattingMode = 'auto',
  isDarkTheme = false
): Promise<{ url: string; width: number; height: number; appliedMode: AssetMattingMode }> {
  if (typeof document === 'undefined') {
    return { url: imageUrl, width: 1024, height: 576, appliedMode: 'none' };
  }
  const canvas = await loadImageToCanvas(imageUrl);
  return processCanvasMattingAndTrim(canvas, mode, isDarkTheme);
}

/**
 * 将 2x2 / 3x2 多元件资产图集均分裁切，并对每个格栅分别执行自动去底与紧致裁边
 */
export async function sliceAndMatteSpriteSheet(
  sheetUrl: string,
  options: {
    cols: number;
    rows: number;
    cellKeys: AssetKitSlotKey[];
    cellLabels: Record<AssetKitSlotKey, string>;
    mattingMode: AssetMattingMode;
    isDarkTheme: boolean;
  }
): Promise<Partial<Record<AssetKitSlotKey, SlicedKitAsset>>> {
  const fullCanvas = await loadImageToCanvas(sheetUrl);
  const fullW = fullCanvas.width;
  const fullH = fullCanvas.height;
  const cellW = fullW / Math.max(1, options.cols);
  const cellH = fullH / Math.max(1, options.rows);

  // 向内安全收缩 2.5%，避免邻格边缘像素互相串格
  const insetX = Math.max(2, Math.round(cellW * 0.025));
  const insetY = Math.max(2, Math.round(cellH * 0.025));
  const cropW = Math.max(16, Math.floor(cellW - insetX * 2));
  const cropH = Math.max(16, Math.floor(cellH - insetY * 2));

  const results: Partial<Record<AssetKitSlotKey, SlicedKitAsset>> = {};
  const now = new Date().toISOString();

  options.cellKeys.forEach((key, idx) => {
    const col = idx % options.cols;
    const row = Math.floor(idx / options.cols);
    if (row >= options.rows) return;

    const sx = Math.round(col * cellW + insetX);
    const sy = Math.round(row * cellH + insetY);

    const cellCanvas = document.createElement('canvas');
    cellCanvas.width = cropW;
    cellCanvas.height = cropH;
    const cellCtx = cellCanvas.getContext('2d');
    if (!cellCtx) return;

    cellCtx.drawImage(fullCanvas, sx, sy, cropW, cropH, 0, 0, cropW, cropH);
    const matted = processCanvasMattingAndTrim(
      cellCanvas,
      options.mattingMode,
      options.isDarkTheme
    );

    results[key] = {
      key,
      label: options.cellLabels[key] || key,
      url: matted.url,
      width: matted.width,
      height: matted.height,
      mattingMode: matted.appliedMode,
      updatedAt: now,
    };
  });

  return results;
}
