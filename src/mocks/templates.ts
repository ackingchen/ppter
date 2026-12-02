import type { ThemeConfig } from '@/types/deck';
import type { MaterialSource } from '@/types/project';

export const THEME_TEMPLATES: ThemeConfig[] = [
  {
    id: 'zinc-minimal',
    name: 'Zinc 极简专业',
    description: '高对比黑白灰体系，适配高管汇报、战略复盘与融资路演',
    colors: {
      primary: '#18181b',
      secondary: '#3f3f46',
      accent: '#2563eb',
      background: '#ffffff',
      surface: '#f4f4f5',
      textPrimary: '#09090b',
      textSecondary: '#52525b',
      border: '#e4e4e7',
    },
    typography: {
      headingFont: '"Inter", "PingFang SC", "Microsoft YaHei", sans-serif',
      bodyFont: '"Inter", "PingFang SC", "Microsoft YaHei", sans-serif',
      titleSizePx: 44,
      headingSizePx: 28,
      bodySizePx: 16,
    },
    visualStyle: {
      presetId: 'minimal-3d',
      stylePromptSuffix: 'clean Swiss minimalist 3D geometry, architectural neutral studio lighting',
      defaultCornerRadius: 10,
    },
  },
  {
    id: 'cobalt-tech',
    name: 'Cobalt 科技蓝',
    description: '冷静精密的科技产品发布与技术架构方案风格',
    colors: {
      primary: '#1d4ed8',
      secondary: '#0f172a',
      accent: '#06b6d4',
      background: '#f8fafc',
      surface: '#eff6ff',
      textPrimary: '#0f172a',
      textSecondary: '#475569',
      border: '#cbd5e1',
    },
    typography: {
      headingFont: '"Inter", "PingFang SC", sans-serif',
      bodyFont: '"Inter", "PingFang SC", sans-serif',
      titleSizePx: 44,
      headingSizePx: 28,
      bodySizePx: 16,
    },
    visualStyle: {
      presetId: 'tech-blueprint',
      stylePromptSuffix: 'sleek enterprise SaaS tech aesthetic, cobalt blue accents, clean vector depth',
      defaultCornerRadius: 12,
    },
  },
  {
    id: 'ivory-editorial',
    name: 'Ivory 编辑刊物风',
    description: '温润米白与墨绿点缀，适合品牌叙事、研究洞察与文化报告',
    colors: {
      primary: '#14532d',
      secondary: '#44403c',
      accent: '#b45309',
      background: '#fafaf9',
      surface: '#f5f5f4',
      textPrimary: '#1c1917',
      textSecondary: '#57534e',
      border: '#e7e5e4',
    },
    typography: {
      headingFont: '"Georgia", "Songti SC", "PingFang SC", serif',
      bodyFont: '"Inter", "PingFang SC", sans-serif',
      titleSizePx: 42,
      headingSizePx: 28,
      bodySizePx: 16,
    },
    visualStyle: {
      presetId: 'editorial-vector',
      stylePromptSuffix: 'refined editorial magazine illustration, warm ivory paper texture',
      defaultCornerRadius: 8,
    },
  },
  {
    id: 'obsidian-pro',
    name: 'Obsidian 深邃暗夜',
    description: '深色沉浸视觉，突出数据高亮与产品演示冲击力',
    colors: {
      primary: '#f4f4f5',
      secondary: '#a1a1aa',
      accent: '#38bdf8',
      background: '#09090b',
      surface: '#18181b',
      textPrimary: '#fafafa',
      textSecondary: '#a1a1aa',
      border: '#27272a',
    },
    typography: {
      headingFont: '"Inter", "PingFang SC", sans-serif',
      bodyFont: '"Inter", "PingFang SC", sans-serif',
      titleSizePx: 44,
      headingSizePx: 28,
      bodySizePx: 16,
    },
    visualStyle: {
      presetId: 'minimal-3d',
      stylePromptSuffix: 'dark obsidian glassmorphism, subtle cyan rim light, ultra clean composition',
      defaultCornerRadius: 12,
    },
  },
  {
    id: 'emerald-eco',
    name: 'Emerald 可持续增长',
    description: '清新稳健的生态与金融级增长表达，层次分明',
    colors: {
      primary: '#065f46',
      secondary: '#1e293b',
      accent: '#10b981',
      background: '#ffffff',
      surface: '#ecfdf5',
      textPrimary: '#064e3b',
      textSecondary: '#475569',
      border: '#d1fae5',
    },
    typography: {
      headingFont: '"Inter", "PingFang SC", sans-serif',
      bodyFont: '"Inter", "PingFang SC", sans-serif',
      titleSizePx: 42,
      headingSizePx: 28,
      bodySizePx: 16,
    },
    visualStyle: {
      presetId: 'warm-watercolor',
      stylePromptSuffix: 'clean sustainable enterprise aesthetic, emerald gradients, crisp data graphics',
      defaultCornerRadius: 10,
    },
  },
];

