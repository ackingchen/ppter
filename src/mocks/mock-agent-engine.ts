import { computeAspectRatioLabel } from '@/engine/geometry';
import { plainTextToTipTapDoc } from '@/engine/tiptap-static-renderer';
import { normalizeSlideFromLLM } from '@/schemas/deck.schema';
import type { VisualArtPresetId } from '@/stores/image-gen.store';
import type {
  AssetKitSlotKey,
  ChartElement,
  DeckAssetKit,
  DeckVisualDirection,
  ImageCandidate,
  ImageElement,
  PlaceholderMeta,
  PlaceholderRole,
  ShapeElement,
  Slide,
  SlideBackground,
  SlideElement,
  SvgElement,
  TableElement,
  TextElement,
  ThemeConfig,
} from '@/types/deck';
import type { DeckOutline, SlideOutlineItem } from '@/types/outline';
import type {
  DesignMode,
  GenerationPreferences,
  MaterialChunk,
  MaterialSource,
} from '@/types/project';
import {
  buildTopChapterNavElements,
  inferFallbackVisualDirection,
  KIT_ASSET_LABELS,
} from '@/services/asset-kit-service';
import { buildSvgWidget } from '@/services/agent-tools';
import { generateMockVisualCandidate } from './mock-image-generator';

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

export async function parseUploadedMaterial(file: File): Promise<MaterialSource> {
  const id = `mat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? 'txt';
  const fileType: MaterialSource['fileType'] =
    ext === 'pdf' || ext === 'docx' || ext === 'md' || ext === 'txt' || ext === 'pptx'
      ? ext
      : 'txt';

  let chunks: MaterialChunk[] = [];
  if (fileType === 'md' || fileType === 'txt') {
    const raw = await file.text();
    const parts = raw
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6);
    chunks = (parts.length > 0 ? parts : [raw.trim() || '已导入空文本内容']).map((content, idx) => ({
      id: `${id}_c${idx + 1}`,
      sourceId: id,
      title: `文本段落 #${idx + 1}`,
      pageOrSection: `第 ${idx + 1} 节`,
      content: content.slice(0, 420),
      keyMetrics: content.match(/\d+(?:\.\d+)?%|\d+(?:\.\d+)?[万亿千]/g)?.slice(0, 3) ?? [],
      selected: true,
    }));
  } else {
    chunks = [
      {
        id: `${id}_c1`,
        sourceId: id,
        title: `${file.name} 资料片段`,
        pageOrSection: '第 1 节',
        content: `已导入文档《${file.name}》。`,
        keyMetrics: [],
        selected: true,
      },
    ];
  }

  return {
    id,
    name: file.name,
    fileType,
    fileSize: file.size,
    status: 'ready',
    chunks,
    createdAt: new Date().toISOString(),
  };
}

export function createPastedMaterialSource(title: string, rawText: string): MaterialSource {
  const id = `mat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const paragraphs = rawText
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 5);

  const chunks: MaterialChunk[] = (paragraphs.length > 0 ? paragraphs : [rawText]).map((p, idx) => ({
    id: `${id}_c${idx + 1}`,
    sourceId: id,
    title: `笔记要点 #${idx + 1}`,
    pageOrSection: `片段 ${idx + 1}`,
    content: p.slice(0, 420),
    keyMetrics: p.match(/\d+(?:\.\d+)?%|\d+(?:\.\d+)?[万亿倍]/g)?.slice(0, 3) ?? [],
    selected: true,
  }));

  return {
    id,
    name: title || '手动粘贴参考资料',
    fileType: 'pasted_text',
    fileSize: rawText.length,
    status: 'ready',
    chunks,
    createdAt: new Date().toISOString(),
  };
}

