import { describe, expect, it } from 'vitest';
import { normalizeSlideFromLLM, sanitizeSvgCode } from '@/schemas/deck.schema';
import { extractJsonFromLLMText } from '../real-agent-engine';
import {
  buildOutlineUserPrompt,
  buildLayoutUserPrompt,
} from '../builtin-prompts';
import {
  buildThemeFromGordenSkill,
  buildThemeFromReferenceImages,
  buildThemeFromTemplateSummaryWithImages,
  chunkSlotsIntoBatches,
  compactPagesForSelection,
  estimateVisualWidth,
  extractEditableSlotsForSlides,
  normalizeGordenEdits,
  pickPrimaryBlueprintForSlide,
  pickReferenceLayoutsForRole,
  type GordenTemplateDetail,
  type PageSlotsGroup,
} from '../gorden-skill-service';

const MOCK_DETAIL: GordenTemplateDetail = {
  slug: 'minimal-business-summary',
  name: '简约商务总结汇报',
  slide_count: 3,
  aspect: '16:9',
  skip_pages: [2],
  pages: [
    {
      slide_number: 1,
      role: 'cover',
      layout: '居中标题',
      use_for: '封面页',
      text_slots: [
        {
          slot_id: 'cover_title',
          role: '主标题',
          address: { shape_id: 10, paragraph: 0 },
          current_text: '工作总结',
          max_chars: 18,
          level: 1,
          editable: true,
        },
        {
          slot_id: 'decor_num',
          role: '装饰数字',
          address: { shape_id: 11, paragraph: 0 },
          current_text: '01',
          editable: false,
        },
      ],
    },
    {
      slide_number: 2,
      role: 'template_promo',
      layout: '推广页',
      use_for: '禁止选用',
      text_slots: [],
    },
    {
      slide_number: 3,
      role: 'content',
      layout: '三列卡片',
      use_for: '核心业务进展',
      text_slots: [
        {
          slot_id: 'p3_title',
          role: '页面标题',
          address: { shape_id: 21, paragraph: 0 },
          current_text: '业务进展',
          max_chars: 20,
          level: 2,
          editable: true,
        },
      ],
    },
  ],
};

