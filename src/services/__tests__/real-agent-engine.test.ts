import { describe, expect, it } from 'vitest';
import { plainTextToTipTapDoc } from '@/engine/tiptap-static-renderer';
import {
  buildCompetitionSlideFromOutlineItem,
  buildSlideFromOutlineItem,
} from '@/mocks/mock-agent-engine';
import { THEME_TEMPLATES } from '@/mocks/templates';
import {
  generateMockAssetKit,
  inferFallbackVisualDirection,
} from '@/services/asset-kit-service';
import {
  buildCompetitionLayoutUserPrompt,
  buildLayoutUserPrompt,
  buildOutlineUserPrompt,
} from '@/services/builtin-prompts';
import { splitTextIntoMaterialChunks } from '@/services/file-parser';
import {
  buildImageGenerationPrompt,
  buildMultimodalUserContent,
  extractJsonFromLLMText,
  flattenMessagesToText,
  isLocalEndpoint,
  parseMarkdownOutlineFallback,
  parseModelsListResponse,
  resolveRelevantFactsForSlide,
  resolveTargetAspectRatio,
  synthesizePageBrief,
} from '@/services/real-agent-engine';

describe('Real Agent Engine & Built-in Prompts', () => {
  it('embeds fixed JSON schema contract directly inside user prompt', () => {
    const prompt = buildOutlineUserPrompt('测试资料片段', {
      prompt: '做一份比赛路演 PPT',
      targetPageCount: 8,
      audience: '比赛评委',
      tone: 'persuasive',
      density: 'balanced',
      language: 'zh-CN',
    });

    expect(prompt).toContain('【系统强制输出协议');
    expect(prompt).toContain('"deckTitle"');
    expect(prompt).toContain('"slides"');
    expect(prompt).toContain('做一份比赛路演 PPT');
    expect(prompt).toContain('视觉提示词精细化要求');
  });

  it('injects complete theme design tokens and layout anti-clipping rules into layout prompt', () => {
    const theme = THEME_TEMPLATES[1]; // cobalt-tech
    const layoutPrompt = buildLayoutUserPrompt(
      {
        id: 'out_2',
        order: 1,
        roleType: 'content',
        title: '核心架构方案',
        keyTakeaway: '三层解耦保证高可用',
        bullets: ['第一层感知', '第二层分析', '第三层呈现'],
        boundChunkIds: [],
        visualHints: [{ role: 'diagram', description: '三层架构示意图' }],
      },
      1,
      8,
      '核心指标：效率提升 60%',
      theme
    );

    expect(layoutPrompt).toContain(theme.colors.primary);
    expect(layoutPrompt).toContain(theme.colors.accent);
    expect(layoutPrompt).toContain('字体层级与防文字遮挡铁律');
    expect(layoutPrompt).toContain('80~150');
  });

  it('parses Markdown outlines as a fallback when model ignores JSON instructions', () => {
    const md = `# 《智瞰茶境·数绘绿韵》路演PPT方案

## P1 | 封面
- **主标题**：智瞰茶境 · 数绘绿韵
- **副标题**：低空经济赋能茶园研学旅行
- **一句话主张**：让每一片茶叶成为可飞、可看、可算的风景

## P2 | 行业痛点与市场机会
- 传统茶旅同质化严重
- 缺乏数字化沉浸式体验与精准数据支撑

## P3 | 商业模式与财务增长
- B2B 景区合作 + B2C 研学门票双轮驱动
- 预计首年营收突破 1200 万元`;

    const parsed = parseMarkdownOutlineFallback(md);
    expect(parsed).not.toBeNull();
    expect(parsed?.deckTitle).toBe('《智瞰茶境·数绘绿韵》路演PPT方案');
    expect(parsed?.slides).toHaveLength(3);
    expect(parsed?.slides[0].roleType).toBe('cover');
    expect(parsed?.slides[0].title).toBe('智瞰茶境 · 数绘绿韵');
    expect(parsed?.slides[2].roleType).toBe('ending'); // last slide fallback or data
  });

  it('extracts plain JSON, markdown-fenced JSON, and think-wrapped JSON cleanly', () => {
    expect(extractJsonFromLLMText<{ a: number }>('{"a": 42}')).toEqual({ a: 42 });

    const fenced = 'Here is the result:\n```json\n{"deckTitle":"Test","slides":[]}\n```';
    expect(extractJsonFromLLMText<{ deckTitle: string }>(fenced).deckTitle).toBe('Test');

    const withThink =
      '<think>analyzing prompt and materials...</think>\n```json\n[{"id":"1","x":10}]\n```';
    expect(extractJsonFromLLMText<Array<{ id: string; x: number }>>(withThink)).toEqual([
      { id: '1', x: 10 },
    ]);
  });

  it('repairs trailing commas and handles unclosed markdown fences', () => {
    const trailing = '{"items": [1, 2, 3,], "ok": true,}';
    expect(extractJsonFromLLMText<{ items: number[]; ok: boolean }>(trailing)).toEqual({
      items: [1, 2, 3],
      ok: true,
    });

    const unclosedFence = '```json\n{"deckTitle": "Unclosed", "slides": []}';
    expect(extractJsonFromLLMText<{ deckTitle: string }>(unclosedFence).deckTitle).toBe('Unclosed');
  });

  it('throws descriptive errors with snippet preview on empty or non-JSON outputs', () => {
    expect(() => extractJsonFromLLMText('   ')).toThrow('模型返回内容为空');
    expect(() => extractJsonFromLLMText('当然可以，以下是第1页大纲：封面页')).toThrow(
      '返回片段：当然可以，以下是第1页大纲：封面页'
    );
  });

  it('detects localhost and 127.0.0.1 endpoints accurately', () => {
    expect(isLocalEndpoint('http://127.0.0.1:11434/v1')).toBe(true);
    expect(isLocalEndpoint('http://localhost:8000/api')).toBe(true);
    expect(isLocalEndpoint('https://api.openai.com/v1')).toBe(false);
  });

  it('parses OpenAI and Gemini style /models responses into sorted unique model IDs', () => {
    expect(
      parseModelsListResponse({
        data: [{ id: 'gpt-4o-mini' }, { id: 'deepseek-chat' }, { id: 'gpt-4o-mini' }],
      })
    ).toEqual(['deepseek-chat', 'gpt-4o-mini']);

    expect(
      parseModelsListResponse({
        models: [{ name: 'models/gemini-2.5-flash' }, { id: 'imagen-3.0-generate-002' }],
      })
    ).toEqual(['gemini-2.5-flash', 'imagen-3.0-generate-002']);
  });

  it('extracts real document chunks without fabricating fake metrics', () => {
    const chunks = splitTextIntoMaterialChunks(
      'doc_1',
      '紫阳茶园研学项目介绍\n\n本项目依托 1200 亩高山生态茶园，年接待研学人数预计达到 3.5 万次，打造低空文旅示范样板。',
      'Word 段落'
    );
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0].content).toContain('紫阳茶园');
    expect(chunks[0].keyMetrics).not.toContain('核心指标 +35%');
    expect(chunks[0].keyMetrics).not.toContain('效率提升 2.4x');
    expect(chunks[0].keyMetrics).toEqual(['1200 亩', '3.5 万']);
  });

  it('allows text on demand for data_visual/diagram/labeled prompts while keeping pure backgrounds text-free', () => {
    const theme = THEME_TEMPLATES[0];
    const bgPrompt = buildImageGenerationPrompt(
      {
        role: 'background',
        prompt: 'Misty mountain tea plantation aerial shot with soft morning light',
        boundDataContext: [],
      },
      theme,
      { globalStylePreset: 'photo-cinematic', lockThemePalette: false }
    );
    expect(bgPrompt).toContain('without unsolicited text');

    const diagramPrompt = buildImageGenerationPrompt(
      {
        role: 'diagram',
        prompt: '三层智慧茶园系统架构图，清晰标注感知层、分析层与研学应用层',
        boundDataContext: ['感知层', '分析层', '应用层'],
      },
      theme,
      { globalStylePreset: 'tech-blueprint', lockThemePalette: false }
    );
    expect(diagramPrompt).toContain('感知层; 分析层; 应用层');
    expect(diagramPrompt).toContain('Render only the exact labels');
    expect(diagramPrompt).not.toContain('without unsolicited text');

    const dvPrompt = buildImageGenerationPrompt(
      {
        role: 'data_visual',
        prompt: 'Clean growth chart',
        boundDataContext: ['年接待 3.5 万人'],
      },
      theme,
      { globalStylePreset: 'tech-blueprint', lockThemePalette: false }
    );
    expect(dvPrompt).toContain('年接待 3.5 万人');
    expect(dvPrompt).toContain('Render only the exact labels');
    expect(dvPrompt).toContain('Target aspect ratio: 16:9');
  });

  it('resolves accurate aspect ratios and sizes from element dimensions', () => {
    expect(resolveTargetAspectRatio(1280, 720).aspectRatio).toBe('16:9');
    expect(resolveTargetAspectRatio(656, 500).aspectRatio).toBe('4:3');
    expect(resolveTargetAspectRatio(656, 500).preferredSize).toBe('1152x896');
    expect(resolveTargetAspectRatio(500, 500).aspectRatio).toBe('1:1');
    expect(resolveTargetAspectRatio(400, 540).aspectRatio).toBe('3:4');
    expect(resolveTargetAspectRatio(360, 640).aspectRatio).toBe('9:16');
  });

  it('auto-retrieves relevant source chunks for Stage 2 when outline boundChunkIds is empty', () => {
    const chunks = [
      {
        id: 'chk_tea',
        sourceId: 'src_1',
        title: '高光谱病虫害监测与无人机航拍',
        content: '通过多旋翼无人机航拍紫阳茶园，结合高光谱采集和 QGIS 插件识别病虫害分布，实测覆盖 1200 亩茶园。',
        keyMetrics: ['1200 亩'],
        selected: true,
        order: 0,
      },
      {
        id: 'chk_finance',
        sourceId: 'src_1',
        title: '财务预算与团队分工',
        content: '初期硬件投入 18 万元，预计试运营对接 2 家合作学校。',
        keyMetrics: ['18 万元', '2 家学校'],
        selected: true,
        order: 1,
      },
    ];
    const chunksMap = new Map(chunks.map((c) => [c.id, c]));

    const facts = resolveRelevantFactsForSlide(
      {
        id: 'out_4',
        order: 3,
        roleType: 'content',
        title: '智慧茶园研学技术方案',
        keyTakeaway: '无人机高光谱实现精准监测',
        presentationStrategy: '横向三栏卡片配 SVG 流程箭头',
        bullets: ['航拍测绘与高光谱监测范围'],
        boundChunkIds: [],
        visualHints: [],
      },
      chunksMap,
      chunks
    );

    expect(facts).toContain('自动匹配原文');
    expect(facts).toContain('1200 亩茶园');
  });

  it('positions outline as detailed pageBrief and transforms pageBrief into visual layout in Stage 2 prompt', () => {
    const outlinePrompt = buildOutlineUserPrompt('测试资料片段', {
      prompt: '做一份智慧茶园汇报',
      targetPageCount: 6,
      audience: '比赛评委',
      tone: 'persuasive',
      density: 'balanced',
      language: 'zh-CN',
    });
    expect(outlinePrompt).toContain('pageBrief');
    expect(outlinePrompt).toContain('深度阅读全部参考资料');
    expect(outlinePrompt).toContain('150~240 字完整自然语言解释');

    const theme = THEME_TEMPLATES[0];
    const layoutPrompt = buildLayoutUserPrompt(
      {
        id: 'out_3',
        order: 2,
        roleType: 'content',
        title: '三段式研学课程闭环',
        pageBrief:
          '本页向评委详尽展示三段式标准化运营闭环：课前完成学段匹配与安全前置培训；现场包含开营30分钟与数据处理60分钟，并结合QGIS插件分析；试运营对接1-2家合作学校30-50人。视觉采用中心SVG闭环圆环配三张阶段卡片。',
        keyTakeaway: '课前-现场-课后形成完整成果链路',
        presentationStrategy: '中心 SVG 闭环圆环配三张阶段卡片',
        bullets: ['课前准备与安全培训', '现场航拍与数据处理'],
        boundChunkIds: [],
        visualHints: [],
      },
      2,
      8,
      '[自动匹配原文] 课前匹配学段，现场开营30分钟、数据处理60分钟，试运营1-2家学校30-50人。',
      theme,
      [],
      {
        deckTitle: '智瞰茶境 · 数绘绿韵',
        narrativeArcSummary: '从痛点到三段式落地的低空研学方案',
        prevTitle: '行业痛点与机会',
        nextTitle: '数据成效与试点复制',
      }
    );

    expect(layoutPrompt).toContain('用户审阅确认的本页详细规划（pageBrief）');
    expect(layoutPrompt).toContain('QGIS插件分析');
    expect(layoutPrompt).toContain('绝对不能把整段 200 字说明原封不动糊进一个大文本框');
    expect(layoutPrompt).toContain('中心 SVG 闭环圆环配三张阶段卡片');
    expect(layoutPrompt).toContain('智瞰茶境 · 数绘绿韵');
    expect(layoutPrompt).toContain('12 栅格精准对齐坐标参考');
  });

  it('synthesizes fallback pageBrief and matches material chunks using keywords typed in pageBrief', () => {
    expect(
      synthesizePageBrief({
        pageBrief: '自定义详述：展示 QGIS 与高光谱数据闭环。',
        keyTakeaway: 'ignored',
        bullets: ['ignored'],
      })
    ).toBe('自定义详述：展示 QGIS 与高光谱数据闭环。');

    const synthesized = synthesizePageBrief({
      title: '核心架构',
      keyTakeaway: '三层解耦保证稳定性',
      bullets: ['感知层采集', '分析层建模'],
      presentationStrategy: '横向三栏卡片',
    });
    expect(synthesized).toContain('三层解耦保证稳定性');
    expect(synthesized).toContain('感知层采集；分析层建模');
    expect(synthesized).toContain('横向三栏卡片');

    const chunks = [
      {
        id: 'chk_carbon',
        sourceId: 'src_1',
        title: '茶园碳汇量化公式与 SCP 插件测算',
        content: '高中段利用 SCP 插件生成生物量数据，代入碳汇测算公式撰写探究报告。',
        keyMetrics: ['SCP 插件'],
        selected: true,
        order: 0,
      },
    ];
    const chunksMap = new Map(chunks.map((c) => [c.id, c]));
    const matched = resolveRelevantFactsForSlide(
      {
        id: 'out_5',
        order: 4,
        roleType: 'content',
        title: '高中研学实践模块',
        pageBrief: '本页专门补充展示 SCP 插件与茶园碳汇测算公式的实际应用过程。',
        keyTakeaway: '',
        bullets: [],
        boundChunkIds: [],
        visualHints: [],
      },
      chunksMap,
      chunks
    );
    expect(matched).toContain('自动匹配原文');
    expect(matched).toContain('碳汇测算公式');
  });

  it('builds multimodal image_url+text payloads cleanly and flattens back to text for non-vision fallback', () => {
    expect(buildMultimodalUserContent('纯文本指令')).toBe('纯文本指令');

    const mm = buildMultimodalUserContent('请学习截图风格', [
      'data:image/jpeg;base64,/9j/abc',
      'data:image/png;base64,iVBORw==',
    ]);
    expect(Array.isArray(mm)).toBe(true);
    if (Array.isArray(mm)) {
      expect(mm).toHaveLength(3);
      expect(mm[0].type).toBe('image_url');
      expect(mm[2]).toEqual({ type: 'text', text: '请学习截图风格' });
    }

    const flattened = flattenMessagesToText([
      { role: 'system', content: 'sys' },
      { role: 'user', content: mm },
    ]);
    expect(flattened).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: '请学习截图风格' },
    ]);
  });

  it('encourages multi-image and multi-SVG rich layouts in prompts and mock slide generation', () => {
    const outlinePrompt = buildOutlineUserPrompt('测试资料片段', {
      prompt: '智慧茶园项目汇报',
      targetPageCount: 6,
      audience: '评委',
      tone: 'persuasive',
      density: 'balanced',
      language: 'zh-CN',
      designMode: 'minimal-classic',
    });
    expect(outlinePrompt).toContain('鼓励按需输出 2~3 条互补画面描述');
    expect(outlinePrompt).toContain('1~3 张互补的配图');

    const theme = THEME_TEMPLATES[0];
    const layoutPrompt = buildLayoutUserPrompt(
      {
        id: 'out_2',
        order: 1,
        roleType: 'content',
        title: '三段式研学课程体系',
        pageBrief: '展示小学、初中、高中三学段不同深度体验，并采用多张场景图与 SVG 矢量串联。',
        keyTakeaway: '分层递进课程体系',
        bullets: ['小学空中探秘', '初中地理监测', '高中碳汇测算'],
        boundChunkIds: [],
        visualHints: [
          { role: 'photo', description: '小学无人机航拍场景' },
          { role: 'illustration', description: '初中生态监测图' },
          { role: 'photo', description: '高中实验室数据处理场景' },
        ],
      },
      1,
      6,
      '测试资料',
      theme
    );

    expect(layoutPrompt).toContain('目标有效填充率 75%~88%');
    expect(layoutPrompt).toContain('自由放入 1~3 张甚至 4 张');
    expect(layoutPrompt).toContain('单页建议 3~8 个');
    expect(layoutPrompt).not.toContain('不要每页都硬塞一个');

    const mockSlide = buildSlideFromOutlineItem(
      {
        id: 'out_4',
        order: 3,
        roleType: 'content',
        title: '多图与多SVG测试页',
        pageBrief: '三模块并列呈现，带独立配图与 SVG 矢量串联。',
        keyTakeaway: '人机协同闭环',
        bullets: ['模块一：数据采集', '模块二：分析建模', '模块三：研学产出'],
        boundChunkIds: [],
        visualHints: [
          { role: 'photo', description: '配图 A' },
          { role: 'illustration', description: '配图 B' },
          { role: 'photo', description: '配图 C' },
        ],
      },
      theme,
      new Map()
    );

    const imageCount = mockSlide.elements.filter((el) => el.type === 'image').length;
    const svgCount = mockSlide.elements.filter((el) => el.type === 'svg').length;
    expect(imageCount).toBeGreaterThanOrEqual(2);
    expect(svgCount).toBeGreaterThanOrEqual(2);
  });

  it('repairs unescaped ASCII double quotes inside Chinese JSON prose strings', () => {
    const broken = `{
  "deckTitle": "智瞰茶境 · 数绘绿韵",
  "narrativeArcSummary": "从"项目定位"切入，通过"三段式研学"串联全流程。",
  "slides": [
    {
      "id": "out_1",
      "order": 0,
      "roleType": "cover",
      "title": "智瞰茶境 · "低空经济"赋能茶园研学",
      "pageBrief": "通过"空中看茶"与"屏上读茶"建立立体认知，展示"1200亩"茶园实测成果。"
    }
  ]
}`;
    const parsed = extractJsonFromLLMText<{
      deckTitle: string;
      narrativeArcSummary: string;
      slides: Array<{ id: string; title: string; pageBrief: string }>;
    }>(broken);

    expect(parsed.deckTitle).toBe('智瞰茶境 · 数绘绿韵');
    expect(parsed.narrativeArcSummary).toContain('项目定位');
    expect(parsed.slides).toHaveLength(1);
    expect(parsed.slides[0].pageBrief).toContain('空中看茶');
    expect(parsed.slides[0].pageBrief).toContain('1200亩');
  });

  it('recovers completed slides cleanly when long outline JSON is truncated mid-stream', () => {
    const truncated = `{
  "deckTitle": "智瞰茶境 · 数绘绿韵",
  "narrativeArcSummary": "低空无人机赋能研学全链路",
  "slides": [
    {
      "id": "out_1",
      "order": 0,
      "roleType": "cover",
      "title": "开篇封面",
      "pageBrief": "本页展示"低空经济"与茶园研学结合的总纲。"
    },
    {
      "id": "out_2",
      "order": 1,
      "roleType": "content",
      "title": "课程体系",
      "pageBrief": "包含小学、初中、高中三个阶段。"
    },
    {
      "id": "out_3",
      "order": 2,
      "roleType": "data",
      "title": "核心数据",
      "pageBrief": "输出在此处被 max_tokens 突然截断`;

    const recovered = extractJsonFromLLMText<{
      deckTitle: string;
      slides: Array<{ id: string; title: string; pageBrief: string }>;
    }>(truncated);

    expect(recovered.deckTitle).toBe('智瞰茶境 · 数绘绿韵');
    expect(recovered.slides.length).toBeGreaterThanOrEqual(2);
    expect(recovered.slides[0].id).toBe('out_1');
    expect(recovered.slides[1].id).toBe('out_2');
  });

  it('forbids large solid color fill blocks in prompts and enriches short-bullet fallback slides with clean white cards', () => {
    const theme = {
      ...THEME_TEMPLATES[0],
      colors: {
        ...THEME_TEMPLATES[0].colors,
        surface: '#fbeeee', // simulate rosy surface tint that must NOT fill large cards
        accent: '#c00000',
      },
    };
    const prompt = buildLayoutUserPrompt(
      {
        id: 'out_6',
        order: 5,
        roleType: 'summary',
        title: '分层成果输出',
        pageBrief: '展示小学、初中、高中三学段过程性成果与低碳行动心得。',
        keyTakeaway: '形成完整成果闭环',
        bullets: ['地形手账与影像集'],
        boundChunkIds: [],
        visualHints: [],
      },
      5,
      8,
      '原文详情',
      theme
    );

    expect(prompt).toContain('严禁大面积纯色');
    expect(prompt).toContain('220~420 字');
    expect(prompt).toContain('"type": "solid"');

    // Simulate variant 1 (order: 5 % 4 === 1 -> 4-quadrant ring layout) with 6-char bullets
    const slide = buildSlideFromOutlineItem(
      {
        id: 'out_6',
        order: 5,
        roleType: 'summary',
        title: '分层成果输出：可展示、可存档、可评价',
        pageBrief:
          '小学段通过低空无人机航拍完成地形手账与影像集，建立茶园立体观察认知。初中段利用 QGIS 的 QLSU 插件生成地理与生态分布报告。高中段运用 SCP 插件算取生物量完成碳汇量化探究报告。全学段统一开展手工制茶与低碳行动心得总结。',
        keyTakeaway: '不同学段都有可归档成果，形成从观察到探究再到量化的完整证据链',
        bullets: ['地形手账与影像集', '地理与生态报告', '碳汇量化报告', '低碳行动心得'],
        boundChunkIds: [],
        visualHints: [
          { role: 'diagram', description: '分层成果架构图' },
          { role: 'photo', description: '现场研学写实摄影' },
        ],
      },
      theme,
      new Map()
    );

    const totalTextLen = slide.elements
      .filter((e) => e.type === 'text' && (e.opacity ?? 1) > 0.35)
      .reduce((acc, e) => acc + (e.type === 'text' ? e.plainTextFallback.length : 0), 0);
    expect(totalTextLen).toBeGreaterThanOrEqual(160);

    const quadBodies = new Set(
      slide.elements
        .filter((e) => e.type === 'text' && e.name.startsWith('象限详述'))
        .map((e) => (e.type === 'text' ? e.plainTextFallback : ''))
    );
    expect(quadBodies.size).toBe(4);

    const largeRosyFills = slide.elements.filter(
      (e) =>
        e.type === 'shape' &&
        e.width > 200 &&
        e.height > 100 &&
        e.fillColor?.toLowerCase() === '#fbeeee'
    );
    expect(largeRosyFills).toHaveLength(0);

    const whiteCards = slide.elements.filter(
      (e) => e.type === 'shape' && e.width > 250 && e.fillColor === '#ffffff'
    );
    expect(whiteCards.length).toBeGreaterThanOrEqual(4);
  });

  it('honors learned template styleProfile in Stage 4 match-template mode while letting manual presets override it', () => {
    const learnedTheme = {
      ...THEME_TEMPLATES[0],
      styleProfile: {
        aestheticName: '暖调人文杂志编辑风',
        moodKeywords: ['warm archival editorial', 'natural window daylight'],
        paletteRule: '暖米白为主调',
        cardChromeStyle: '杂志白卡配精致细线',
        svgMotifStyle: '纤细衬线曲线',
        imageArtDirection: 'Kinfolk warm editorial photography on linen backdrop with olive botanical highlights',
        typographyStyle: '衬线标题配无衬线正文',
      },
    };

    const matchedPrompt = buildImageGenerationPrompt(
      {
        role: 'illustration',
        prompt: '茶山梯田与研学课堂生态场景',
        boundDataContext: [],
        width: 560,
        height: 400,
      },
      learnedTheme,
      { globalStylePreset: 'match-template', lockThemePalette: true }
    );
    expect(matchedPrompt).toContain('Kinfolk warm editorial photography on linen backdrop');
    expect(matchedPrompt).toContain('暖调人文杂志编辑风');
    expect(matchedPrompt).not.toContain('minimalist 3D isometric glassmorphism');

    const manualOverridePrompt = buildImageGenerationPrompt(
      {
        role: 'illustration',
        prompt: '茶山梯田系统示意图',
        boundDataContext: [],
        width: 560,
        height: 400,
      },
      learnedTheme,
      { globalStylePreset: 'tech-blueprint', lockThemePalette: true }
    );
    expect(manualOverridePrompt).toContain('precision tech blueprint');
    expect(manualOverridePrompt).not.toContain('Kinfolk warm editorial photography');
  });

  it('parses **highlight** markers into colored bold TipTap runs and drives zero-SVG competition kit prompts & layouts', () => {
    const doc = plainTextToTipTapDoc('修复材料降解率高达 **80%**，综合成本下降 **45%**', '#f5c451');
    const firstParaContent = (doc.content?.[0] as { content?: Array<{ text?: string; marks?: Array<{ type: string; attrs?: { color?: string } }> }> })?.content || [];
    const highlighted = firstParaContent.filter((r) => r.marks?.some((m) => m.type === 'textStyle'));
    expect(highlighted.map((h) => h.text)).toEqual(['80%', '45%']);
    expect(highlighted[0].marks?.some((m) => m.type === 'bold')).toBe(true);
    expect(highlighted[0].marks?.find((m) => m.type === 'textStyle')?.attrs?.color).toBe('#f5c451');

    const compOutlinePrompt = buildOutlineUserPrompt('石油污土治理实证材料', {
      prompt: '做一份石油污染治理大赛路演PPT',
      targetPageCount: 8,
      audience: '国赛评委',
      tone: 'persuasive',
      density: 'balanced',
      language: 'zh-CN',
      designMode: 'competition-kit',
    });
    expect(compOutlinePrompt).toContain('国赛视觉高定总导演模式已激活');
    expect(compOutlinePrompt).toContain('"visualDirection"');
    expect(compOutlinePrompt).toContain('"artTitleText"');
    expect(compOutlinePrompt).toContain('"chapterNav"');

    const vd = inferFallbackVisualDirection('控油所治', '石油污染修复工程与油污治理');
    const kit = generateMockAssetKit(vd);
    const theme = THEME_TEMPLATES[0];

    const compLayoutPrompt = buildCompetitionLayoutUserPrompt(
      {
        id: 'out_2',
        order: 1,
        roleType: 'content',
        chapterLabel: '技术方案',
        title: '高活性生物菌剂与双联修复架构',
        keyTakeaway: '降解率达 80% 突破行业瓶颈',
        bullets: ['靶向降解', '现场快检'],
        boundChunkIds: [],
        visualHints: [],
      },
      1,
      8,
      '降解率达到 80%，CN去除率达 99%',
      theme,
      [],
      undefined,
      vd
    );
    expect(compLayoutPrompt).toContain('彻底禁用 SVG');
    expect(compLayoutPrompt).toContain('assetKitKey');
    expect(compLayoutPrompt).toContain('**关键词/核心数据**');

    const artPrompt = buildImageGenerationPrompt(
      {
        role: 'art_title',
        prompt: vd.artTitlePrompt,
        boundDataContext: [vd.artTitleText],
        width: 1280,
        height: 720,
      },
      theme,
      { globalStylePreset: 'match-template', lockThemePalette: true }
    );
    expect(artPrompt).toContain('控油所治');
    expect(artPrompt).toContain('ZERO checkerboard pattern');

    const uiAssetPrompt = buildImageGenerationPrompt(
      {
        role: 'ui_asset',
        prompt: vd.uiKitPrompt,
        boundDataContext: [],
        width: 1024,
        height: 1024,
      },
      theme,
      { globalStylePreset: 'match-template', lockThemePalette: true }
    );
    expect(uiAssetPrompt).toContain('ZERO text');

    const coverSlide = buildCompetitionSlideFromOutlineItem(
      {
        id: 'out_1',
        order: 0,
        roleType: 'cover',
        title: '控油所治：石油污染治理',
        keyTakeaway: '技术创新与实地应用',
        bullets: ['参赛高校'],
        boundChunkIds: [],
        visualHints: [],
      },
      theme,
      new Map(),
      kit
    );
    const innerSlide = buildCompetitionSlideFromOutlineItem(
      {
        id: 'out_3',
        order: 2,
        roleType: 'content',
        chapterLabel: vd.chapterNav[2],
        title: '实现维度与技术路径',
        keyTakeaway: '修复率高达 80%，成本降低 45%',
        bullets: ['多源数据融合', '现场快检闭环'],
        boundChunkIds: [],
        visualHints: [],
      },
      theme,
      new Map(),
      kit
    );
    const endingSlide = buildCompetitionSlideFromOutlineItem(
      {
        id: 'out_8',
        order: 7,
        roleType: 'ending',
        title: '感谢聆听',
        keyTakeaway: '敬请批评指正',
        bullets: ['致谢'],
        boundChunkIds: [],
        visualHints: [],
      },
      theme,
      new Map(),
      kit
    );

    expect(coverSlide.elements.filter((e) => e.type === 'svg')).toHaveLength(0);
    expect(innerSlide.elements.filter((e) => e.type === 'svg')).toHaveLength(0);
    expect(endingSlide.elements.filter((e) => e.type === 'svg')).toHaveLength(0);

    expect(coverSlide.elements.some((e) => e.type === 'image' && e.assetKitKey === 'art_title')).toBe(true);
    expect(endingSlide.elements.some((e) => e.type === 'image' && e.assetKitKey === 'art_title')).toBe(true);
    expect(innerSlide.elements.some((e) => e.id === 'out_3_nav_bar')).toBe(true);
    expect(innerSlide.elements.some((e) => e.type === 'image' && e.assetKitKey === 'card_frame')).toBe(true);
  });
});