export async function streamOutlineGeneration(
  materials: MaterialSource[],
  preferences: GenerationPreferences,
  onSlide: (deckTitle: string, narrativeSummary: string, slide: SlideOutlineItem) => void,
  signal?: AbortSignal,
  theme?: ThemeConfig,
  onVisualDirection?: (vd: DeckVisualDirection) => void
): Promise<void> {
  const selectedChunks = materials.flatMap((m) => m.chunks.filter((c) => c.selected));
  const topic =
    preferences.prompt.trim() ||
    selectedChunks[0]?.title ||
    '2026 Q3 AI 产品战略与增长复盘';
  const deckTitle = topic.length > 28 ? `${topic.slice(0, 28)}...` : topic;
  const narrativeSummary = `围绕「${deckTitle}」，整合 ${selectedChunks.length} 个已选资料片段，面向${preferences.audience || '核心决策层'}，按“背景破题 → 关键数据洞察 → 方案对比 → 落地路线图”结构展开。`;

  const c = (idx: number) => selectedChunks[idx % Math.max(1, selectedChunks.length)];
  const chunkIds = (idx: number) => (c(idx) ? [c(idx)!.id] : []);
  const metricText = (idx: number, fallback: string) =>
    c(idx)?.keyMetrics?.join(' · ') || fallback;

  const baseSlides: SlideOutlineItem[] = [
    {
      id: 'out_1',
      order: 0,
      roleType: 'cover',
      title: deckTitle,
      subtitle: `${preferences.audience}专项汇报 · ${new Date().toLocaleDateString('zh-CN')}`,
      pageBrief: `作为整场向「${preferences.audience || '核心决策层'}」汇报的开篇封面，本页承担快速定调项目价值、明确汇报范围与建立专业信任感的作用。画面计划呈现演示文稿主标题「${deckTitle}」、汇报对象与日期副标题，以及整套汇报“经营跃迁—客户复购—AI协同—Q4冲刺”的四段式核心叙事锚点，帮助观众在开场 5 秒内把握讨论主轴。视觉上拟采用深邃极简的抽象几何光影氛围背景，左侧预留高对比度暗调排版区承载大号标题与细线徽章装饰，整体保持沉稳大气且克制留白的开场质感。`,
      keyTakeaway: '构建人机协同、数据驱动的智能化交付新范式',
      presentationStrategy: '全屏氛围大图配合左侧大标题留白与精简标签条',
      bullets: ['演示主标题与场景定位', '汇报范围与核心价值主张'],
      boundChunkIds: chunkIds(0),
      visualHints: [
        {
          role: 'background',
          description: '深邃极简的抽象几何光影背景，保留左侧干净文字排版留白',
        },
      ],
      speakerNotes: '开场致意，点明本次汇报的核心目标与业务背景。',
    },
    {
      id: 'out_2',
      order: 1,
      roleType: 'agenda',
      title: '汇报目录与核心议程',
      subtitle: '从经营成果到 Q4 执行落地的四个关键篇章',
      pageBrief:
        '作为全篇的结构导航页，本页用于帮听众与评委建立清晰的阅读预期，把后续 6 页拆解为一条完整因果链：先用 Q3 营收与 AI 占比数据验证增长拐点，再剖析中大型客户净留存率提升与标准化 POC 交付机制，接着正面对比人机协同四阶段架构相对传统黑盒生成方案的采纳率优势，最后落到 10 月 RAG 溯源、11 月模板引擎到 12 月 ARR 7.5 亿元的 Q4 冲刺路线图。视觉呈现上放弃枯燥的竖向编号清单，改为中心 SVG 闭环圆环配四周四个模块化象限卡片，直观体现四大篇章彼此咬合的逻辑闭环。',
      keyTakeaway: '全篇聚焦增长质量、客户留存与差异化护城河',
      presentationStrategy: '中心 SVG 闭环圆环配四周四象限议程模块卡片',
      bullets: [
        '01 经营总览：核心营收跃迁与 AI 引擎贡献',
        '02 客户洞察：大客户拓展与高留存机制拆解',
        '03 竞争优势：人机协同架构带来的采纳率突破',
        '04 未来规划：Q4 关键里程碑与资源投入重点',
      ],
      boundChunkIds: [],
      visualHints: [
        {
          role: 'illustration',
          description: '极简模块化的四阶段业务跃迁主视觉插画，体现数据驱动生长',
        },
        {
          role: 'diagram',
          description: '协同工作流与模块联动示意图，突出人机协同闭环逻辑',
        },
      ],
      speakerNotes: '快速同步议程，提示第 3、4 页将重点展开核心财务与留存数据。',
    },
    {
      id: 'out_3',
      order: 2,
      roleType: 'data',
      title: c(0)?.title || 'Q3 核心营收同比增长 42.1%，AI 业务成主引擎',
      subtitle: '单季营收与业务结构占比双双创下历史新高',
      pageBrief: `本页承担用硬核财务数据开篇破题的作用，直接证明 AI 产品线已经从试点探索跃升为公司核心增长引擎。具体会展示来自原始材料中的真实经营切片：${c(0)?.content.slice(0, 90) || 'Q3 总营收达到 1.80 亿元、同比增长 42.1%，综合毛利率稳定在 74.8%'}，并重点点出 AI 原生工作流产品线已占总盘 42%、且连续三个季度保持 60% 以上环比增速，高毛利 SaaS 订阅占比上升大幅改善了整体经营现金流健康度。视觉上拟采用顶部大字 KPI 卡片、左侧业务结构插画与右侧原生增长柱状图的多视觉混排，并用 SVG 趋势仪表突出 42.1% 增长拐点。`,
      keyTakeaway: metricText(0, '总营收 1.80 亿元，AI 业务占比突破 42%'),
      presentationStrategy: '左侧数据要点与业务场景图配合右侧增长信息图表与 SVG KPI 仪表环',
      bullets: [
        c(0)?.content.slice(0, 76) || '总营收达到 1.80 亿元，同比增长 42.1%，毛利率稳定在 74.8%',
        'AI 原生工作流产品线连续三个季度保持 60% 以上环比增速',
        '高毛利 SaaS 订阅占比提升显著优化整体现金流结构',
      ],
      boundChunkIds: chunkIds(0),
      visualHints: [
        {
          role: 'data_visual',
          description: '结合实际财务增长数据的现代信息图表，突出 42.1% 增长曲线',
          suggestedDataBinding: metricText(0, '总营收 1.80 亿元 | YoY +42.1% | AI 占比 42%'),
        },
        {
          role: 'illustration',
          description: '智能化 SaaS 云工作流引擎运转的轻量立体几何概念插画，色调与主题统一',
        },
      ],
      speakerNotes: '重点强调 AI 业务占比突破 42% 是商业化拐点信号。',
    },
    {
      id: 'out_4',
      order: 3,
      roleType: 'content',
      title: c(1)?.title || '中大型客户持续放量，净留存率攀升至 118%',
      subtitle: '高价值客户群体的扩展与增购复购双轮驱动',
      pageBrief: `在上一页验证财务总量增长后，本页进一步回答“增长质量是否可持续、客户为什么愿意持续增购”这一核心关切。页面将依据资料具体呈现大客户拓展与交付提效的三个关键实证：${c(1)?.content.slice(0, 80) || '本季新增中大型企业客户 68 家、累计服务达到 410 家行业标杆客户'}；老客户净收入留存率（NDR）同比提升 12 个百分点至 118%，说明多部门扩展活跃；同时通过标准化的 POC 脚手架与行业模板包，将从接洽到上线验收的交付周期从原先的 28 天压缩至 11 天。视觉上采用横向三栏多图卡片画廊，每栏顶部配独立场景实景图并用原生 SVG 流程箭头串联闭环。`,
      keyTakeaway: metricText(1, '新增大客户 68 家，NDR 提升至 118%'),
      presentationStrategy: '横向三栏多图画廊卡片配独立顶图、SVG 语义图标与流向箭头串联',
      bullets: [
        c(1)?.content.slice(0, 76) || '本季新增中大型企业客户 68 家，累计服务 410 家行业标杆',
        '净收入留存率（NDR）同比提升 12 个百分点至 118%',
        '标准化 POC 脚手架推动交付周期从 28 天压缩至 11 天',
      ],
      boundChunkIds: chunkIds(1),
      visualHints: [
        {
          role: 'photo',
          description: '现代企业高管团队在明亮会议室讨论业务拓展策略的写实摄影',
        },
        {
          role: 'illustration',
          description: '标准化 POC 敏捷交付脚手架与模块化积木部署概念插画',
        },
        {
          role: 'photo',
          description: '客户成功团队远程协助企业员工顺畅上手系统的现代办公实景',
        },
      ],
      speakerNotes: '结合客户运营数据说明客单价与留存同步改善的健康度。',
    },
    {
      id: 'out_5',
      order: 4,
      roleType: 'comparison',
      title: c(3)?.title || '人机协同闭环 vs 传统黑盒生成：采纳率翻倍',
      subtitle: '大纲确认与可控编辑架构建立核心竞争壁垒',
      pageBrief:
        '本页承担确立技术路线差异化护城河的关键任务，解释为何用户宁愿选择我们的四阶段可控工作流而不是市面上的一键黑盒生成工具。具体将展示两组实测对比数据与机制拆解：传统一次性黑盒方案由于缺乏大纲闸门与图文联动控制，结构偏移后只能整页重写，终稿直接采纳率仅 41%；而本方案通过“资料溯源切片 -> 大纲确认修改 -> 类 PPT 画布自由排布 -> 按需上下文生图”的人机协同闭环，将终稿采纳率拉升至 86%（翻倍提升），同时让用户的平均返工修改耗时下降 65%。视觉呈现上设计左右双图对比卡片，中间配合醒目 SVG VS 对照徽章与底部架构全景图。',
      keyTakeaway: metricText(3, '终稿采纳率达 86%，返工时间减少 65%'),
      presentationStrategy: '左右双图撞色对比卡片配合中心 SVG VS 对照徽章与底部架构全景图',
      bullets: [
        '传统一次性黑盒方案：无法精准控制分页逻辑，终稿采纳率仅 41%',
        '本方案分阶段确认：大纲审阅 + 占位自由排版 + 上下文精准生图',
        '实际业务落地后用户平均修改耗时降低 65%，满意度显著领先',
      ],
      boundChunkIds: chunkIds(3),
      visualHints: [
        {
          role: 'illustration',
          description: '黑盒单向输出容易混乱返工的概念对比隐喻插画，冷灰低饱和风格',
        },
        {
          role: 'illustration',
          description: '透明可控的分阶段人机协同精准编排界面视觉插画，高亮强调色',
        },
        {
          role: 'diagram',
          description: '四阶段人机协同闭环工作流架构对比全景图',
        },
      ],
      speakerNotes: '对比行业平均水平，论证产品架构选型的正确性。',
    },
    {
      id: 'out_6',
      order: 5,
      roleType: 'timeline',
      title: c(4)?.title || 'Q4 关键产品路线图与商业化冲刺节奏',
      subtitle: '围绕知识库深度绑定与私有化模板引擎的三步落地计划',
      pageBrief:
        '在论证完产品架构优势后，本页负责把蓝图转化为可执行、可追踪的 Q4 月度交付节奏，回应投资人或管理层对年底业绩兑现路径的关注。页面将细化展示三个月度的核心技术交付与商业指标挂钩节点：10 月上线企业知识库 RAG 切片精准溯源与指标自动提取功能，解决长文档幻觉问题；11 月发布自定义 PPTX 母版解析与多模态视觉参考引擎，打通企业级设计规范导入；12 月联合解决方案团队完成金融与制造标杆客户规模化复制，冲击全年 ARR 7.5 亿元目标。视觉上左侧配置 ARR 增长图与落地场景配图，右侧配三段带 SVG 图标与纵向连线的里程碑卡片。',
      keyTakeaway: metricText(4, '10月 RAG -> 11月 模板引擎 -> 12月 ARR 7.5亿'),
      presentationStrategy: '左侧原生折线图+落地视觉卡配合右侧三段 SVG 里程碑时间轴',
      bullets: [
        '10 月：上线企业知识库 RAG 切片精准溯源与指标自动提取',
        '11 月：发布自定义 PPTX 母版解析引擎与多模态数据图重绘',
        '12 月：完成年度重点行业标杆复制，冲击 ARR 7.5 亿元目标',
      ],
      boundChunkIds: chunkIds(4),
      visualHints: [
        {
          role: 'illustration',
          description: '清晰向前的企业级 RAG 知识引擎与商业冲刺路线图抽象插画',
        },
        {
          role: 'photo',
          description: '金融与智能制造行业标杆团队共同验收数字化汇报的现场实景图',
        },
      ],
      speakerNotes: '明确每个月的关键交付物与责任边界。',
    },
    {
      id: 'out_7',
      order: 6,
      roleType: 'summary',
      title: '核心结论与管理层待决事项',
      subtitle: '聚焦高 ROI 研发方向与大客户交付专项资源保障',
      pageBrief:
        '作为正式收尾前的决策推进页，本页的作用是将前面的数据分析与产品路线转化为管理层当场可拍板的资源配置动作，避免汇报流于“只听结论不落地”。页面会集中亮出三项紧迫度高且投入产出比清晰的待决建议：第一，批准 Q4 多模态生图推理与图表重绘算力专项预算扩容 30%，支撑高峰并发生成体验；第二，从产研与售前团队抽调 2 支专项解决方案小组，贴身配合重点金融与智能制造行业标杆上线；第三，建立以周/双周为单位的终稿采纳率与净留存率复盘机制，及时校准产品迭代重点。视觉上采用多图 Bento 拼贴与 SVG 阶梯趋势组合。',
      keyTakeaway: '三项立刻可落地的资源协同建议',
      presentationStrategy: 'Bento 双视觉图拼贴配合 SVG 上升趋势虚线箭头与三项决策卡',
      bullets: [
        '批准 Q4 多模态生图与数据可视化算力专项预算扩容 30%',
        '抽调 2 支解决方案小组配合重点金融与制造客户标杆落地',
        '建立双周采纳率与留存指标复盘机制，确保年末目标达成',
      ],
      boundChunkIds: chunkIds(2),
      visualHints: [
        {
          role: 'illustration',
          description: '稳健精炼的战略聚焦与决策罗盘视觉插画',
        },
        {
          role: 'photo',
          description: '专项解决方案小组协同攻坚的高效办公场景写实摄影',
        },
      ],
      speakerNotes: '引导管理层围绕预算扩容与标杆支持给出决策反馈。',
    },
    {
      id: 'out_8',
      order: 7,
      roleType: 'ending',
      title: '感谢聆听 · 欢迎交流与指正',
      subtitle: 'PPTer Studio · 让每一页演示文稿都精准可控',
      pageBrief:
        '作为整场演示的优雅收官页，本页的作用是预留 Q&A 互动问答缓冲时间并给出后续对接渠道，同时保持全篇视觉风格的完整呼应。页面将延续开篇封面的主视觉调性，展示简洁的感谢语、项目核心口号「让每一页演示文稿都精准可控」，以及团队联络方式（strategy@ppter.ai）与工作台支持随时回溯修改、导出标准 PPTX 终稿的能力提示。视觉呈现采用与封面一脉相承的暗调沉稳抽象背景图与干净居中对齐排版，不额外塞入密集正文，给现场交流留下充分呼吸空间。',
      keyTakeaway: 'Q&A 互动交流',
      presentationStrategy: '呼应封面的暗调沉浸背景图与居中收尾致谢排版',
      bullets: ['联系团队：strategy@ppter.ai', '项目工作台：支持随时回看与导出 PPTX 终稿'],
      boundChunkIds: [],
      visualHints: [
        {
          role: 'background',
          description: '呼应封面的沉稳大气收尾背景视觉，保持极简留白',
        },
      ],
      speakerNotes: '进入自由问答环节。',
    },
  ];

  const count =
    preferences.targetPageCount === 'auto'
      ? 8
      : Math.max(4, Math.min(10, preferences.targetPageCount));

  const materialsText = selectedChunks.map((ch) => `${ch.title || ''} ${ch.content}`).join('\n');
  const visualDirection =
    preferences.designMode !== 'minimal-classic'
      ? inferFallbackVisualDirection(deckTitle, materialsText, preferences, theme)
      : undefined;
  if (visualDirection) {
    onVisualDirection?.(visualDirection);
  }
  const chapters = visualDirection?.chapterNav || [];

  const selectedSlides = baseSlides.slice(0, count).map((s, i) => {
    const chIdx =
      chapters.length > 0
        ? Math.min(chapters.length - 1, Math.max(0, Math.floor((Math.max(0, i - 1) / Math.max(1, count - 2)) * chapters.length)))
        : 0;
    return {
      ...s,
      order: i,
      ...(visualDirection ? { chapterLabel: chapters[chIdx] } : {}),
    };
  });

  for (const slide of selectedSlides) {
    await sleep(320, signal);
    onSlide(deckTitle, narrativeSummary, slide);
  }
}

export async function refineOutlineWithAI(
  outline: DeckOutline,
  instruction: string,
  targetSlideId?: string
): Promise<DeckOutline> {
  await sleep(650);
  const trimmed = instruction.trim();
  const nextSlides = outline.slides.map((s) => {
    if (targetSlideId && s.id !== targetSlideId) return s;
    const prefix = trimmed.includes('精简') ? '[精简版] ' : '';
    const existingBrief = (s.pageBrief || '').trim();
    return {
      ...s,
      title: s.title.startsWith(prefix) ? s.title : `${prefix}${s.title}`,
      pageBrief: trimmed
        ? existingBrief
          ? `${existingBrief}\n\n[AI 润色补充] 已按指令「${trimmed.slice(0, 36)}」进一步聚焦页面核心叙事与关键数据表达。`
          : `本页围绕「${s.title}」展开，已按指令「${trimmed.slice(0, 36)}」优化表达与结构。`
        : existingBrief,
      keyTakeaway: trimmed
        ? `${s.keyTakeaway}（已按指令优化：${trimmed.slice(0, 24)}）`
        : s.keyTakeaway,
      bullets: s.bullets.map((b, idx) =>
        idx === 0 && trimmed ? `${b} — 已强化核心论证` : b
      ),
    };
  });

  return {
    ...outline,
    slides: nextSlides,
  };
}

function makeTextEl(
  id: string,
  name: string,
  x: number,
  y: number,
  width: number,
  height: number,
  text: string,
  style: Partial<TextElement['textStyle']> & {
    fillColor?: string;
    borderColor?: string;
    borderWidth?: number;
    cornerRadius?: number;
    zIndex?: number;
    highlightColor?: string;
  }
): TextElement {
  return {
    id,
    type: 'text',
    name,
    x,
    y,
    width,
    height,
    rotation: 0,
    zIndex: style.zIndex ?? 12,
    opacity: 1,
    locked: false,
    hidden: false,
    content: plainTextToTipTapDoc(text, style.highlightColor),
    plainTextFallback: text,
    textStyle: {
      fontFamily: style.fontFamily ?? 'Inter, PingFang SC, sans-serif',
      fontSize: style.fontSize ?? 18,
      fontWeight: style.fontWeight ?? 'normal',
      color: style.color ?? '#18181b',
      lineHeight: style.lineHeight ?? 1.45,
      textAlign: style.textAlign ?? 'left',
      verticalAlign: style.verticalAlign ?? 'top',
      padding: style.padding ?? { top: 8, right: 12, bottom: 8, left: 12 },
      autoFit: style.autoFit ?? 'shrink_text',
    },
    fillColor: style.fillColor,
    borderColor: style.borderColor,
    borderWidth: style.borderWidth,
    cornerRadius: style.cornerRadius,
  };
}

function makePlaceholderEl(
  id: string,
  name: string,
  x: number,
  y: number,
  width: number,
  height: number,
  role: PlaceholderRole,
  prompt: string,
  boundDataContext: string[],
  boundChunkIds: string[],
  theme: ThemeConfig
): ImageElement {
  const meta: PlaceholderMeta = {
    role,
    prompt,
    styleHint: theme.visualStyle.stylePromptSuffix,
    boundDataContext,
    boundChunkIds,
    aspectRatioLabel: computeAspectRatioLabel(width, height),
  };

  return {
    id,
    type: 'image',
    name,
    x,
    y,
    width,
    height,
    rotation: 0,
    zIndex: 8,
    opacity: 1,
    locked: false,
    hidden: false,
    sourceMode: 'placeholder',
    placeholderMeta: meta,
    generationStatus: 'idle',
    candidates: [],
    crop: {
      objectFit: role === 'data_visual' || role === 'diagram' ? 'contain' : 'cover',
      focalPointX: 0.5,
      focalPointY: 0.5,
      scale: 1,
    },
    cornerRadius: theme.visualStyle.defaultCornerRadius,
    overlay: { enabled: false, color: '#09090b', opacity: 0.35 },
  };
}

