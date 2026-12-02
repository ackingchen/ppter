import { describe, expect, it } from 'vitest';
import { THEME_TEMPLATES } from '@/mocks/templates';
import { normalizeSlideFromLLM } from '@/schemas/deck.schema';
import {
  buildSvgWidget,
  executeAgentTool,
  inspectSlideComposition,
  searchMaterialsForAgent,
} from '@/services/agent-tools';
import type { Slide } from '@/types/deck';
import type { MaterialSource } from '@/types/project';

const MOCK_MATERIALS: MaterialSource[] = [
  {
    id: 'src_1',
    name: '紫阳茶园低空研学报告.pdf',
    fileType: 'pdf',
    fileSize: 2048,
    status: 'ready',
    createdAt: '2026-12-02T00:00:00Z',
    chunks: [
      {
        id: 'chk_1',
        sourceId: 'src_1',
        title: '高光谱病虫害监测与 QGIS 分析',
        pageOrSection: 'P3',
        content: '利用多旋翼无人机搭载高光谱设备扫描 1200 亩茶园，通过 QGIS 的 QLSU 与 SCP 插件定量分析病虫害分布与碳汇指标。',
        keyMetrics: ['1200 亩', 'QLSU', 'SCP 插件'],
        selected: true,
      },
      {
        id: 'chk_2',
        sourceId: 'src_1',
        title: '三段式运营与试运营指标',
        pageOrSection: 'P5',
        content: '试运营期间对接 1-2 家合作学校，每批服务 30-50 人，数据处理环节时长 60 分钟。',
        keyMetrics: ['30-50 人', '60 分钟'],
        selected: true,
      },
    ],
  },
];