describe('gorden-skill-service pure helpers', () => {
  it('computes CJK + ASCII + space visual width accurately', () => {
    expect(estimateVisualWidth('中文')).toBe(2);
    expect(estimateVisualWidth('AI PPT')).toBe(2.85);
    expect(estimateVisualWidth('2026 年度汇报')).toBe(6.35);
  });

  it('filters skip_pages and template_promo when compacting pages', () => {
    const compacted = compactPagesForSelection(MOCK_DETAIL);
    expect(compacted).toHaveLength(2);
    expect(compacted.map((p) => p.slide_number)).toEqual([1, 3]);
    expect(compacted[0].editable_slots_count).toBe(1);
  });

  it('extracts only editable slots for selected slides', () => {
    const extracted = extractEditableSlotsForSlides(MOCK_DETAIL, [1, 3]);
    expect(extracted).toHaveLength(2);
    expect(extracted[0].slots.map((s) => s.slot_id)).toEqual(['cover_title']);
    expect(extracted[1].slots.map((s) => s.slot_id)).toEqual(['p3_title']);
  });

  it('normalizes Mode A edits, strips trailing ellipsis, and deduplicates by last edit', () => {
    const edits = normalizeGordenEdits(
      {
        edits: [
          { slide: 1, slot_id: 'cover_title', new_text: '旧标题' },
          { slide: 1, slot_id: 'cover_title', new_text: '低空茶园研学汇报...' },
          { slide: 2, slot_id: 'ignored', new_text: '不应入选的页面' },
          { slide: 3, slot_id: 'p3_title', new_text: '三段式标准化运营体系…' },
        ],
      },
      MOCK_DETAIL,
      [1, 3],
      false
    );

    expect(edits).toEqual([
      { slide: 1, slot_id: 'cover_title', new_text: '低空茶园研学汇报' },
      { slide: 3, slot_id: 'p3_title', new_text: '三段式标准化运营体系' },
    ]);
  });

  it('normalizes Mode B custom edits using explicit shape/paragraph address', () => {
    const edits = normalizeGordenEdits(
      [
        {
          slide: 1,
          slot_id: 'cover_title',
          new_text: '2026 茶旅融合路演',
        },
      ],
      MOCK_DETAIL,
      [1],
      true
    );

    expect(edits).toEqual([
      {
        slide: 1,
        address: { shape_id: 10, paragraph: 0 },
        expected_text: '工作总结',
        new_text: '2026 茶旅融合路演',
      },
    ]);
  });

  it('chunks pages by slot budget and splits dense single slides safely', () => {
    const makeSlots = (slide: number, count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        slot_id: `s${slide}_slot_${idx}`,
        current_text: `txt_${idx}`,
      }));

    const pages: PageSlotsGroup[] = [
      { slide: 1, role: 'cover', use_for: '', slots: makeSlots(1, 5) },
      { slide: 2, role: 'content', use_for: '', slots: makeSlots(2, 12) },
      { slide: 3, role: 'content', use_for: '', slots: makeSlots(3, 65) },
      { slide: 4, role: 'ending', use_for: '', slots: makeSlots(4, 4) },
    ];

    const batches = chunkSlotsIntoBatches(pages, 28, 2);
    // Expected: [p1+p2 (17 slots)], [p3 slice 0..28], [p3 slice 28..56], [p3 slice 56..65], [p4 (4 slots)]
    expect(batches).toHaveLength(5);
    expect(batches[0].map((p) => p.slide)).toEqual([1, 2]);
    expect(batches[1][0].slots).toHaveLength(28);
    expect(batches[2][0].slots).toHaveLength(28);
    expect(batches[3][0].slots).toHaveLength(9);
    expect(batches[4].map((p) => p.slide)).toEqual([4]);

    const totalSlots = batches
      .flatMap((b) => b)
      .reduce((sum, p) => sum + p.slots.length, 0);
    expect(totalSlots).toBe(5 + 12 + 65 + 4);
  });

  it('builds ThemeConfig with skillReference and injects blueprints into prompts without leaking raw template copy', () => {
    const richDetail: GordenTemplateDetail = {
      ...MOCK_DETAIL,
      theme_colors: ['#1F3A93', '#E11D48', '#FFFFFF', '#F1F5F9'],
      fonts: { cn: '微软雅黑', en: 'Inter' },
      type_scale: [
        { level: 1, size_pt: 36 },
        { level: 2, size_pt: 24 },
        { level: 3, size_pt: 14 },
      ],
      pages: [
        ...MOCK_DETAIL.pages,
        {
          slide_number: 4,
          role: 'content',
          layout: '左侧关键指标卡片 + 右侧横向对比数据条',
          use_for: '数据表现与业绩对比分析',
          text_slots: [
            {
              slot_id: 'p4_title',
              role: '主标题',
              position: '顶部左侧',
              address: { shape_id: 30, paragraph: 0 },
              current_text: '占位公司年度营收增长',
              editable: true,
            },
          ],
        },
      ],
    };

    const theme = buildThemeFromGordenSkill(
      richDetail,
      '# 汇报救命合辑\n\n## 一句话\n深蓝商务风全场景汇报模板\n\n## 风格标签\n- 整体风格：**商务 / 高级 / 结构清晰**'
    );

    expect(theme.id).toBe('gorden_minimal-business-summary');
    expect(theme.name).toContain('视觉参考');
    expect(theme.colors.primary).toBe('#1f3a93');
    expect(theme.colors.background).toBe('#ffffff');
    expect(theme.skillReference).toBeDefined();
    // 跳过 skip_pages=2 (template_promo)
    expect(theme.skillReference!.layoutCatalog).toHaveLength(3);
    // structureHint 不泄露原模板具体示例文本
    expect(
      theme.skillReference!.layoutCatalog.every(
        (bp) => !bp.structureHint.includes('占位公司年度营收增长')
      )
    ).toBe(true);

    const dataRefs = pickReferenceLayoutsForRole(theme.skillReference!, 'data', 2);
    expect(dataRefs[0].useFor).toContain('数据表现');

    const outlinePrompt = buildOutlineUserPrompt(
      '茶园低空研学资料',
      {
        prompt: '介绍低空茶园研学项目',
        targetPageCount: 8,
        audience: '比赛评委',
        tone: 'persuasive',
        density: 'balanced',
        language: 'zh-CN',
      },
      theme
    );
    expect(outlinePrompt).toContain('参考风格灵感');
    expect(outlinePrompt).toContain('100% 来源于下方【用户输入需求】与【参考资料片段】');

    const layoutPrompt = buildLayoutUserPrompt(
      {
        id: 's1',
        order: 0,
        roleType: 'data',
        title: '核心研学转化指标',
        keyTakeaway: '试点学校转化表现突出',
        bullets: ['试点学校 2 家'],
        boundChunkIds: [],
        visualHints: [],
        speakerNotes: '',
      },
      0,
      8,
      '试点学校 2 家',
      theme
    );
    expect(layoutPrompt).toContain('模板风格灵感与美学约束');
    expect(layoutPrompt).toContain('数据表现与业绩对比分析');
    expect(layoutPrompt).not.toContain('"layoutCatalog"');

    const refTheme = buildThemeFromReferenceImages('麦肯锡视觉参考', [
      'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    ]);
    expect(refTheme.referenceImages).toHaveLength(1);
    const imgOutlinePrompt = buildOutlineUserPrompt(
      '资料原文',
      {
        prompt: '做路演汇报',
        targetPageCount: 6,
        audience: '评委',
        tone: 'persuasive',
        density: 'balanced',
        language: 'zh-CN',
      },
      refTheme
    );
    expect(imgOutlinePrompt).toContain('多模态模板截图视觉参考指令');
    expect(imgOutlinePrompt).not.toContain('data:image/jpeg;base64');

    const imgLayoutPrompt = buildLayoutUserPrompt(
      {
        id: 's2',
        order: 1,
        roleType: 'content',
        title: '核心方案',
        keyTakeaway: '三步闭环',
        bullets: ['方向一'],
        boundChunkIds: [],
        visualHints: [],
      },
      1,
      6,
      '原文内容',
      refTheme
    );
    expect(imgLayoutPrompt).toContain('多模态视觉参考截图创作指令');
    expect(imgLayoutPrompt).toContain('按截图风格手绘多组原生 SVG');
    expect(imgLayoutPrompt).not.toContain('data:image/jpeg;base64');
  });

  it('de-templates layout prompt with SVG vector guidance & previousLayouts anti-repetition, and sanitizes SVG elements', () => {
    const theme = buildThemeFromGordenSkill(
      MOCK_DETAIL,
      '# 麦肯锡风\n\n## 一句话\n咨询结构模板',
      undefined,
      {
        masterChrome: {
          headerTitleZone: { x: 32, y: 24, w: 480, h: 48, fontSize: 28 },
          headerDivider: { x: 32, y: 78, w: 1216, h: 3, color: '#a52524' },
          accentSummary: '顶部全宽细分隔线、模块化结构卡片',
        },
        wireframes: {
          '3': {
            slideNumber: 3,
            blocks: [
              { kind: 'divider', x: 32, y: 78, w: 1216, h: 3, stroke: '#a52524' },
              { kind: 'card', x: 40, y: 120, w: 380, h: 480, fill: '#f8fafc' },
              { kind: 'visual_zone', x: 460, y: 120, w: 760, h: 480 },
            ],
          },
        },
      }
    );

    expect(theme.skillReference?.masterChrome?.headerDivider?.h).toBe(3);

    const exactBp = pickPrimaryBlueprintForSlide(theme.skillReference!, {
      roleType: 'content',
      templateSlideNumber: 3,
    });
    expect(exactBp?.slideNumber).toBe(3);

    const layoutPrompt = buildLayoutUserPrompt(
      {
        id: 's3',
        order: 2,
        roleType: 'content',
        title: '三阶段落地架构',
        keyTakeaway: '分阶段协同推进',
        bullets: ['阶段一', '阶段二'],
        boundChunkIds: [],
        visualHints: [],
        speakerNotes: '',
        templateSlideNumber: 3,
      },
      2,
      6,
      '阶段一、阶段二实证数据',
      theme,
      ['第2页[content] 课程介绍: 3个容器/线条、1个AI配图占位(右侧)']
    );
    expect(layoutPrompt).toContain('type: "svg"');
    expect(layoutPrompt).toContain('前面页已使用的构图');
    expect(layoutPrompt).toContain('第2页[content]');
    expect(layoutPrompt).toContain('严禁连续两页使用相同布局');

    const safeSvg = sanitizeSvgCode(
      `<svg width="120" height="60" onload="alert(1)"><script>evil()</script><path d='M0,30 L100,30' stroke='#c00000'/></svg>`
    );
    expect(safeSvg).not.toContain('<script');
    expect(safeSvg).not.toContain('onload');
    expect(safeSvg).toContain('viewBox="0 0 120 60"');
    expect(safeSvg).toContain('xmlns="http://www.w3.org/2000/svg"');

    const parsedRaw = extractJsonFromLLMText<{ elements: Array<{ type: string; svgCode: string }> }>(
      `{"elements":[{"type":"svg","svgCode":"<svg viewBox='0 0 100 40'>\n<path d='M0,20 L90,20' stroke='#c00000'/>\n</svg>"}]}`
    );
    expect(parsedRaw.elements[0].type).toBe('svg');
    expect(parsedRaw.elements[0].svgCode).toContain('<path');

    const normalized = normalizeSlideFromLLM({
      id: 'sl_1',
      outlineId: 'out_1',
      order: 0,
      roleType: 'content',
      title: 'Test',
      speakerNotes: '',
      background: { type: 'solid', solidColor: '#ffffff' },
      elements: [
        {
          id: 'div_h',
          type: 'shape',
          name: '顶部分隔线',
          x: 32,
          y: 78,
          width: 1216,
          height: 3,
          rotation: 0,
          zIndex: 5,
          opacity: 1,
          locked: false,
          hidden: false,
          shapeKind: 'rect',
          fillColor: '#a52524',
          strokeColor: 'transparent',
          strokeWidth: 0,
        },
        {
          id: 'bar_v',
          type: 'shape',
          name: '卡片左竖线',
          x: 40,
          y: 120,
          width: 4,
          height: 220,
          rotation: 0,
          zIndex: 6,
          opacity: 1,
          locked: false,
          hidden: false,
          shapeKind: 'rect',
          fillColor: '#2563eb',
          strokeColor: 'transparent',
          strokeWidth: 0,
        },
        {
          id: 'arr_svg',
          type: 'svg',
          name: '矢量箭头',
          x: 420,
          y: 300,
          width: 64,
          height: 36,
          rotation: 0,
          zIndex: 45,
          opacity: 1,
          locked: false,
          hidden: false,
          svgCode: `<svg viewBox='0 0 64 36'><script>x()</script><path d='M4,18 L56,18' stroke='#c00000'/></svg>`,
        },
      ],
    });
    expect(normalized.elements[0].height).toBe(3);
    expect(normalized.elements[1].width).toBe(4);
    expect(normalized.elements[2].type).toBe('svg');
    expect(normalized.elements[2].zIndex).toBeLessThanOrEqual(38);
    if (normalized.elements[2].type === 'svg') {
      expect(normalized.elements[2].svgCode).not.toContain('<script');
    }
  });

  it('populates distinct LearnedStyleProfile DNA for red academic vs dark tech templates and keeps both screenshot + skillRef prompts', () => {
    const redTheme = buildThemeFromGordenSkill(
      {
        ...MOCK_DETAIL,
        slug: 'crimson-teaching',
        name: '高级红色教学图解',
        style: '红色教学科研信息图风',
        theme_colors: ['#a52524', '#18181b', '#ffffff', '#f8fafc'],
      },
      '# 高级红色教学图解\n\n## 一句话\n严谨的学院派红灰学术图解风\n\n## 风格标签\n- 极细朱红分割线、步骤编号徽章',
      undefined,
      { referenceImages: ['data:image/jpeg;base64,/9j/red'] }
    );

    const darkTheme = buildThemeFromTemplateSummaryWithImages(
      {
        slug: 'obsidian-tech',
        name: '深邃暗黑科技风',
        slideCount: 12,
        aspect: '16:9',
        style: '深色暗黑科技风',
        themeColors: ['#09090b', '#38bdf8', '#18181b', '#f8fafc'],
        fonts: { cn: 'Microsoft YaHei', en: 'Inter' },
        summary: '科技感磨砂暗夜主题',
        previewUrl: '/preview.png',
        pageRoles: { cover: [1], content: [3] },
        hasDataCharts: true,
      },
      ['data:image/jpeg;base64,/9j/dark']
    );

    const refTheme = buildThemeFromReferenceImages(
      '水彩人文风格参考',
      ['data:image/jpeg;base64,/9j/wc'],
      { primary: '#2d4a3e', accent: '#c07a50', background: '#faf6ef' }
    );

    expect(redTheme.styleProfile).toBeDefined();
    expect(redTheme.styleProfile?.aestheticName).toContain('红调');
    expect(redTheme.styleProfile?.imageArtDirection).toContain('crimson');

    expect(darkTheme.styleProfile).toBeDefined();
    expect(darkTheme.styleProfile?.aestheticName).toContain('暗黑');
    expect(darkTheme.styleProfile?.imageArtDirection).toContain('obsidian dark');
    expect(darkTheme.styleProfile?.cardChromeStyle).not.toEqual(redTheme.styleProfile?.cardChromeStyle);

    expect(refTheme.styleProfile).toBeDefined();
    expect(refTheme.styleProfile?.aestheticName).toContain('水彩');

    // 同时具备 referenceImages 与 skillReference 时不再互斥丢失
    const combinedOutlinePrompt = buildOutlineUserPrompt(
      '茶园资料',
      {
        prompt: '低空茶园研学',
        targetPageCount: 6,
        audience: '评委',
        tone: 'persuasive',
        density: 'balanced',
        language: 'zh-CN',
      },
      redTheme
    );
    expect(combinedOutlinePrompt).toContain('多模态模板截图视觉参考指令');
    expect(combinedOutlinePrompt).toContain('已学习的模板视觉风格基因');
    expect(combinedOutlinePrompt).toContain('参考风格灵感');

    const combinedLayoutPrompt = buildLayoutUserPrompt(
      {
        id: 's_comb',
        order: 1,
        roleType: 'content',
        title: '核心教学架构',
        keyTakeaway: '三阶段递进',
        bullets: ['阶段一'],
        boundChunkIds: [],
        visualHints: [],
      },
      1,
      6,
      '茶园资料',
      redTheme
    );
    expect(combinedLayoutPrompt).toContain('已学习的模板视觉风格基因');
    expect(combinedLayoutPrompt).toContain('多模态视觉参考截图创作指令');
    expect(combinedLayoutPrompt).toContain('模板风格灵感与美学约束');
  });
});