function makeBgPlaceholder(
  prompt: string,
  theme: ThemeConfig,
  boundDataContext: string[] = []
): SlideBackground {
  return {
    type: 'image_placeholder',
    solidColor: theme.colors.primary,
    imageSlot: {
      sourceMode: 'placeholder',
      placeholderMeta: {
        role: 'background',
        prompt,
        styleHint: theme.visualStyle.stylePromptSuffix,
        boundDataContext,
        boundChunkIds: [],
        aspectRatioLabel: '16:9',
      },
      generationStatus: 'idle',
      candidates: [],
      crop: {
        objectFit: 'cover',
        focalPointX: 0.5,
        focalPointY: 0.5,
        scale: 1,
      },
      cornerRadius: 0,
      overlay: { enabled: true, color: '#09090b', opacity: 0.45, blurPx: 0 },
    },
  };
}

interface RichModuleItem {
  title: string;
  body: string;
}

function isDarkHexColor(hex?: string): boolean {
  if (!hex || typeof hex !== 'string') return false;
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

function splitSentences(text: string): string[] {
  return text
    .split(/[。！？;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
}

/**
 * 按完整分句/逗号边界裁剪文本到指定最大长度，避免生硬切出半个词（如“NDR）同”）
 */
function clipAtNaturalBoundary(text: string, maxLen: number): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  const sub = clean.slice(0, maxLen);
  const lastSentenceEnd = Math.max(sub.lastIndexOf('。'), sub.lastIndexOf('；'));
  if (lastSentenceEnd >= Math.floor(maxLen * 0.4)) {
    return sub.slice(0, lastSentenceEnd + 1);
  }
  const lastComma = Math.max(sub.lastIndexOf('，'), sub.lastIndexOf('：'));
  if (lastComma >= Math.floor(maxLen * 0.5)) {
    return sub.slice(0, lastComma).replace(/[，、；：]+$/, '') + '。';
  }
  return sub.replace(/[，、；：+“「]+$/, '');
}

/**
 * 把大纲里的短标题/bullets 与 pageBrief、绑定原文融合，提炼出每个模块都包含「加粗短标题 + 充实多行详述正文」的结构化模块列表，
 * 同时确保同一页多张卡片各自匹配不重复的干货句子、绝不半词截断。
 */
function resolveRichModulesFromOutline(
  item: SlideOutlineItem,
  boundChunks: MaterialChunk[],
  fallbackChunks: MaterialChunk[] = []
): RichModuleItem[] {
  const validBullets = item.bullets
    .map((b) => b.trim())
    .filter((b) => Boolean(b) && b !== '核心内容与呈现方向' && b !== '补充核心要点');

  const briefSentences = splitSentences(item.pageBrief || '');
  const chunkSentences = [...boundChunks, ...fallbackChunks].flatMap((c) => splitSentences(c.content));
  const detailPool = Array.from(new Set([...briefSentences, ...chunkSentences]));
  const usedBodySet = new Set<string>();

  const pickDistinctDetail = (hintKeywords: string, fallbackIdx: number): string => {
    const bigrams: string[] = [];
    for (let i = 0; i < hintKeywords.length - 1; i++) {
      bigrams.push(hintKeywords.slice(i, i + 2));
    }
    const candidates = detailPool
      .map((sent, sIdx) => ({
        sent,
        sIdx,
        score: bigrams.reduce((acc, bg) => (sent.includes(bg) ? acc + 1 : acc), 0),
      }))
      .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.sIdx - b.sIdx));

    const freshHit = candidates.find((c) => !usedBodySet.has(c.sent) && c.score > 0)?.sent;
    if (freshHit) {
      usedBodySet.add(freshHit);
      return freshHit;
    }
    const freshOrdered = detailPool.find((s) => !usedBodySet.has(s));
    if (freshOrdered) {
      usedBodySet.add(freshOrdered);
      return freshOrdered;
    }
    return detailPool[fallbackIdx % Math.max(1, detailPool.length)] || '';
  };

  if (validBullets.length > 0) {
    return validBullets.slice(0, 4).map((raw, idx) => {
      const colonIdx = raw.search(/[:：]/);
      if (colonIdx >= 2 && colonIdx <= 18) {
        const title = raw.slice(0, colonIdx).trim();
        const after = raw.slice(colonIdx + 1).trim();
        const extra = after.length < 30 ? pickDistinctDetail(`${title} ${after}`, idx) : '';
        const combined = [after, extra && extra !== after ? extra : ''].filter(Boolean).join('。');
        return {
          title,
          body: clipAtNaturalBoundary(combined, 72),
        };
      }

      if (raw.length > 22) {
        const commaIdx = raw.search(/[，、—\-]/);
        const title =
          commaIdx >= 4 && commaIdx <= 15
            ? raw.slice(0, commaIdx).trim()
            : `核心亮点 0${idx + 1}`;
        const extra = raw.length < 36 ? pickDistinctDetail(raw, idx) : '';
        const combined = [raw, extra && !raw.includes(extra.slice(0, 8)) ? extra : '']
          .filter(Boolean)
          .join('。');
        return {
          title,
          body: clipAtNaturalBoundary(combined, 72),
        };
      }

      // raw 为 6~22 字短标题时，独立匹配不重复的干货详述段落
      const cleanTitle = raw.replace(/[，、。；：]+$/, '');
      const matched = pickDistinctDetail(cleanTitle, idx);
      return {
        title: cleanTitle,
        body: matched
          ? clipAtNaturalBoundary(matched, 72)
          : `${cleanTitle}：结合「${item.keyTakeaway || item.title}」展开具体流程与可量化成果说明。`,
      };
    });
  }

  if (detailPool.length > 0) {
    return detailPool.slice(0, 3).map((sent, idx) => ({
      title: `核心维度 0${idx + 1}`,
      body: clipAtNaturalBoundary(sent, 72),
    }));
  }

  return [
    {
      title: clipAtNaturalBoundary(item.title, 14),
      body: item.keyTakeaway || item.title,
    },
  ];
}

function resolvePointsFromOutline(item: SlideOutlineItem): string[] {
  const validBullets = item.bullets
    .map((b) => b.trim())
    .filter((b) => Boolean(b) && b !== '核心内容与呈现方向' && b !== '补充核心要点');
  if (validBullets.length > 0) {
    return validBullets;
  }
  const brief = (item.pageBrief || '').trim();
  if (brief) {
    const segs = splitSentences(brief);
    if (segs.length > 0) {
      return segs.slice(0, 4).map((s) => (s.length > 54 ? `${s.slice(0, 52)}…` : s));
    }
  }
  return [item.keyTakeaway || item.title];
}

function makeSemanticSvgIcon(idx: number, accent: string, primary: string): string {
  const icons = [
    `<svg viewBox='0 0 44 44' xmlns='http://www.w3.org/2000/svg'><circle cx='22' cy='22' r='20' fill='${accent}' opacity='0.14'/><path d='M10,28 L18,20 L24,25 L34,14' stroke='${accent}' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round' fill='none'/><polyline points='28,14 34,14 34,20' stroke='${accent}' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round' fill='none'/></svg>`,
    `<svg viewBox='0 0 44 44' xmlns='http://www.w3.org/2000/svg'><circle cx='22' cy='22' r='20' fill='${primary}' opacity='0.12'/><circle cx='22' cy='22' r='11' stroke='${primary}' stroke-width='2.2' fill='none'/><circle cx='22' cy='22' r='5' fill='${accent}'/><path d='M22,7 L22,11 M22,33 L22,37 M7,22 L11,22 M33,22 L37,22' stroke='${primary}' stroke-width='2.2' stroke-linecap='round'/></svg>`,
    `<svg viewBox='0 0 44 44' xmlns='http://www.w3.org/2000/svg'><circle cx='22' cy='22' r='20' fill='${accent}' opacity='0.14'/><path d='M22,10 L32,15 V22 C32,28.5 27.6,33.6 22,35.5 C16.4,33.6 12,28.5 12,22 V15 L22,10 Z' stroke='${accent}' stroke-width='2.2' fill='none'/><path d='M17.5,22 L20.8,25.2 L27,18.8' stroke='${primary}' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round' fill='none'/></svg>`,
    `<svg viewBox='0 0 44 44' xmlns='http://www.w3.org/2000/svg'><circle cx='22' cy='22' r='20' fill='${primary}' opacity='0.12'/><rect x='11' y='13' width='9' height='9' rx='2' stroke='${primary}' stroke-width='2' fill='none'/><rect x='24' y='13' width='9' height='9' rx='2' stroke='${accent}' stroke-width='2' fill='none'/><rect x='11' y='25' width='9' height='8' rx='2' stroke='${accent}' stroke-width='2' fill='none'/><rect x='24' y='25' width='9' height='8' rx='2' stroke='${primary}' stroke-width='2' fill='none'/></svg>`,
  ];
  return icons[idx % icons.length];
}

function makeSvgElement(
  id: string,
  name: string,
  x: number,
  y: number,
  width: number,
  height: number,
  svgCode: string,
  zIndex = 24,
  opacity = 1
): SvgElement {
  return {
    id,
    type: 'svg',
    name,
    x,
    y,
    width,
    height,
    rotation: 0,
    zIndex,
    opacity,
    locked: false,
    hidden: false,
    svgCode,
  };
}