describe('Built-in PPT Agent Tools & Layered Composition', () => {
  it('searches materials accurately by Chinese and ASCII tokens', () => {
    const hits = searchMaterialsForAgent(MOCK_MATERIALS, 'QGIS 碳汇 1200', 2);
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0].chunkId).toBe('chk_1');
    expect(hits[0].content).toContain('SCP 插件');
  });

  it('builds single-line, single-quoted valid SVG widgets for every preset kind', () => {
    const theme = THEME_TEMPLATES[1];
    const kinds = [
      'dot_grid_bg',
      'concentric_rings',
      'diagonal_band',
      'flow_arrow',
      'curved_up_arrow',
      'vs_badge',
      'ring_gauge',
      'funnel_3step',
      'timeline_bar',
      'icon_badge',
    ] as const;

    for (const kind of kinds) {
      const res = buildSvgWidget({ kind, label: 'VS', percent: 86, iconType: 'shield' }, theme);
      expect(res.svgCode).toMatch(/^<svg\b/);
      expect(res.svgCode).toContain("viewBox='");
      expect(res.svgCode).not.toContain('"');
      expect(res.svgCode).not.toContain('\n');
    }
  });

  it('rewards purposeful visual layering while flagging foreground text collisions and sparse pages', () => {
    // 良性叠层：底层点阵 SVG + 主图 + 错位辅图 + 悬浮压图卡 + 骑缝徽章 + 分离的前景文本
    const layeredReport = inspectSlideComposition([
      { type: 'svg', name: '点阵底纹', x: 920, y: 120, width: 320, height: 220, zIndex: 3, opacity: 0.2 },
      { type: 'image', name: '主图', x: 56, y: 162, width: 460, height: 340, zIndex: 16 },
      { type: 'image', name: '叠压辅图', x: 240, y: 390, width: 340, height: 260, zIndex: 24 },
      { type: 'shape', name: '悬浮指标卡', x: 76, y: 490, width: 240, height: 120, zIndex: 32 },
      { type: 'svg', name: '骑缝徽章', x: 280, y: 480, width: 48, height: 48, zIndex: 35 },
      { type: 'shape', name: '右大卡片', x: 610, y: 162, width: 614, height: 498, zIndex: 8 },
      { type: 'text', name: '标题', x: 56, y: 64, width: 800, height: 54, zIndex: 45, opacity: 1 },
      { type: 'text', name: '右内容', x: 640, y: 200, width: 540, height: 220, zIndex: 46, opacity: 1 },
    ]);
    expect(layeredReport.layeredOverlapCount).toBeGreaterThanOrEqual(3);
    expect(layeredReport.foregroundTextConflictCount).toBe(0);
    expect(layeredReport.passed).toBe(true);

    // 两个前景可读文本框相撞必须报错
    const textCollision = inspectSlideComposition([
      { type: 'text', name: '段落A', x: 100, y: 200, width: 420, height: 200, opacity: 1 },
      { type: 'text', name: '段落B', x: 120, y: 220, width: 420, height: 200, opacity: 1 },
    ]);
    expect(textCollision.foregroundTextConflictCount).toBe(1);
    expect(textCollision.passed).toBe(false);
    expect(textCollision.issues.some((msg) => msg.includes('前景可读文本发生重叠冲突'))).toBe(true);
  });

  it('mutates slide elements via tool handler and preserves zIndex layering for floating shapes & watermark text', () => {
    const theme = THEME_TEMPLATES[0];
    const baseSlide: Slide = {
      id: 'sl_test',
      outlineId: 'out_1',
      order: 1,
      roleType: 'content',
      title: '测试页',
      background: { type: 'solid', solidColor: '#ffffff' },
      speakerNotes: '',
      elements: [
        {
          id: 'img_main',
          type: 'image',
          name: '主图',
          x: 56,
          y: 160,
          width: 480,
          height: 360,
          rotation: 0,
          zIndex: 20,
          opacity: 1,
          locked: false,
          hidden: false,
          sourceMode: 'placeholder',
          placeholderMeta: {
            role: 'photo',
            prompt: '茶园无人机航拍图',
            styleHint: 'minimal',
            boundDataContext: [],
            boundChunkIds: [],
            aspectRatioLabel: '4:3',
          },
          generationStatus: 'idle',
          candidates: [],
          crop: { objectFit: 'cover', focalPointX: 0.5, focalPointY: 0.5, scale: 1 },
          cornerRadius: 8,
          overlay: { enabled: false, color: '#000', opacity: 0.3 },
        },
      ],
    };

    let updatedSlide: Slide | null = null;
    const widget = buildSvgWidget({ kind: 'dot_grid_bg' }, theme);
    const execRes = executeAgentTool(
      'mutate_slide_elements',
      {
        addElements: [
          {
            type: 'svg',
            id: 'deco_dots',
            name: '点阵底纹',
            x: 920,
            y: 140,
            width: 300,
            height: 200,
            zIndex: 3,
            opacity: 0.2,
            svgCode: widget.svgCode,
          },
          {
            type: 'shape',
            id: 'float_card',
            name: '悬浮压图卡',
            x: 80,
            y: 420,
            width: 240,
            height: 110,
            zIndex: 32,
          },
          {
            type: 'text',
            id: 'watermark_02',
            name: '半透数字水印',
            x: 1100,
            y: 20,
            width: 120,
            height: 100,
            zIndex: 3,
            opacity: 0.1,
            text: '02',
            fontSize: 88,
          },
        ],
      },
      {
        materials: MOCK_MATERIALS,
        theme,
        currentSlide: baseSlide,
        onSlideMutated: (next) => {
          updatedSlide = next;
        },
      }
    );

    expect(updatedSlide).not.toBeNull();
    expect(execRes.summary).toContain('+3');
    const normalized = normalizeSlideFromLLM(updatedSlide!);
    const img = normalized.elements.find((e) => e.id === 'img_main')!;
    const floatCard = normalized.elements.find((e) => e.id === 'float_card')!;
    const watermark = normalized.elements.find((e) => e.id === 'watermark_02')!;
    const decoDots = normalized.elements.find((e) => e.id === 'deco_dots')!;

    expect(floatCard.zIndex).toBe(32);
    expect(floatCard.zIndex).toBeGreaterThan(img.zIndex);
    expect(watermark.zIndex).toBeLessThanOrEqual(12);
    expect(decoDots.zIndex).toBeLessThanOrEqual(12);
  });

  it('returns LearnedStyleProfile and matches Chinese blueprints accurately in inspect_template_layouts', () => {
    const themeWithStyle = {
      ...THEME_TEMPLATES[0],
      styleProfile: {
        aestheticName: '精密蓝图数据风',
        moodKeywords: ['precision blueprint', 'clean Swiss grid'],
        paletteRule: '白底配深蓝强调',
        cardChromeStyle: '窄圆角 6px 精密边框',
        svgMotifStyle: '点阵与刻度弧线',
        imageArtDirection: 'clean architectural blueprint aesthetic',
        typographyStyle: '等宽数据配无衬线标题',
      },
      skillReference: {
        slug: 'blueprint-pro',
        name: '科技蓝图模板',
        introSummary: '高精密数据分析风格',
        visualElements: '点阵、刻度环、蓝白细线',
        editingRules: [],
        typeScale: [{ level: 1, sizePt: 36 }],
        layoutCatalog: [
          {
            slideNumber: 1,
            role: 'cover',
            layout: '居中主视觉',
            useFor: '封面页',
            structureHint: '主副标题',
          },
          {
            slideNumber: 4,
            role: 'content',
            layout: '左 KPI 大数字 + 右侧折线趋势图',
            useFor: '数据增长与业绩指标分析',
            structureHint: '3 组指标区',
          },
        ],
      },
    };

    const res = executeAgentTool(
      'inspect_template_layouts',
      { roleType: 'data' },
      {
        materials: MOCK_MATERIALS,
        theme: themeWithStyle,
      }
    );

    const out = res.output as {
      styleProfile?: { aestheticName?: string };
      blueprints?: Array<{ slideNumber: number; useFor: string }>;
    };
    expect(res.summary).toContain('精密蓝图数据风');
    expect(out.styleProfile?.aestheticName).toBe('精密蓝图数据风');
    expect(out.blueprints?.[0]?.slideNumber).toBe(4);
  });
});
