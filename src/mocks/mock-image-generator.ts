import type { ImageCandidate, PlaceholderRole, ThemeConfig } from '@/types/deck';
import type { VisualArtPresetId } from '@/stores/image-gen.store';

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function encodeSvgToDataUrl(svg: string): string {
  const utf8 = encodeURIComponent(svg).replace(/%([0-9A-F]{2})/g, (_, p1) =>
    String.fromCharCode(parseInt(p1, 16))
  );
  return `data:image/svg+xml;base64,${btoa(utf8)}`;
}

function extractNumbers(items: string[]): Array<{ label: string; value: number; raw: string }> {
  const parsed: Array<{ label: string; value: number; raw: string }> = [];
  for (const item of items.slice(0, 4)) {
    const match = item.match(/([\d.]+)/);
    const val = match ? parseFloat(match[1]) : 45 + parsed.length * 18;
    const label = item.replace(/[:：].*$/, '').slice(0, 12);
    parsed.push({
      label: label || `指标 ${parsed.length + 1}`,
      value: Number.isFinite(val) ? val : 50,
      raw: item.slice(0, 22),
    });
  }
  if (parsed.length === 0) {
    return [
      { label: 'Q1', value: 42, raw: 'Q1: 42%' },
      { label: 'Q2', value: 64, raw: 'Q2: 64%' },
      { label: 'Q3', value: 86, raw: 'Q3: 86%' },
      { label: 'Q4', value: 118, raw: 'Q4: 118%' },
    ];
  }
  return parsed;
}

export interface MockImageGenParams {
  role: PlaceholderRole;
  prompt: string;
  boundDataContext: string[];
  width: number;
  height: number;
  theme: ThemeConfig;
  globalStylePreset: VisualArtPresetId;
  lockThemePalette: boolean;
  variantIndex: number;
}