export function buildSlideFromOutlineItem(
  item: SlideOutlineItem,
  theme: ThemeConfig,
  chunksMap: Map<string, MaterialChunk>
): Slide {
  const outlinePoints = resolvePointsFromOutline(item);
  const boundChunks = item.boundChunkIds
    .map((id) => chunksMap.get(id))
    .filter((c): c is MaterialChunk => Boolean(c));
  const fallbackChunks = Array.from(chunksMap.values()).slice(0, 6);
  const modules = resolveRichModulesFromOutline(item, boundChunks, fallbackChunks);
  const isDarkTheme = isDarkHexColor(theme.colors.background);
  const cardFill = isDarkTheme ? theme.colors.surface : '#ffffff';
  const cardBorder = isDarkTheme ? theme.colors.border : '#e5e7eb';
  const boundData = Array.from(
    new Set([
      ...boundChunks.flatMap((c) => c.keyMetrics ?? []),
      ...item.visualHints.map((h) => h.suggestedDataBinding).filter((v): v is string => Boolean(v)),
    ])
  );

  const hint = item.visualHints[0];
  const uid = (suffix: string) => `${item.id}_${suffix}_${Math.random().toString(36).slice(2, 5)}`;

  const elements: SlideElement[] = [];
  let background: SlideBackground = {
    type: 'solid',
    solidColor: theme.colors.background,
  };

  if (item.roleType === 'cover' || item.roleType === 'ending') {
    background = makeBgPlaceholder(
      hint?.description || `${item.title} 主题宽屏概念背景图，左侧保留清晰排版空间`,
      theme,
      boundData
    );

    const accentBar: ShapeElement = {
      id: uid('bar'),
      type: 'shape',
      name: '标题装饰条',
      x: 84,
      y: 204,
      width: 68,
      height: 6,
      rotation: 0,
      zIndex: 11,
      opacity: 1,
      locked: false,
      hidden: false,
      shapeKind: 'rounded_rect',
      fillColor: theme.colors.accent,
      strokeColor: 'transparent',
      strokeWidth: 0,
      cornerRadius: 3,
    };
    elements.push(accentBar);

    elements.push(
      makeTextEl(uid('title'), '主标题', 84, 232, 920, 156, item.title, {
        fontFamily: theme.typography.headingFont,
        fontSize: 48,
        fontWeight: 'bold',
        color: '#ffffff',
        lineHeight: 1.2,
      })
    );

    elements.push(
      makeTextEl(
        uid('sub'),
        '副标题',
        84,
        404,
        820,
        72,
        item.subtitle || item.keyTakeaway,
        {
          fontFamily: theme.typography.bodyFont,
          fontSize: 22,
          color: '#e4e4e7',
        }
      )
    );

    elements.push(
      makeTextEl(
        uid('bullets'),
        '底部补充信息',
        84,
        548,
        780,
        96,
        outlinePoints.map((b) => `• ${b}`).join('\n'),
        {
          fontFamily: theme.typography.bodyFont,
          fontSize: 16,
          color: '#d4d4d8',
        }
      )
    );
  } else {
    // 常规内容页统一顶部页眉 + 页码
    elements.push(
      makeTextEl(uid('kicker'), '页眉标签', 56, 36, 420, 32, `0${item.order + 1} / ${item.roleType.toUpperCase()}`, {
        fontSize: 13,
        fontWeight: 'semibold',
        color: theme.colors.accent,
        padding: { top: 2, right: 0, bottom: 2, left: 0 },
      })
    );

    elements.push(
      makeTextEl(uid('title'), '页面标题', 56, 68, 1168, 64, item.title, {
        fontFamily: theme.typography.headingFont,
        fontSize: 30,
        fontWeight: 'bold',
        color: theme.colors.textPrimary,
        padding: { top: 4, right: 0, bottom: 4, left: 0 },
      })
    );

    const divider: ShapeElement = {
      id: uid('div'),
      type: 'shape',
      name: '顶部分隔线',
      x: 56,
      y: 138,
      width: 1168,
      height: 2,
      rotation: 0,
      zIndex: 5,
      opacity: 0.7,
      locked: false,
      hidden: false,
      shapeKind: 'rect',
      fillColor: theme.colors.border,
      strokeColor: 'transparent',
      strokeWidth: 0,
    };
    elements.push(divider);

    // 底层氛围叠层：铺设低透明度几何/点阵 SVG 衬底与超大半透页码水印，打破大片呆板空白
    const bgWidgets = (['dot_grid_bg', 'concentric_rings', 'diagonal_band'] as const)[item.order % 3];
    const bgSvg = buildSvgWidget({ kind: bgWidgets }, theme);
    elements.push(
      makeSvgElement(
        uid('bg_deco_svg'),
        '底层氛围底纹',
        item.order % 2 === 0 ? 940 : 28,
        item.order % 2 === 0 ? 120 : 420,
        bgSvg.recommendedWidth,
        bgSvg.recommendedHeight,
        bgSvg.svgCode,
        3,
        bgSvg.recommendedOpacity
      ),
      {
        ...makeTextEl(uid('watermark_num'), '底层页码水印', 1108, 18, 128, 120, `0${item.order + 1}`, {
          fontFamily: theme.typography.headingFont,
          fontSize: 96,
          fontWeight: 'bold',
          color: theme.colors.accent,
          textAlign: 'right',
          padding: { top: 0, right: 0, bottom: 0, left: 0 },
        }),
        zIndex: 3,
        opacity: 0.08,
      }
    );

    if (item.roleType === 'data') {
      // 左侧白底细边核心洞察卡（配左侧 4px 强调条）+ 充实论据卡片 + 场景图；右侧数据主图 + 双 SVG 仪表环 KPI
      const secondHint = item.visualHints[1];
      elements.push(
        {
          id: uid('takeaway_bar'),
          type: 'shape',
          name: '洞察条左侧强调线',
          x: 56,
          y: 164,
          width: 4,
          height: 112,
          rotation: 0,
          zIndex: 8,
          opacity: 1,
          locked: false,
          hidden: false,
          shapeKind: 'rect',
          fillColor: theme.colors.accent,
          strokeColor: 'transparent',
          strokeWidth: 0,
        },
        makeSvgElement(
          uid('svg_data_badge'),
          '增长趋势徽章',
          74,
          178,
          44,
          44,
          makeSemanticSvgIcon(0, theme.colors.accent, theme.colors.primary),
          32
        ),
        makeTextEl(
          uid('takeaway'),
          '核心洞察卡',
          56,
          164,
          488,
          112,
          `核心结论\n${item.keyTakeaway}`,
          {
            fontSize: 16,
            fontWeight: 'semibold',
            color: theme.colors.textPrimary,
            fillColor: cardFill,
            borderColor: cardBorder,
            borderWidth: 1,
            cornerRadius: 10,
            padding: { top: 14, right: 18, bottom: 14, left: 74 },
          }
        )
      );

      elements.push(
        makeTextEl(
          uid('bullets'),
          '关键论据列表',
          56,
          292,
          488,
          196,
          modules
            .slice(0, 3)
            .map((m) => `• ${m.title}：${m.body.slice(0, 56)}`)
            .join('\n'),
          {
            fontSize: 14,
            color: theme.colors.textSecondary,
            lineHeight: 1.55,
            fillColor: cardFill,
            borderColor: cardBorder,
            borderWidth: 1,
            cornerRadius: 10,
            padding: { top: 14, right: 16, bottom: 14, left: 16 },
          }
        )
      );

      elements.push(
        makePlaceholderEl(
          uid('data_scene'),
          '业务引擎场景插画占位',
          56,
          504,
          488,
          170,
          secondHint?.role || 'illustration',
          secondHint?.description || `${item.title} 场景视觉插画，强化数据背后的业务驱动力`,
          [],
          item.boundChunkIds,
          theme
        )
      );

      elements.push(
        makePlaceholderEl(
          uid('datavis'),
          'AI 数据视觉图占位',
          572,
          164,
          652,
          344,
          'data_visual',
          hint?.description || `根据核心数据生成专业商业信息图：${boundData.join('，')}`,
          boundData,
          item.boundChunkIds,
          theme
        )
      );

      // 右下方双枚白底细边 SVG 仪表进度环卡片
      const kpiCards = [
        { label: modules[0]?.title || '核心指标 01', val: boundData[0] || '+42.1%', pct: 84 },
        { label: modules[1]?.title || '核心指标 02', val: boundData[1] || '74.8%', pct: 75 },
      ];
      kpiCards.forEach((kc, kIdx) => {
        const kx = 572 + kIdx * 334;
        elements.push({
          id: uid(`kpi_bg_${kIdx}`),
          type: 'shape',
          name: `指标底板 ${kIdx + 1}`,
          x: kx,
          y: 524,
          width: 318,
          height: 150,
          rotation: 0,
          zIndex: 5,
          opacity: 1,
          locked: false,
          hidden: false,
          shapeKind: 'rounded_rect',
          fillColor: cardFill,
          strokeColor: cardBorder,
          strokeWidth: 1,
          cornerRadius: 12,
          shadow: 'sm',
        });
        elements.push(
          makeSvgElement(
            uid(`svg_ring_${kIdx}`),
            `指标环形图 ${kIdx + 1}`,
            kx + 18,
            552,
            92,
            92,
            `<svg viewBox='0 0 92 92' xmlns='http://www.w3.org/2000/svg'><circle cx='46' cy='46' r='36' stroke='${cardBorder}' stroke-width='9' fill='none'/><circle cx='46' cy='46' r='36' stroke='${kIdx === 0 ? theme.colors.accent : theme.colors.primary}' stroke-width='9' stroke-dasharray='${kc.pct * 2.26} 226' stroke-linecap='round' transform='rotate(-90 46 46)' fill='none'/><text x='46' y='52' text-anchor='middle' font-size='18' font-weight='bold' fill='${theme.colors.textPrimary}'>${kc.pct}%</text></svg>`,
            24
          )
        );
        elements.push(
          makeTextEl(uid(`kpi_txt_${kIdx}`), kc.label, kx + 124, 548, 180, 102, `${kc.label}\n${kc.val}`, {
            fontSize: 15,
            fontWeight: 'bold',
            color: theme.colors.textPrimary,
            lineHeight: 1.5,
            verticalAlign: 'middle',
          })
        );
      });
    } else if (item.roleType === 'comparison') {
      // 左右双图对比白底卡片 + 中心 SVG VS 徽章 + 底部架构图占位
      const hintLeft = item.visualHints[0];
      const hintRight = item.visualHints[1] || item.visualHints[0];
      const hintBottom = item.visualHints[2] || item.visualHints[0];
      const leftMod = modules[0] || { title: '传统方案局限', body: '缺乏大纲确认与过程控制，返工率高。' };
      const rightMod = modules[1] || { title: '本方案核心突破', body: '分阶段协同控制 + 多维数据联动，采纳率翻倍。' };

      elements.push(
        makePlaceholderEl(
          uid('cmp_img_l'),
          '传统方案示意图占位',
          56,
          162,
          228,
          216,
          hintLeft?.role === 'diagram' ? 'illustration' : hintLeft?.role || 'illustration',
          hintLeft?.description || '传统一次性生成缺乏分段控制导致反复改稿的概念对比插画',
          [],
          item.boundChunkIds,
          theme
        ),
        {
          id: uid('left_cmp_card'),
          type: 'shape',
          name: '传统方案对比卡底板',
          x: 296,
          y: 162,
          width: 298,
          height: 216,
          rotation: 0,
          zIndex: 5,
          opacity: 1,
          locked: false,
          hidden: false,
          shapeKind: 'rounded_rect',
          fillColor: cardFill,
          strokeColor: cardBorder,
          strokeWidth: 1,
          cornerRadius: 12,
          shadow: 'sm',
        },
        makeTextEl(
          uid('left_cmp_title'),
          '传统方案标题',
          314,
          178,
          262,
          30,
          leftMod.title,
          { fontSize: 17, fontWeight: 'bold', color: theme.colors.textPrimary, padding: { top: 0, right: 0, bottom: 0, left: 0 } }
        ),
        makeTextEl(
          uid('left_cmp_body'),
          '传统方案详述',
          314,
          216,
          262,
          148,
          leftMod.body,
          { fontSize: 14, color: theme.colors.textSecondary, lineHeight: 1.55, padding: { top: 0, right: 0, bottom: 0, left: 0 } }
        )
      );

      // 中间 SVG VS 对照箭头徽章
      elements.push(
        makeSvgElement(
          uid('svg_vs'),
          'VS 对照矢量徽章',
          604,
          220,
          72,
          100,
          `<svg viewBox='0 0 72 100' xmlns='http://www.w3.org/2000/svg'><path d='M36,6 V24 M36,76 V94' stroke='${cardBorder}' stroke-width='2' stroke-dasharray='4 3'/><circle cx='36' cy='50' r='26' fill='${theme.colors.accent}'/><text x='36' y='56' text-anchor='middle' font-size='18' font-weight='bold' fill='#ffffff'>VS</text></svg>`,
          35
        )
      );

      elements.push(
        makePlaceholderEl(
          uid('cmp_img_r'),
          '人机协同示意图占位',
          686,
          162,
          228,
          216,
          hintRight?.role === 'diagram' ? 'illustration' : hintRight?.role || 'illustration',
          hintRight?.description || '清晰分段、支持自由微调的人机协同精准工作流概念插画',
          [],
          item.boundChunkIds,
          theme
        ),
        {
          id: uid('right_cmp_card'),
          type: 'shape',
          name: '本方案优势卡底板',
          x: 926,
          y: 162,
          width: 298,
          height: 216,
          rotation: 0,
          zIndex: 5,
          opacity: 1,
          locked: false,
          hidden: false,
          shapeKind: 'rounded_rect',
          fillColor: cardFill,
          strokeColor: theme.colors.accent,
          strokeWidth: 2,
          cornerRadius: 12,
          shadow: 'sm',
        },
        makeTextEl(
          uid('right_cmp_title'),
          '本方案优势标题',
          944,
          178,
          262,
          30,
          rightMod.title,
          { fontSize: 17, fontWeight: 'bold', color: theme.colors.accent, padding: { top: 0, right: 0, bottom: 0, left: 0 } }
        ),
        makeTextEl(
          uid('right_cmp_body'),
          '本方案优势详述',
          944,
          216,
          262,
          148,
          rightMod.body,
          { fontSize: 14, color: theme.colors.textPrimary, lineHeight: 1.55, padding: { top: 0, right: 0, bottom: 0, left: 0 } }
        )
      );

      elements.push(
        makePlaceholderEl(
          uid('diag'),
          '架构对比图占位',
          56,
          402,
          1168,
          270,
          'diagram',
          hintBottom?.description || '四阶段人机协同闭环工作流架构对比全景图',
          boundData,
          item.boundChunkIds,
          theme
        )
      );
    } else if (item.roleType === 'timeline') {
      const hint2 = item.visualHints[1] || item.visualHints[0];
      const chart: ChartElement = {
        id: uid('chart'),
        type: 'chart',
        name: '季度增长预测图',
        x: 56,
        y: 162,
        width: 560,
        height: 292,
        rotation: 0,
        zIndex: 32,
        opacity: 1,
        locked: false,
        hidden: false,
        chartKind: 'line',
        title: 'ARR 年度增长推进节奏 (亿元)',
        labels: ['Q1', 'Q2', 'Q3', 'Q4 目标'],
        series: [
          { name: 'ARR 规模', data: [4.2, 5.4, 6.6, 7.5], color: theme.colors.accent },
        ],
        showLegend: true,
      };
      elements.push(chart);

      // 左侧底部补充双场景图 + SVG 指向箭头
      elements.push(
        makePlaceholderEl(
          uid('tl_img_1'),
          '里程碑技术支撑视觉图',
          56,
          474,
          266,
          198,
          hint?.role || 'illustration',
          hint?.description || '知识库 RAG 与母版解析引擎技术概念插画',
          [],
          item.boundChunkIds,
          theme
        ),
        makeSvgElement(
          uid('tl_img_arr'),
          '演进连接箭头',
          324,
          556,
          24,
          36,
          `<svg viewBox='0 0 24 36' xmlns='http://www.w3.org/2000/svg'><path d='M2,18 H18 M12,11 L19,18 L12,25' stroke='${theme.colors.accent}' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round' fill='none'/></svg>`,
          26
        ),
        makePlaceholderEl(
          uid('tl_img_2'),
          '行业标杆复制实景图',
          350,
          474,
          266,
          198,
          hint2?.role || 'photo',
          hint2?.description || '行业重点客户规模化验收落地实景图',
          [],
          item.boundChunkIds,
          theme
        )
      );

      modules.slice(0, 3).forEach((m, bIdx) => {
        const sy = 162 + bIdx * 176;
        elements.push(
          {
            id: uid(`step_bg_${bIdx}`),
            type: 'shape',
            name: `里程碑卡片底板 ${bIdx + 1}`,
            x: 644,
            y: sy,
            width: 580,
            height: 146,
            rotation: 0,
            zIndex: 5,
            opacity: 1,
            locked: false,
            hidden: false,
            shapeKind: 'rounded_rect',
            fillColor: cardFill,
            strokeColor: bIdx === 2 ? theme.colors.accent : cardBorder,
            strokeWidth: bIdx === 2 ? 2 : 1,
            cornerRadius: 12,
            shadow: 'sm',
          },
          makeSvgElement(
            uid(`tl_icon_${bIdx}`),
            `里程碑图标 ${bIdx + 1}`,
            664,
            sy + 48,
            44,
            44,
            makeSemanticSvgIcon(bIdx, theme.colors.accent, theme.colors.primary),
            26
          ),
          makeTextEl(uid(`step_t_${bIdx}`), `里程碑标题 ${bIdx + 1}`, 722, sy + 18, 480, 28, m.title, {
            fontSize: 16,
            fontWeight: 'bold',
            color: theme.colors.textPrimary,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
          }),
          makeTextEl(uid(`step_b_${bIdx}`), `里程碑详述 ${bIdx + 1}`, 722, sy + 50, 480, 82, m.body, {
            fontSize: 13.5,
            color: theme.colors.textSecondary,
            lineHeight: 1.5,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
          })
        );
        if (bIdx < 2) {
          elements.push(
            makeSvgElement(
              uid(`tl_down_${bIdx}`),
              `里程碑连接箭头 ${bIdx + 1}`,
              918,
              sy + 148,
              28,
              26,
              `<svg viewBox='0 0 28 26' xmlns='http://www.w3.org/2000/svg'><path d='M14,2 V20 M7,14 L14,22 L21,14' stroke='${theme.colors.accent}' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round' fill='none'/></svg>`,
              26
            )
          );
        }
      });
    } else {
      // agenda / content / summary: 按页码轮换 4 套高信息密度、纯净白底细边、多图多 SVG 前端构图
      const variant = item.order % 4;
      const getHint = (idx: number) =>
        item.visualHints[idx % Math.max(1, item.visualHints.length)] || {
          role: 'illustration' as PlaceholderRole,
          description: `${item.title} 场景视觉配图 #${idx + 1}`,
        };

      if (variant === 0) {
        // 版式 A：多图卡片画廊（纯净白底 + 顶部细强调线 + 独立配图 + 骑缝徽章 + 粗体标题与详述正文）
        const colCount = Math.max(2, Math.min(3, modules.length || 3));
        const gap = 34;
        const cardW = Math.floor((1168 - gap * (colCount - 1)) / colCount);
        modules.slice(0, colCount).forEach((mod, idx) => {
          const cx = 56 + idx * (cardW + gap);
          const cardHint = getHint(idx);
          const iconKinds = ['trend', 'target', 'shield', 'spark'] as const;
          const badgeWidget = buildSvgWidget(
            { kind: 'icon_badge', iconType: iconKinds[idx % iconKinds.length] },
            theme
          );
          elements.push(
            {
              id: uid(`card_bg_${idx}`),
              type: 'shape',
              name: `图文卡片底板 ${idx + 1}`,
              x: cx,
              y: 158,
              width: cardW,
              height: 446,
              rotation: 0,
              zIndex: 4,
              opacity: 1,
              locked: false,
              hidden: false,
              shapeKind: 'rounded_rect',
              fillColor: cardFill,
              strokeColor: cardBorder,
              strokeWidth: 1,
              cornerRadius: theme.visualStyle.defaultCornerRadius,
              shadow: 'sm',
            },
            {
              id: uid(`card_top_line_${idx}`),
              type: 'shape',
              name: `卡片顶部强调线 ${idx + 1}`,
              x: cx,
              y: 158,
              width: cardW,
              height: 4,
              rotation: 0,
              zIndex: 8,
              opacity: 1,
              locked: false,
              hidden: false,
              shapeKind: 'rect',
              fillColor: theme.colors.accent,
              strokeColor: 'transparent',
              strokeWidth: 0,
            },
            makePlaceholderEl(
              uid(`card_img_${idx}`),
              `卡片 ${idx + 1} 配图`,
              cx + 14,
              172,
              cardW - 28,
              174,
              cardHint.role === 'background' ? 'photo' : cardHint.role,
              cardHint.description,
              [],
              item.boundChunkIds,
              theme
            ),
            makeSvgElement(
              uid(`svg_num_${idx}`),
              `骑缝矢量徽章 ${idx + 1}`,
              cx + Math.round(cardW / 2) - 22,
              324,
              44,
              44,
              badgeWidget.svgCode,
              34
            ),
            makeTextEl(
              uid(`card_title_${idx}`),
              `模块标题 ${idx + 1}`,
              cx + 18,
              376,
              cardW - 36,
              32,
              mod.title,
              {
                fontSize: 17,
                fontWeight: 'bold',
                color: theme.colors.textPrimary,
                textAlign: 'center',
                padding: { top: 2, right: 2, bottom: 2, left: 2 },
              }
            ),
            makeTextEl(
              uid(`card_txt_${idx}`),
              `模块详述 ${idx + 1}`,
              cx + 18,
              416,
              cardW - 36,
              172,
              mod.body,
              {
                fontSize: 14,
                color: theme.colors.textSecondary,
                lineHeight: 1.55,
                padding: { top: 2, right: 2, bottom: 2, left: 2 },
              }
            )
          );

          if (idx < colCount - 1) {
            elements.push(
              makeSvgElement(
                uid(`svg_arr_${idx}`),
                `流程箭头 ${idx + 1}`,
                cx + cardW - 6,
                244,
                gap + 12,
                36,
                `<svg viewBox='0 0 46 36' xmlns='http://www.w3.org/2000/svg'><circle cx='23' cy='18' r='15' fill='#ffffff' stroke='${theme.colors.accent}' stroke-width='1.5'/><path d='M13,18 L31,18 M25,12 L32,18 L25,24' stroke='${theme.colors.accent}' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round' fill='none'/></svg>`,
                35
              )
            );
          }
        });

        // 底部轻盈结论收口条（左侧 4px 细强调线 + 白底细边）
        elements.push(
          {
            id: uid('btm_line'),
            type: 'shape',
            name: '底部结论左侧强调线',
            x: 56,
            y: 620,
            width: 4,
            height: 54,
            rotation: 0,
            zIndex: 8,
            opacity: 1,
            locked: false,
            hidden: false,
            shapeKind: 'rect',
            fillColor: theme.colors.accent,
            strokeColor: 'transparent',
            strokeWidth: 0,
          },
          makeTextEl(uid('bottom_takeaway'), '底部核心结论', 56, 620, 1168, 54, `核心观点：${item.keyTakeaway}`, {
            fontSize: 15,
            fontWeight: 'semibold',
            color: theme.colors.textPrimary,
            fillColor: cardFill,
            borderColor: cardBorder,
            borderWidth: 1,
            cornerRadius: 8,
            padding: { top: 12, right: 20, bottom: 12, left: 24 },
            verticalAlign: 'middle',
          })
        );
      } else if (variant === 1) {
        // 版式 B：中心多层 SVG 闭环矢量轮 + 四周白底细框高密度卡片 + 底部互补双配图
        const ringSvg = makeSvgElement(
          uid('svg_ring'),
          '闭环逻辑矢量图',
          470,
          178,
          340,
          340,
          `<svg viewBox='0 0 340 340' xmlns='http://www.w3.org/2000/svg'><circle cx='170' cy='170' r='146' stroke='${cardBorder}' stroke-width='2' stroke-dasharray='6 6' fill='none'/><circle cx='170' cy='170' r='124' stroke='${cardBorder}' stroke-width='14' fill='none'/><path d='M170,46 A124,124 0 0,1 290,140' stroke='${theme.colors.primary}' stroke-width='14' stroke-linecap='round' fill='none'/><path d='M292,192 A124,124 0 0,1 186,293' stroke='${theme.colors.accent}' stroke-width='14' stroke-linecap='round' fill='none'/><path d='M145,291 A124,124 0 0,1 48,185' stroke='${theme.colors.secondary}' stroke-width='14' stroke-linecap='round' fill='none'/><circle cx='170' cy='170' r='74' fill='${cardFill}' stroke='${theme.colors.accent}' stroke-width='2'/></svg>`,
          20
        );
        elements.push(
          ringSvg,
          makeTextEl(
            uid('center_hub'),
            '闭环核心句',
            566,
            286,
            148,
            124,
            clipAtNaturalBoundary(item.keyTakeaway || item.title, 26),
            {
              fontSize: 13.5,
              fontWeight: 'bold',
              color: theme.colors.primary,
              textAlign: 'center',
              verticalAlign: 'middle',
              lineHeight: 1.4,
              padding: { top: 4, right: 6, bottom: 4, left: 6 },
            }
          )
        );

        const h1 = getHint(0);
        const h2 = getHint(1);
        elements.push(
          makePlaceholderEl(
            uid('hub_img_l'),
            '生态场景图 A',
            470,
            536,
            162,
            138,
            h1.role === 'background' ? 'illustration' : h1.role,
            h1.description,
            [],
            item.boundChunkIds,
            theme
          ),
          makePlaceholderEl(
            uid('hub_img_r'),
            '生态场景图 B',
            648,
            536,
            162,
            138,
            h2.role === 'background' ? 'illustration' : h2.role,
            h2.description,
            [],
            item.boundChunkIds,
            theme
          )
        );

        const quadCoords = [
          { x: 56, y: 162 },
          { x: 844, y: 162 },
          { x: 56, y: 428 },
          { x: 844, y: 428 },
        ];
        modules.slice(0, 4).forEach((mod, idx) => {
          const pos = quadCoords[idx % 4];
          elements.push(
            {
              id: uid(`quad_bg_${idx}`),
              type: 'shape',
              name: `象限卡片底板 ${idx + 1}`,
              x: pos.x,
              y: pos.y,
              width: 380,
              height: 246,
              rotation: 0,
              zIndex: 5,
              opacity: 1,
              locked: false,
              hidden: false,
              shapeKind: 'rounded_rect',
              fillColor: cardFill,
              strokeColor: cardBorder,
              strokeWidth: 1,
              cornerRadius: theme.visualStyle.defaultCornerRadius,
              shadow: 'sm',
            },
            {
              id: uid(`quad_accent_${idx}`),
              type: 'shape',
              name: `象限顶部分隔条 ${idx + 1}`,
              x: pos.x,
              y: pos.y,
              width: 380,
              height: 3,
              rotation: 0,
              zIndex: 8,
              opacity: 1,
              locked: false,
              hidden: false,
              shapeKind: 'rect',
              fillColor: theme.colors.accent,
              strokeColor: 'transparent',
              strokeWidth: 0,
            },
            makeSvgElement(
              uid(`quad_svg_${idx}`),
              `象限矢量图标 ${idx + 1}`,
              pos.x + 18,
              pos.y + 18,
              40,
              40,
              makeSemanticSvgIcon(idx, theme.colors.accent, theme.colors.primary),
              26
            ),
            makeTextEl(
              uid(`quad_t_${idx}`),
              `象限标题 ${idx + 1}`,
              pos.x + 68,
              pos.y + 22,
              294,
              32,
              mod.title,
              {
                fontSize: 16,
                fontWeight: 'bold',
                color: theme.colors.textPrimary,
                padding: { top: 2, right: 0, bottom: 2, left: 0 },
              }
            ),
            makeTextEl(
              uid(`quad_${idx}`),
              `象限详述 ${idx + 1}`,
              pos.x + 20,
              pos.y + 70,
              340,
              158,
              mod.body,
              {
                fontSize: 14,
                color: theme.colors.textSecondary,
                lineHeight: 1.55,
                padding: { top: 2, right: 2, bottom: 2, left: 2 },
              }
            )
          );
        });
      } else if (variant === 2) {
        // 版式 C：左侧双实景/概念图竖向联动 + 右侧阶梯白底细框卡片 + 弧形上升 SVG 箭头
        const h1 = getHint(0);
        const h2 = getHint(1);
        elements.push(
          makePlaceholderEl(
            uid('stair_img_top'),
            '核心场景主图',
            56,
            162,
            372,
            230,
            h1.role === 'background' ? 'photo' : h1.role,
            h1.description,
            [],
            item.boundChunkIds,
            theme
          ),
          makeSvgElement(
            uid('stair_link_svg'),
            '视觉联动箭头',
            222,
            398,
            40,
            26,
            `<svg viewBox='0 0 40 26' xmlns='http://www.w3.org/2000/svg'><path d='M20,2 V20 M12,14 L20,22 L28,14' stroke='${theme.colors.accent}' stroke-width='2.8' stroke-linecap='round' stroke-linejoin='round' fill='none'/></svg>`,
            26
          ),
          makePlaceholderEl(
            uid('stair_img_btm'),
            '落地成效场景图',
            56,
            430,
            372,
            242,
            h2.role === 'background' ? 'illustration' : h2.role,
            h2.description,
            [],
            item.boundChunkIds,
            theme
          ),
          makeSvgElement(
            uid('svg_stair'),
            '阶梯递进趋势箭头',
            456,
            162,
            768,
            88,
            `<svg viewBox='0 0 768 88' xmlns='http://www.w3.org/2000/svg'><defs><marker id='upArr' markerWidth='10' markerHeight='10' refX='7' refY='3.5' orient='auto'><path d='M0,0 L8,3.5 L0,7 Z' fill='${theme.colors.accent}'/></marker></defs><path d='M24,74 Q340,56 732,16' stroke='${theme.colors.accent}' stroke-width='3.5' stroke-dasharray='8 6' fill='none' marker-end='url(#upArr)'/></svg>`,
            22
          )
        );

        const count = Math.max(2, Math.min(3, modules.length || 3));
        const colW = Math.floor((768 - 20 * (count - 1)) / count);
        modules.slice(0, count).forEach((mod, idx) => {
          const cx = 456 + idx * (colW + 20);
          const cy = 312 - idx * 32;
          const ch = 672 - cy;
          elements.push(
            {
              id: uid(`step_bg_${idx}`),
              type: 'shape',
              name: `阶梯卡片底板 ${idx + 1}`,
              x: cx,
              y: cy,
              width: colW,
              height: ch,
              rotation: 0,
              zIndex: 5,
              opacity: 1,
              locked: false,
              hidden: false,
              shapeKind: 'rounded_rect',
              fillColor: cardFill,
              strokeColor: idx === count - 1 ? theme.colors.accent : cardBorder,
              strokeWidth: idx === count - 1 ? 2 : 1,
              cornerRadius: theme.visualStyle.defaultCornerRadius,
              shadow: 'sm',
            },
            makeSvgElement(
              uid(`step_icon_${idx}`),
              `阶梯图标 ${idx + 1}`,
              cx + 18,
              cy + 18,
              40,
              40,
              makeSemanticSvgIcon(idx, theme.colors.accent, theme.colors.primary),
              26
            ),
            makeTextEl(uid(`step_title_${idx}`), `阶段标题 ${idx + 1}`, cx + 18, cy + 68, colW - 36, 32, mod.title, {
              fontSize: 16,
              fontWeight: 'bold',
              color: theme.colors.textPrimary,
              padding: { top: 2, right: 0, bottom: 2, left: 0 },
            }),
            makeTextEl(uid(`step_card_${idx}`), `递进阶段 ${idx + 1}`, cx + 18, cy + 106, colW - 36, ch - 122, mod.body, {
              fontSize: 14,
              color: theme.colors.textSecondary,
              lineHeight: 1.55,
              padding: { top: 2, right: 0, bottom: 2, left: 0 },
            })
          );
        });
      } else {
        // 版式 D：Bento 错位叠压拼贴网格（主图与辅图交错叠压 + 小巧悬浮指标标签 + 右侧高密度白底模块卡）
        const h1 = getHint(0);
        const h2 = getHint(1);
        const mainPhoto = makePlaceholderEl(
          uid('visual_left_top'),
          'Bento 主视觉叠层大图',
          56,
          162,
          410,
          306,
          h1.role === 'background' ? 'illustration' : h1.role,
          h1.description,
          boundData,
          item.boundChunkIds,
          theme
        );
        mainPhoto.zIndex = 16;

        const subPhoto = makePlaceholderEl(
          uid('visual_left_btm'),
          'Bento 右下角错位叠压辅图',
          228,
          392,
          348,
          274,
          h2.role === 'background' ? 'photo' : h2.role,
          h2.description,
          [],
          item.boundChunkIds,
          theme
        );
        subPhoto.zIndex = 24;

        const floatPillBg: ShapeElement = {
          id: uid('float_pill_bg'),
          type: 'shape',
          name: '悬浮压图指标卡片',
          x: 56,
          y: 486,
          width: 162,
          height: 176,
          rotation: 0,
          zIndex: 32,
          opacity: 1,
          locked: false,
          hidden: false,
          shapeKind: 'rounded_rect',
          fillColor: theme.colors.primary,
          strokeColor: '#ffffff',
          strokeWidth: 2,
          cornerRadius: 12,
          shadow: 'md',
        };
        const floatGauge = buildSvgWidget(
          { kind: 'ring_gauge', percent: 86, label: '86%' },
          theme
        );

        elements.push(
          mainPhoto,
          subPhoto,
          floatPillBg,
          makeSvgElement(
            uid('float_gauge_svg'),
            '悬浮进度环角标',
            100,
            502,
            74,
            74,
            floatGauge.svgCode,
            35
          ),
          makeTextEl(
            uid('float_pill_txt'),
            '悬浮指标说明',
            66,
            584,
            142,
            66,
            boundData[0] ? `${boundData[0]}` : '多维协同增长',
            {
              fontSize: 13.5,
              fontWeight: 'bold',
              color: '#ffffff',
              textAlign: 'center',
              lineHeight: 1.35,
              verticalAlign: 'middle',
            }
          ),
          makeSvgElement(
            uid('bento_badge'),
            '核心驱动矢量标',
            620,
            180,
            44,
            44,
            makeSemanticSvgIcon(0, theme.colors.accent, theme.colors.primary),
            34
          ),
          makeTextEl(uid('takeaway_r'), '核心结论', 604, 162, 620, 82, item.keyTakeaway, {
            fontSize: 16,
            fontWeight: 'semibold',
            color: theme.colors.primary,
            fillColor: cardFill,
            borderColor: cardBorder,
            borderWidth: 1,
            cornerRadius: 10,
            padding: { top: 14, right: 18, bottom: 14, left: 74 },
            verticalAlign: 'middle',
          })
        );
        const halfH = 194;
        modules.slice(0, 2).forEach((mod, idx) => {
          const cardY = 262 + idx * (halfH + 16);
          elements.push(
            {
              id: uid(`right_bg_${idx}`),
              type: 'shape',
              name: `右侧模块底板 ${idx + 1}`,
              x: 604,
              y: cardY,
              width: 620,
              height: halfH,
              rotation: 0,
              zIndex: 5,
              opacity: 1,
              locked: false,
              hidden: false,
              shapeKind: 'rounded_rect',
              fillColor: cardFill,
              strokeColor: cardBorder,
              strokeWidth: 1,
              cornerRadius: 10,
              shadow: 'sm',
            },
            makeSvgElement(
              uid(`right_svg_${idx}`),
              `模块图标 ${idx + 1}`,
              622,
              cardY + 22,
              42,
              42,
              makeSemanticSvgIcon(idx + 1, theme.colors.accent, theme.colors.primary),
              26
            ),
            makeTextEl(
              uid(`right_title_${idx}`),
              `模块标题 ${idx + 1}`,
              678,
              cardY + 24,
              526,
              30,
              mod.title,
              {
                fontSize: 17,
                fontWeight: 'bold',
                color: theme.colors.textPrimary,
                padding: { top: 0, right: 0, bottom: 0, left: 0 },
              }
            ),
            makeTextEl(
              uid(`right_card_${idx}`),
              `模块详述 ${idx + 1}`,
              678,
              cardY + 60,
              526,
              116,
              mod.body,
              {
                fontSize: 14,
                color: theme.colors.textSecondary,
                lineHeight: 1.55,
                padding: { top: 0, right: 0, bottom: 0, left: 0 },
              }
            )
          );
        });
      }
    }
  }

  return normalizeSlideFromLLM({
    id: `slide_${item.id}`,
    outlineId: item.id,
    order: item.order,
    roleType: item.roleType,
    title: item.title,
    background,
    elements,
    speakerNotes: item.speakerNotes ?? '',
  });
}