export const QUICK_PROMPT_SUGGESTIONS: Array<{ label: string; prompt: string }> = [
  {
    label: '季度业务复盘 (QBR)',
    prompt: '基于上传的经营数据报告，生成一份面向管理层的 2026 Q3 业务复盘与 Q4 增长规划演示文稿，突出营收增长、AI 产品线贡献、客户留存与下一步资源投入重点。',
  },
  {
    label: 'AI 产品发布路演',
    prompt: '整理产品需求文档与技术白皮书，构建面向大客户与投资人的产品发布 Deck，涵盖行业痛点、核心架构突破、典型客户 ROI 案例及商业化路线图。',
  },
  {
    label: '技术方案架构评审',
    prompt: '提炼系统设计文档中的核心链路、性能优化指标与风险预案，生成结构清晰的技术评审汇报，适合研发负责人与架构师团队对齐。',
  },
];

export function createDemoMaterials(): MaterialSource[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'mat_demo_1',
      name: '2026_Q3_经营与AI产品增长分析报告.pdf',
      fileType: 'pdf',
      fileSize: 2_480_000,
      status: 'ready',
      createdAt: now,
      chunks: [
        {
          id: 'chunk_1',
          sourceId: 'mat_demo_1',
          title: '整体营收与核心增长引擎',
          pageOrSection: 'P.2 财务摘要',
          content:
            '2026 年 Q3 公司实现总营收 1.80 亿元，同比增长 42.1%，环比增长 19.4%。其中 AI 原生工作流产品线单季贡献营收 7,560 万元，占比首次突破 42%，成为核心增长引擎；毛利率稳定在 74.8%。',
          keyMetrics: ['总营收 1.80 亿元', 'YoY +42.1%', 'AI 业务占比 42%', '毛利率 74.8%'],
          selected: true,
        },
        {
          id: 'chunk_2',
          sourceId: 'mat_demo_1',
          title: '企业客户拓展与留存指标',
          pageOrSection: 'P.5 客户运营',
          content:
            '本季度新增中大型企业签约客户 68 家，累计服务客户达 410 家。净收入留存率（NDR）由去年同期的 106% 攀升至 118%，客单价（ACV）提升 27% 至 43.9 万元。',
          keyMetrics: ['新增大客户 68 家', 'NDR 118%', 'ACV +27%'],
          selected: true,
        },
        {
          id: 'chunk_3',
          sourceId: 'mat_demo_1',
          title: '销售漏斗与交付效率提升',
          pageOrSection: 'P.8 运营效率',
          content:
            '引入智能 POC 自动化脚手架后，标准项目交付周期从 28 天缩短至 11 天（效率提升 60.7%）；销售线索到签约的平均转化周期缩短 18%。',
          keyMetrics: ['交付周期 28天 -> 11天', '交付提效 60.7%', '转化周期 -18%'],
          selected: true,
        },
      ],
    },
    {
      id: 'mat_demo_2',
      name: 'Q4_产品路线图与竞争策略备忘录.md',
      fileType: 'md',
      fileSize: 48_200,
      status: 'ready',
      createdAt: now,
      chunks: [
        {
          id: 'chunk_4',
          sourceId: 'mat_demo_2',
          title: '竞品对比与差异化壁垒',
          pageOrSection: '第 1 节 市场格局',
          content:
            '传统工具停留在“单次黑盒生成”，缺乏可控的人机协同；而我们通过“大纲确认闸门 + 占位式结构化排版 + 多模态数据生图”将客户终稿采纳率提升至 86%，远高于行业平均的 41%。',
          keyMetrics: ['终稿采纳率 86%', '行业平均 41%', '返工时间减少 65%'],
          selected: true,
        },
        {
          id: 'chunk_5',
          sourceId: 'mat_demo_2',
          title: 'Q4 重点里程碑与资源规划',
          pageOrSection: '第 3 节 路线图',
          content:
            '10 月上线企业知识库 RAG 深度绑定；11 月发布私有化模板引擎与 PPTX 双向解析；12 月冲击年度 ARR 7.5 亿元目标，研发侧重点向多模态图表生成倾斜。',
          keyMetrics: ['10月 知识库RAG', '11月 模板引擎', '12月 ARR 7.5亿目标'],
          selected: true,
        },
      ],
    },
  ];
}