export function generateMockVisualCandidate(params: MockImageGenParams): ImageCandidate {
  const {
    role,
    prompt,
    boundDataContext,
    width,
    height,
    theme,
    globalStylePreset,
    lockThemePalette,
    variantIndex,
  } = params;

  const seed = hashString(`${role}:${prompt}:${globalStylePreset}:${variantIndex}`);
  const w = Math.max(480, Math.round(width));
  const h = Math.max(320, Math.round(height));

  const paletteAlt = [
    ['#0f172a', '#2563eb', '#38bdf8', '#f8fafc'],
    ['#18181b', '#52525b', '#a1a1aa', '#fafafa'],
    ['#14532d', '#059669', '#34d399', '#ecfdf5'],
    ['#312e81', '#6366f1', '#a78bfa', '#eef2ff'],
  ][seed % 4];

  const cPrimary = lockThemePalette ? theme.colors.primary : paletteAlt[0];
  const cAccent = lockThemePalette ? theme.colors.accent : paletteAlt[1];
  const cSurface = lockThemePalette ? theme.colors.surface : paletteAlt[3];
  const cText = lockThemePalette ? theme.colors.textPrimary : '#09090b';

  const shiftX = ((seed % 5) - 2) * 24 + variantIndex * 35;
  const shiftY = (((seed >> 3) % 5) - 2) * 18;

  let bodySvg = '';

  if (role === 'background') {
    const isDarkTheme = theme.id === 'obsidian-pro' || variantIndex % 2 === 1;
    const bgStart = isDarkTheme ? '#09090b' : cPrimary;
    const bgEnd = isDarkTheme ? '#18181b' : cAccent;
    bodySvg = `
      <defs>
        <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${bgStart}"/>
          <stop offset="55%" stop-color="${cPrimary}"/>
          <stop offset="100%" stop-color="${bgEnd}" stop-opacity="0.88"/>
        </linearGradient>
        <radialGradient id="orb1" cx="78%" cy="22%" r="48%">
          <stop offset="0%" stop-color="${cAccent}" stop-opacity="0.55"/>
          <stop offset="100%" stop-color="${cAccent}" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="orb2" cx="20%" cy="85%" r="42%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.16"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${w}" height="${h}" fill="url(#bgGrad)"/>
      <rect width="${w}" height="${h}" fill="url(#orb1)"/>
      <rect width="${w}" height="${h}" fill="url(#orb2)"/>
      <g opacity="0.14" stroke="#ffffff" stroke-width="1" fill="none">
        <circle cx="${w * 0.78 + shiftX}" cy="${h * 0.28 + shiftY}" r="${Math.min(w, h) * 0.36}"/>
        <circle cx="${w * 0.78 + shiftX}" cy="${h * 0.28 + shiftY}" r="${Math.min(w, h) * 0.22}"/>
        <path d="M 0 ${h * 0.72} Q ${w * 0.4} ${h * 0.52} ${w} ${h * 0.76}"/>
        <path d="M 0 ${h * 0.82} Q ${w * 0.45} ${h * 0.62} ${w} ${h * 0.86}"/>
      </g>
    `;
  } else if (role === 'data_visual') {
    const metrics = extractNumbers(boundDataContext);
    const maxVal = Math.max(...metrics.map((m) => m.value), 1);
    const chartLeft = 48;
    const chartBottom = h - 68;
    const chartHeight = h - 150;
    const barGap = (w - 96) / metrics.length;
    const barWidth = Math.min(72, barGap * 0.56);

    const barsSvg = metrics
      .map((m, idx) => {
        const bh = Math.max(24, Math.round((m.value / maxVal) * chartHeight));
        const bx = Math.round(chartLeft + idx * barGap + (barGap - barWidth) / 2);
        const by = chartBottom - bh;
        const barFill = idx === metrics.length - 1 ? cAccent : cPrimary;
        const opacity = idx === metrics.length - 1 ? 1 : 0.72 + idx * 0.08;
        return `
          <rect x="${bx}" y="${by}" width="${barWidth}" height="${bh}" rx="8" fill="${barFill}" opacity="${opacity}"/>
          <text x="${bx + barWidth / 2}" y="${by - 10}" text-anchor="middle" font-family="Inter, sans-serif" font-size="14" font-weight="700" fill="${cText}">${escapeXml(m.raw.slice(0, 14))}</text>
          <text x="${bx + barWidth / 2}" y="${chartBottom + 24}" text-anchor="middle" font-family="Inter, sans-serif" font-size="12" fill="#71717a">${escapeXml(m.label)}</text>
        `;
      })
      .join('');

    bodySvg = `
      <defs>
        <linearGradient id="dvBg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${cSurface}"/>
          <stop offset="100%" stop-color="#ffffff"/>
        </linearGradient>
      </defs>
      <rect width="${w}" height="${h}" fill="url(#dvBg)"/>
      <rect x="20" y="20" width="${w - 40}" height="${h - 40}" rx="14" fill="#ffffff" stroke="${theme.colors.border}" stroke-width="1.5"/>
      <text x="44" y="54" font-family="Inter, PingFang SC, sans-serif" font-size="16" font-weight="700" fill="${cText}">AI 数据视觉图 · 绑定指标洞察 (变体 #${variantIndex + 1})</text>
      <line x1="44" y1="${chartBottom}" x2="${w - 44}" y2="${chartBottom}" stroke="${theme.colors.border}" stroke-width="1.5"/>
      ${barsSvg}
    `;
  } else if (role === 'diagram') {
    const nodes = [
      { x: w * 0.2, y: h * 0.36, title: '多源资料输入' },
      { x: w * 0.5, y: h * 0.28, title: 'LLM 大纲与占位' },
      { x: w * 0.8, y: h * 0.36, title: '生图模型精绘' },
      { x: w * 0.5, y: h * 0.72, title: '人机协同确认' },
    ];
    bodySvg = `
      <rect width="${w}" height="${h}" fill="${cSurface}"/>
      <g stroke="${cAccent}" stroke-width="2.5" stroke-dasharray="6 4" fill="none" opacity="0.75">
        <line x1="${nodes[0].x}" y1="${nodes[0].y}" x2="${nodes[1].x}" y2="${nodes[1].y}"/>
        <line x1="${nodes[1].x}" y1="${nodes[1].y}" x2="${nodes[2].x}" y2="${nodes[2].y}"/>
        <line x1="${nodes[0].x}" y1="${nodes[0].y}" x2="${nodes[3].x}" y2="${nodes[3].y}"/>
        <line x1="${nodes[3].x}" y1="${nodes[3].y}" x2="${nodes[2].x}" y2="${nodes[2].y}"/>
      </g>
      ${nodes
        .map(
          (n, idx) => `
        <g transform="translate(${n.x - 68}, ${n.y - 28})">
          <rect width="136" height="56" rx="12" fill="${idx === 1 ? cPrimary : '#ffffff'}" stroke="${cAccent}" stroke-width="2"/>
          <text x="68" y="33" text-anchor="middle" font-family="Inter, PingFang SC, sans-serif" font-size="13" font-weight="600" fill="${idx === 1 ? '#ffffff' : cText}">${n.title}</text>
        </g>`
        )
        .join('')}
    `;
  } else {
    // illustration / photo
    bodySvg = `
      <defs>
        <linearGradient id="artGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${cSurface}"/>
          <stop offset="100%" stop-color="${cAccent}" stop-opacity="0.22"/>
        </linearGradient>
        <linearGradient id="glassCard" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.88"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0.48"/>
        </linearGradient>
      </defs>
      <rect width="${w}" height="${h}" fill="url(#artGrad)"/>
      <circle cx="${w * 0.65 + shiftX * 0.6}" cy="${h * 0.42 + shiftY}" r="${Math.min(w, h) * 0.34}" fill="${cAccent}" opacity="0.25"/>
      <circle cx="${w * 0.32 - shiftX * 0.4}" cy="${h * 0.68}" r="${Math.min(w, h) * 0.24}" fill="${cPrimary}" opacity="0.18"/>
      <g transform="translate(${w * 0.16}, ${h * 0.2})">
        <rect width="${w * 0.68}" height="${h * 0.58}" rx="18" fill="url(#glassCard)" stroke="#ffffff" stroke-width="2"/>
        <rect x="28" y="28" width="${w * 0.28}" height="14" rx="7" fill="${cPrimary}" opacity="0.85"/>
        <rect x="28" y="54" width="${w * 0.44}" height="10" rx="5" fill="${cPrimary}" opacity="0.3"/>
        <rect x="28" y="${h * 0.24}" width="${w * 0.18}" height="${h * 0.22}" rx="12" fill="${cAccent}" opacity="0.85"/>
        <rect x="${42 + w * 0.18}" y="${h * 0.28}" width="${w * 0.34}" height="${h * 0.18}" rx="12" fill="${cPrimary}" opacity="0.14"/>
      </g>
      <text x="24" y="${h - 20}" font-family="Inter, sans-serif" font-size="12" fill="${cText}" opacity="0.55">AI Visual (${escapeXml(globalStylePreset)}) · Variant #${variantIndex + 1}</text>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bodySvg}</svg>`;

  return {
    id: `cand_${seed}_${variantIndex}`,
    url: encodeSvgToDataUrl(svg),
    promptUsed: prompt,
    seed,
    width: w,
    height: h,
    createdAt: new Date().toISOString(),
  };
}