function emphasizeKeyMetrics(text: string): string {
  if (!text || text.includes('**')) return text;
  return text.replace(
    /(\d+(?:\.\d+)?\s*(?:%|％|亿元|万元|万次|万|亩|天|分钟|小时|家|倍|项|套|个百分点)|RAG|QGIS|SCP|QLSU|AIoT|ARR|NDR|POC)/g,
    '**$1**'
  );
}

function makeKitAssetEl(
  id: string,
  name: string,
  x: number,
  y: number,
  width: number,
  height: number,
  assetKitKey: AssetKitSlotKey,
  theme: ThemeConfig,
  assetKit?: DeckAssetKit,
  zIndex = 14,
  customPrompt?: string
): ImageElement {
  const role: PlaceholderRole = assetKitKey === 'art_title' ? 'art_title' : 'ui_asset';
  const kitAsset = assetKit?.assets?.[assetKitKey];
  const prompt = customPrompt || `${KIT_ASSET_LABELS[assetKitKey]} (${theme.name})`;
  const fit = assetKitKey === 'art_title' ? 'contain' : 'fill';

  return {
    id,
    type: 'image',
    name,
    x,
    y,
    width,
    height,
    rotation: 0,
    zIndex,
    opacity: 1,
    locked: false,
    hidden: false,
    assetKitKey,
    sourceMode: kitAsset ? 'ai_generated' : 'placeholder',
    placeholderMeta: {
      role,
      prompt,
      styleHint: theme.visualStyle.stylePromptSuffix,
      boundDataContext:
        assetKitKey === 'art_title' && assetKit?.visualDirection.artTitleText
          ? [assetKit.visualDirection.artTitleText]
          : [],
      boundChunkIds: [],
      aspectRatioLabel: computeAspectRatioLabel(width, height),
    },
    generationStatus: kitAsset ? 'completed' : 'idle',
    progress: kitAsset ? 100 : undefined,
    imageUrl: kitAsset?.url,
    candidates: kitAsset
      ? [
          {
            id: `kit_${assetKitKey}_mock`,
            url: kitAsset.url,
            promptUsed: prompt,
            width: kitAsset.width,
            height: kitAsset.height,
            createdAt: kitAsset.updatedAt,
          },
        ]
      : [],
    crop: {
      objectFit: fit,
      focalPointX: 0.5,
      focalPointY: 0.5,
      scale: 1,
    },
    cornerRadius: 0,
    overlay: { enabled: false, color: '#09090b', opacity: 0.35 },
  };
}

function extractCompetitionDataSeries(
  item: SlideOutlineItem,
  boundChunks: MaterialChunk[]
): { labels: string[]; values: number[] } {
  const combinedText = [
    ...boundChunks.flatMap((c) => [...(c.keyMetrics || []), c.content]),
    ...item.bullets,
    item.keyTakeaway,
  ].join(' ');
  const matches = Array.from(combinedText.matchAll(/([^\d，。；,\n]{2,10})?(\d+(?:\.\d+)?)\s*(?:%|％|亿元|万元|万|倍|家|天)/g));
  if (matches.length >= 3) {
    const picked = matches.slice(0, 4);
    return {
      labels: picked.map((m, idx) => (m[1] ? m[1].trim().slice(-6) : `维度${idx + 1}`)),
      values: picked.map((m) => Math.max(1, Number(m[2]) || 40)),
    };
  }
  return {
    labels: ['传统基线', '试点验证', '规模落地', '目标预期'],
    values: [38, 66, 86, 98],
  };
}

/**
 * 国赛视觉高定模式专用布局器：零 SVG，全量使用 Asset-Kit 透明生图素材边框 + 艺术字 + 顶部章节导航 + 双色高亮富文本
 */
export function buildCompetitionSlideFromOutlineItem(
  item: SlideOutlineItem,
  theme: ThemeConfig,
  chunksMap: Map<string, MaterialChunk>,
  assetKit?: DeckAssetKit
): Slide {
  const uid = (suffix: string) => `${item.id}_${suffix}`;
  const direction = assetKit?.visualDirection;
  const hiColor = direction?.palette?.highlight || theme.colors.accent;
  const isDark = direction?.isDarkTheme ?? isDarkHexColor(theme.colors.background);
  const textPrimary = theme.colors.textPrimary;
  const textSecondary = theme.colors.textSecondary;

  const boundFacts = item.boundChunkIds
    .map((id) => chunksMap.get(id))
    .filter((c): c is MaterialChunk => Boolean(c));
  const modules = resolveRichModulesFromOutline(item, boundFacts);
  const firstHint = item.visualHints[0];
  const secondHint = item.visualHints[1];
  const thirdHint = item.visualHints[2];

  const makeKitBg = (key: 'cover_bg' | 'inner_bg'): SlideBackground => {
    const bgAsset = assetKit?.assets?.[key];
    return {
      type: bgAsset ? 'image' : 'image_placeholder',
      solidColor: theme.colors.background,
      imageSlot: {
        assetKitKey: key,
        sourceMode: bgAsset ? 'ai_generated' : 'placeholder',
        placeholderMeta: {
          role: 'background',
          prompt:
            key === 'cover_bg'
              ? direction?.coverBgPrompt || firstHint?.description || `${item.title} 国赛封面氛围背景`
              : direction?.innerBgPrompt || `${item.title} 低干扰内页氛围背景`,
          styleHint: theme.visualStyle.stylePromptSuffix,
          boundDataContext: [],
          boundChunkIds: [],
          aspectRatioLabel: '16:9',
        },
        generationStatus: bgAsset ? 'completed' : 'idle',
        progress: bgAsset ? 100 : undefined,
        imageUrl: bgAsset?.url,
        candidates: bgAsset
          ? [
              {
                id: `kit_${key}`,
                url: bgAsset.url,
                promptUsed: KIT_ASSET_LABELS[key],
                width: bgAsset.width,
                height: bgAsset.height,
                createdAt: bgAsset.updatedAt,
              },
            ]
          : [],
        crop: { objectFit: 'cover', focalPointX: 0.5, focalPointY: 0.5, scale: 1 },
        cornerRadius: 0,
        overlay: {
          enabled: key === 'cover_bg' && isDark,
          color: '#09090b',
          opacity: 0.2,
          blurPx: 0,
        },
      },
    };
  };

  if (item.roleType === 'cover') {
    const placement = direction?.artTitlePlacement || 'left-center';
    const artRect =
      placement === 'center'
        ? { x: 290, y: 120, w: 700, h: 196 }
        : placement === 'top-left'
          ? { x: 56, y: 92, w: 640, h: 184 }
          : { x: 56, y: 146, w: 640, h: 192 };

    const elements: SlideElement[] = [
      makeTextEl(
        uid('badge'),
        '赛事标识',
        artRect.x,
        54,
        420,
        32,
        direction?.competitionBadge || '中国国际大学生创新大赛 · 路演汇报',
        {
          fontSize: 15,
          fontWeight: 'semibold',
          color: theme.colors.primary,
          highlightColor: hiColor,
          padding: { top: 2, right: 0, bottom: 2, left: 0 },
          zIndex: 45,
        }
      ),
      makeKitAssetEl(
        uid('art_title'),
        '封面艺术字',
        artRect.x,
        artRect.y,
        artRect.w,
        artRect.h,
        'art_title',
        theme,
        assetKit,
        28,
        direction?.artTitlePrompt
      ),
      makeTextEl(
        uid('cover_sub'),
        '封面副标题',
        artRect.x,
        artRect.y + artRect.h + 14,
        660,
        56,
        emphasizeKeyMetrics(item.subtitle || item.keyTakeaway || item.title),
        {
          fontSize: 21,
          fontWeight: 'medium',
          color: textPrimary,
          highlightColor: hiColor,
          textAlign: placement === 'center' ? 'center' : 'left',
          padding: { top: 4, right: 4, bottom: 4, left: 0 },
          zIndex: 46,
        }
      ),
    ];

    const pills = [
      `主旨定位：**${direction?.artTitleText || '核心创新'}**`,
      `核心价值：**${clipAtNaturalBoundary(item.keyTakeaway, 18)}**`,
      item.bullets[0] ? `重点维度：${clipAtNaturalBoundary(item.bullets[0], 18)}` : '参赛组别：科技创新赛道',
    ];
    pills.forEach((pillTxt, idx) => {
      const px = artRect.x + (idx % 2) * 324;
      const py = artRect.y + artRect.h + 92 + Math.floor(idx / 2) * 66;
      elements.push(
        makeKitAssetEl(
          uid(`pill_frame_${idx}`),
          `信息胶囊框 ${idx + 1}`,
          px,
          py,
          306,
          54,
          'metric_pill',
          theme,
          assetKit,
          18
        ),
        makeTextEl(uid(`pill_txt_${idx}`), `信息胶囊文本 ${idx + 1}`, px + 16, py + 6, 274, 42, pillTxt, {
          fontSize: 13.5,
          fontWeight: 'medium',
          color: textPrimary,
          highlightColor: hiColor,
          textAlign: 'center',
          verticalAlign: 'middle',
          padding: { top: 2, right: 6, bottom: 2, left: 6 },
          zIndex: 47,
        })
      );
    });

    return normalizeSlideFromLLM({
      id: `slide_${item.id}`,
      outlineId: item.id,
      order: item.order,
      roleType: item.roleType,
      title: item.title,
      background: makeKitBg('cover_bg'),
      elements,
      speakerNotes: item.speakerNotes ?? '',
    });
  }

  if (item.roleType === 'ending') {
    const elements: SlideElement[] = [
      makeKitAssetEl(
        uid('ending_art_title'),
        '尾页呼应艺术字',
        310,
        136,
        660,
        196,
        'art_title',
        theme,
        assetKit,
        28,
        direction?.artTitlePrompt
      ),
      makeKitAssetEl(
        uid('ending_ribbon'),
        '结语金句丝带',
        210,
        366,
        860,
        82,
        'title_ribbon',
        theme,
        assetKit,
        18
      ),
      makeTextEl(
        uid('ending_slogan'),
        '升华金句',
        246,
        378,
        788,
        58,
        emphasizeKeyMetrics(
          direction?.endingSlogan || item.subtitle || '以核心技术创新赋能产业高质量落地'
        ),
        {
          fontSize: 22,
          fontWeight: 'bold',
          color: textPrimary,
          highlightColor: hiColor,
          textAlign: 'center',
          verticalAlign: 'middle',
          zIndex: 46,
        }
      ),
      makeKitAssetEl(
        uid('ending_stage'),
        '尾页发光底座',
        180,
        516,
        920,
        118,
        'bottom_stage',
        theme,
        assetKit,
        14
      ),
      makeTextEl(
        uid('ending_thanks'),
        '致谢与答辩邀约',
        260,
        542,
        760,
        58,
        emphasizeKeyMetrics(item.bullets.slice(0, 2).join('   |   ') || '感谢各位评委老师聆听 · 敬请批评指正'),
        {
          fontSize: 16,
          fontWeight: 'semibold',
          color: textSecondary,
          highlightColor: hiColor,
          textAlign: 'center',
          verticalAlign: 'middle',
          zIndex: 48,
        }
      ),
    ];

    return normalizeSlideFromLLM({
      id: `slide_${item.id}`,
      outlineId: item.id,
      order: item.order,
      roleType: item.roleType,
      title: item.title,
      background: makeKitBg('cover_bg'),
      elements,
      speakerNotes: item.speakerNotes ?? '',
    });
  }

  // 内页统一配置：内页共享底图 + 顶部章节导航条 + 黄金三明治主体 + 底部发光底座
  const chapters = direction?.chapterNav || ['项目背景', '核心痛点', '技术方案', '应用成效', '未来规划'];
  const navEls = buildTopChapterNavElements(chapters, item.chapterLabel, theme, item.id);
  const elements: SlideElement[] = [
    ...navEls,
    makeKitAssetEl(
      uid('title_ribbon'),
      '页面抬头飘带',
      48,
      68,
      640,
      58,
      'title_ribbon',
      theme,
      assetKit,
      14
    ),
    makeTextEl(
      uid('page_title'),
      '页面主标题',
      74,
      72,
      600,
      50,
      emphasizeKeyMetrics(item.title),
      {
        fontSize: 25,
        fontWeight: 'bold',
        color: textPrimary,
        highlightColor: hiColor,
        verticalAlign: 'middle',
        padding: { top: 2, right: 8, bottom: 2, left: 4 },
        zIndex: 45,
      }
    ),
  ];

  // 底部发光底座核心金句（黄金三明治底层）
  elements.push(
    makeKitAssetEl(
      uid('bottom_stage'),
      '底部发光底座',
      90,
      582,
      1100,
      112,
      'bottom_stage',
      theme,
      assetKit,
      14
    ),
    makeTextEl(
      uid('bottom_takeaway'),
      '底部核心结论金句',
      170,
      600,
      940,
      66,
      emphasizeKeyMetrics(item.keyTakeaway),
      {
        fontSize: 17,
        fontWeight: 'bold',
        color: textPrimary,
        highlightColor: hiColor,
        textAlign: 'center',
        verticalAlign: 'middle',
        zIndex: 48,
      }
    )
  );

  // 多变主体构图（避免每页撞车）：4 种国赛真实高频版式按 order 轮换
  const variant = item.order % 4;
  if (item.roleType === 'data') {
    const metrics = extractCompetitionDataSeries(item, boundFacts);
    elements.push(
      makeKitAssetEl(uid('data_card'), '左侧洞察框', 56, 146, 540, 212, 'card_frame', theme, assetKit, 12),
      makeTextEl(
        uid('data_body'),
        '数据洞察详述',
        78,
        166,
        496,
        172,
        emphasizeKeyMetrics(`**${modules[0]?.title || '核心数据突破'}**\n${modules[0]?.body || item.keyTakeaway}`),
        {
          fontSize: 14.5,
          color: textSecondary,
          highlightColor: hiColor,
          lineHeight: 1.55,
          zIndex: 46,
        }
      ),
      makePlaceholderEl(
        uid('data_photo'),
        '数据业务场景图',
        56,
        372,
        540,
        196,
        secondHint?.role || 'illustration',
        secondHint?.description || `${item.title} 智能化核心系统概念图`,
        [],
        item.boundChunkIds,
        theme
      ),
      makeKitAssetEl(uid('chart_frame'), '右侧图表框', 620, 146, 604, 422, 'card_frame', theme, assetKit, 12),
      {
        id: uid('chart_native'),
        type: 'chart',
        name: '核心指标原生图表',
        x: 642,
        y: 168,
        width: 560,
        height: 378,
        rotation: 0,
        zIndex: 32,
        opacity: 1,
        locked: false,
        hidden: false,
        chartKind: item.order % 2 === 0 ? 'bar' : 'line',
        title: clipAtNaturalBoundary(item.title, 18),
        labels: metrics.labels,
        series: [{ name: '核心指标表现', data: metrics.values, color: hiColor }],
        showLegend: true,
      }
    );
  } else if (variant === 1) {
    // 3 列高清画卷 + 下方透明卡片框详述（《油有所治》P2 / 《齿轮AI》P2 风格）
    const cardW = 372;
    const gap = 26;
    const hints = [firstHint, secondHint, thirdHint];
    modules.slice(0, 3).forEach((mod, idx) => {
      const cx = 56 + idx * (cardW + gap);
      const h = hints[idx % hints.length];
      elements.push(
        makeKitAssetEl(
          uid(`col_frame_${idx}`),
          `分栏装饰框 ${idx + 1}`,
          cx,
          144,
          cardW,
          422,
          'card_frame',
          theme,
          assetKit,
          12
        ),
        makePlaceholderEl(
          uid(`col_img_${idx}`),
          `分栏实景配图 ${idx + 1}`,
          cx + 16,
          160,
          cardW - 32,
          172,
          h?.role || 'photo',
          h?.description || `${mod.title} 高清写实应用实景`,
          [],
          item.boundChunkIds,
          theme
        ),
        makeTextEl(
          uid(`col_title_${idx}`),
          `分栏标题 ${idx + 1}`,
          cx + 18,
          344,
          cardW - 36,
          32,
          mod.title,
          {
            fontSize: 17,
            fontWeight: 'bold',
            color: textPrimary,
            highlightColor: hiColor,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            zIndex: 46,
          }
        ),
        makeTextEl(
          uid(`col_body_${idx}`),
          `分栏高亮正文 ${idx + 1}`,
          cx + 18,
          380,
          cardW - 36,
          166,
          emphasizeKeyMetrics(mod.body),
          {
            fontSize: 13.5,
            color: textSecondary,
            highlightColor: hiColor,
            lineHeight: 1.55,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            zIndex: 46,
          }
        )
      );
    });
  } else if (variant === 2) {
    // 左侧两张大卡片框 + 右侧大框内叠放 3~4 条指标胶囊栈（《油有所治》P6 左右对照风格）
    modules.slice(0, 2).forEach((mod, idx) => {
      const cy = 146 + idx * 214;
      elements.push(
        makeKitAssetEl(
          uid(`left_frame_${idx}`),
          `左侧详述框 ${idx + 1}`,
          56,
          cy,
          620,
          198,
          'card_frame',
          theme,
          assetKit,
          12
        ),
        makeTextEl(
          uid(`left_title_${idx}`),
          `左卡小标题 ${idx + 1}`,
          80,
          cy + 18,
          572,
          30,
          mod.title,
          {
            fontSize: 17.5,
            fontWeight: 'bold',
            color: textPrimary,
            highlightColor: hiColor,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            zIndex: 46,
          }
        ),
        makeTextEl(
          uid(`left_body_${idx}`),
          `左卡详述 ${idx + 1}`,
          80,
          cy + 54,
          572,
          126,
          emphasizeKeyMetrics(mod.body),
          {
            fontSize: 14,
            color: textSecondary,
            highlightColor: hiColor,
            lineHeight: 1.55,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            zIndex: 46,
          }
        )
      );
    });

    elements.push(
      makeKitAssetEl(uid('right_stack_frame'), '右侧指标总框', 704, 146, 520, 412, 'card_frame', theme, assetKit, 12)
    );
    const pillItems = (item.bullets.length >= 3 ? item.bullets : modules.map((m) => `${m.title}：${clipAtNaturalBoundary(m.body, 22)}`)).slice(0, 4);
    pillItems.forEach((pText, idx) => {
      const py = 172 + idx * 92;
      elements.push(
        makeKitAssetEl(
          uid(`right_pill_${idx}`),
          `右侧指标胶囊 ${idx + 1}`,
          728,
          py,
          472,
          72,
          'metric_pill',
          theme,
          assetKit,
          20
        ),
        makeTextEl(
          uid(`right_pill_txt_${idx}`),
          `右侧胶囊文字 ${idx + 1}`,
          748,
          py + 8,
          432,
          56,
          emphasizeKeyMetrics(pText),
          {
            fontSize: 14,
            fontWeight: 'semibold',
            color: textPrimary,
            highlightColor: hiColor,
            verticalAlign: 'middle',
            padding: { top: 2, right: 8, bottom: 2, left: 8 },
            zIndex: 47,
          }
        )
      );
    });
  } else {
    // 左侧双实景/架构拼图 + 右侧高密度卡片栈
    elements.push(
      makeKitAssetEl(uid('bento_img_frame_a'), '左主图框', 56, 146, 540, 272, 'card_frame', theme, assetKit, 12),
      makePlaceholderEl(
        uid('bento_img_a'),
        '主视觉实景图',
        72,
        162,
        508,
        240,
        firstHint?.role || 'photo',
        firstHint?.description || `${item.title} 核心现场应用图`,
        [],
        item.boundChunkIds,
        theme
      ),
      makePlaceholderEl(
        uid('bento_img_b'),
        '辅助架构示意图',
        56,
        432,
        540,
        134,
        secondHint?.role || 'diagram',
        secondHint?.description || `${item.title} 核心技术架构与模块联动图`,
        [],
        item.boundChunkIds,
        theme
      )
    );

    modules.slice(0, 2).forEach((mod, idx) => {
      const cy = 146 + idx * 214;
      elements.push(
        makeKitAssetEl(
          uid(`r_card_${idx}`),
          `右侧详情框 ${idx + 1}`,
          622,
          cy,
          602,
          198,
          'card_frame',
          theme,
          assetKit,
          12
        ),
        makeTextEl(
          uid(`r_title_${idx}`),
          `右卡标题 ${idx + 1}`,
          646,
          cy + 18,
          554,
          30,
          mod.title,
          {
            fontSize: 17.5,
            fontWeight: 'bold',
            color: textPrimary,
            highlightColor: hiColor,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            zIndex: 46,
          }
        ),
        makeTextEl(
          uid(`r_body_${idx}`),
          `右卡正文 ${idx + 1}`,
          646,
          cy + 54,
          554,
          126,
          emphasizeKeyMetrics(mod.body),
          {
            fontSize: 14,
            color: textSecondary,
            highlightColor: hiColor,
            lineHeight: 1.55,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            zIndex: 46,
          }
        )
      );
    });
  }

  return normalizeSlideFromLLM({
    id: `slide_${item.id}`,
    outlineId: item.id,
    order: item.order,
    roleType: item.roleType,
    title: item.title,
    background: makeKitBg('inner_bg'),
    elements,
    speakerNotes: item.speakerNotes ?? '',
  });
}

export async function streamDeckLayoutGeneration(
  outline: DeckOutline,
  theme: ThemeConfig,
  materials: MaterialSource[],
  onSlideReady: (slide: Slide, index: number, total: number) => void,
  signal?: AbortSignal,
  options?: {
    designMode?: DesignMode;
    assetKit?: DeckAssetKit;
  }
): Promise<void> {
  const chunksMap = new Map<string, MaterialChunk>();
  for (const m of materials) {
    for (const c of m.chunks) {
      chunksMap.set(c.id, c);
    }
  }

  const useCompetitionKit = options?.designMode !== 'minimal-classic';
  const total = outline.slides.length;
  for (let i = 0; i < total; i++) {
    await sleep(240, signal);
    const slide = useCompetitionKit
      ? buildCompetitionSlideFromOutlineItem(outline.slides[i], theme, chunksMap, options?.assetKit)
      : buildSlideFromOutlineItem(outline.slides[i], theme, chunksMap);
    onSlideReady(slide, i, total);
  }
}

export function relayoutSlideWithAI(slide: Slide): Slide {
  // 在“左文右图 <-> 右文左图”间智能切换文本与图片占位区位置
  const nextElements = slide.elements.map((el) => {
    if (el.x < 640 && el.width < 700 && el.y >= 150) {
      return { ...el, x: 1280 - el.x - el.width };
    }
    if (el.x >= 560 && el.width < 700 && el.y >= 150) {
      return { ...el, x: 1280 - el.x - el.width };
    }
    return el;
  });

  return normalizeSlideFromLLM({
    ...slide,
    elements: nextElements,
    layoutDirtyForImageGen: true,
  });
}

export interface BatchImageSlotTarget {
  slideId: string;
  target: 'background' | string; // 'background' 或 elementId
  role: PlaceholderRole;
  prompt: string;
  boundDataContext: string[];
  width: number;
  height: number;
}

export async function streamBatchImageGeneration(
  slots: BatchImageSlotTarget[],
  theme: ThemeConfig,
  globalConfig: {
    globalStylePreset: VisualArtPresetId;
    lockThemePalette: boolean;
    variantCount: 1 | 2 | 3;
  },
  callbacks: {
    onStatus: (slideId: string, target: 'background' | string, status: 'queued' | 'generating', progress: number) => void;
    onComplete: (slideId: string, target: 'background' | string, candidates: ImageCandidate[]) => void;
    onError: (slideId: string, target: 'background' | string, message: string) => void;
  },
  signal?: AbortSignal
): Promise<void> {
  for (const s of slots) {
    callbacks.onStatus(s.slideId, s.target, 'queued', 0);
  }

  for (const slot of slots) {
    if (signal?.aborted) break;
    try {
      callbacks.onStatus(slot.slideId, slot.target, 'generating', 35);
      await sleep(340, signal);
      callbacks.onStatus(slot.slideId, slot.target, 'generating', 78);
      await sleep(320, signal);

      const candidates: ImageCandidate[] = [];
      for (let v = 0; v < globalConfig.variantCount; v++) {
        candidates.push(
          generateMockVisualCandidate({
            role: slot.role,
            prompt: slot.prompt,
            boundDataContext: slot.boundDataContext,
            width: slot.width,
            height: slot.height,
            theme,
            globalStylePreset: globalConfig.globalStylePreset,
            lockThemePalette: globalConfig.lockThemePalette,
            variantIndex: v,
          })
        );
      }

      callbacks.onComplete(slot.slideId, slot.target, candidates);
    } catch (err) {
      if ((err as Error).name === 'AbortError') break;
      callbacks.onError(slot.slideId, slot.target, '生图服务暂不可用，请重试');
    }
  }
}
