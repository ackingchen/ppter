import type { DeckOutline, SlideOutlineItem } from '@/types/outline';
import type { DeckVisualDirection, Slide, ThemeConfig } from '@/types/deck';
import type { GenerationPreferences } from '@/types/project';
import {
  pickPrimaryBlueprintForSlide,
  pickReferenceLayoutsForRole,
} from './gorden-skill-service';

// ============================================================================
// 内置固定提示词模板（随 user 消息携带完整母版设计规范与细节生图指令下发）
// ============================================================================

export const OUTLINE_SYSTEM_PROMPT =
  '你是资深商业与学术演示文稿总策划及内容策展人。你的首要职责是深度研读全部参考材料，拒绝过度浓缩成空洞口号或干瘪短要点，用清晰详尽的自然语言（pageBrief）向用户完整解释每一页在整个演示中的作用、将要展示的真实材料干货与数据细节，以及非模板化的视觉呈现思路。你必须严格输出合法纯 JSON 对象（以 { 开头、} 结尾）；所有 JSON 字符串内部严禁出现英文半角双引号 "（如需引号请一律用中文引号「」或“”），禁止输出 Markdown 代码块或额外文字。';

export function formatStyleProfileForPrompt(theme?: ThemeConfig): string {
  const sp = theme?.styleProfile;
  if (!sp) return '';
  return `\n【已学习的模板视觉风格基因（Style DNA —— 必须全程贯彻）】
- 美学定位：${sp.aestheticName}${sp.extractedByVision ? '（多模态视觉直提）' : ''}
- 氛围关键词：${sp.moodKeywords.join(', ')}
- 配色与留白纪律：${sp.paletteRule}
- 卡片与边框质感：${sp.cardChromeStyle}
- SVG 矢量装饰语汇：${sp.svgMotifStyle}
- 配图生图艺术画风：${sp.imageArtDirection}
- 字体与层级节奏：${sp.typographyStyle}${sp.layoutRhythm ? `\n- 版式节奏特征：${sp.layoutRhythm}` : ''}`;
}

export function buildOutlineUserPrompt(
  materialsText: string,
  preferences: GenerationPreferences,
  theme?: ThemeConfig
): string {
  const pageCountDesc =
    preferences.targetPageCount === 'auto' ? '7~9' : String(preferences.targetPageCount);

  const hasVisualRefImages = Boolean(theme?.referenceImages && theme.referenceImages.length > 0);
  const visualImageGuide = hasVisualRefImages
    ? `\n【多模态模板截图视觉参考指令（看图学风格，严禁照搬截图旧文字）】
- 随本消息附带的 ${theme!.referenceImages!.length} 张图片是用户选定参考模板「${theme!.name}」的真实页面截图。
- 请直接用视觉观察截图中的：**底色与主色/强调色比例、卡片边框质感、装饰徽章/箭头的矢量语言、排版呼吸感，以及配图插画/摄影的光影与美术画风**。
- 规划每页 \`pageBrief\` 与 \`presentationStrategy\` 时，请构思如何用现代前端布局 + 与截图同风格的原生 SVG 矢量图解来实现；规划每页 \`visualHints[].description\` 时，把你在截图中看到的色彩、材质与画风精准融入 AI 生图提示词！
- **内容忠实度红线**：绝不抄袭截图里的示例文字或行业名词！所有内容与数值必须 **100% 来源于下方【用户输入需求】与【参考资料片段】**。`
    : '';

  const skillGuideSection = theme?.skillReference
    ? (() => {
        const mc = theme.skillReference.masterChrome;
        return `\n【参考风格灵感（只学风格气质，严禁照搬模板原有文字）】
- 参考模板：${theme.skillReference.name}（${theme.skillReference.introSummary}）
- 视觉语言：${theme.skillReference.visualElements}
${theme.skillReference.designPhilosophy ? `- 设计理念：${theme.skillReference.designPhilosophy}\n` : ''}${mc?.accentSummary ? `- 构图特征：${mc.accentSummary}\n` : ''}- **内容忠实度红线**：整份大纲的主题、业务名称、数据指标与展示方向必须 **100% 来源于下方【用户输入需求】与【参考资料片段】**！`;
      })()
    : '';

  const styleProfileSection = formatStyleProfileForPrompt(theme);

  const isCompetitionKit = preferences.designMode !== 'minimal-classic';
  const competitionDirectorClause = isCompetitionKit
    ? `\n【国赛视觉高定总导演模式已激活（需同时产出全套统一 visualDirection）】
- 你同时担任「国赛金奖 PPT 视觉总导演」，请根据下方参考材料与行业属性自动定调**整套统一视觉系统 \`visualDirection\`**，放入输出 JSON 根对象中：
  1. \`artTitleText\`：把整个项目/汇报提炼为最具代表性的 **2~6 个字核心短词**（例如「控油所治」「齿轮AI」「智瞰茶境」「麦谷丰登」「创面盾士」），后续由 AI 生图制成**大小错落、质感冲击力极强的封面与尾页核心艺术字**！
  2. \`artTitlePlacement\`：封面艺术字摆放位置，仅限 \`"top-left" | "left-center" | "center"\`（依据你构想的封面大图留白位置决定）。
  3. \`chapterNav\`：**4~6 个精炼的整套核心章节短名**（每项 2~5 字，例如 \`["命题介绍", "命题解析", "实现维度", "创新维度", "团队与教育"]\`），整套 PPT 内页顶部将统一渲染这条章节导航栏并自动高亮当前章节；并在每页 \`slides[i]\` 填写对应的 \`chapterLabel\`！
  4. \`palette\` 与 \`isDarkTheme\`：深度贴合用户材料行业主色（如石油工业常用深黑+流光金，医疗/AI常用冰蓝+活力橙，生态茶旅常用翡翠绿+晨光金，非遗红色常用朱红+暖金），确保文字与背景高对比易读。
  5. 4 条面向 \`gpt-image-2.5\` 的精准英文资产 Prompt（绝不留模板废话）：
     - \`coverBgPrompt\`：16:9 封面渐隐融合氛围大图，一侧渲染核心实景/概念视觉，艺术字区域自然渐隐过渡为干净深/浅留白，无任何文字；
     - \`innerBgPrompt\`：16:9 全套内页共用的低干扰极简氛围底纹（中间 85% 区域保持干净低对比，确保前景文字清晰）；
     - \`artTitlePrompt\`：聚焦渲染上述 \`artTitleText\` 这 2~6 字，要求大小错落、金属/渐变/立体笔触艺术字，干净隔离在纯黑 #000000 或纯白 #FFFFFF 无纹理平底上（禁止棋盘格！）；
     - \`uiKitPrompt\`：生成 **2×2 均分四宫格无分割线、无任何文字** 的 UI 透明边框图集（左上切角卡片边框、右上标题丝带、左下指标胶囊、右下底部发光展台），与当前行业质感一致。
  6. \`endingSlogan\`：尾页与封面首尾呼应的 10~20 字升华金句。`
    : '';

  const visualDirectionExample = isCompetitionKit
    ? `,
  "visualDirection": {
    "artTitleText": "智瞰茶境",
    "artTitlePlacement": "left-center",
    "competitionBadge": "创新大赛路演汇报",
    "endingSlogan": "以低空智瞰赋能高山茶园高质量研学落地",
    "chapterNav": ["项目定位", "行业痛点", "技术方案", "课程闭环", "成效规划"],
    "isDarkTheme": true,
    "palette": { "primary": "#f5c451", "secondary": "#94a3b8", "accent": "#d97706", "highlight": "#fbbf24", "background": "#0b0f17", "surface": "#141a26", "textPrimary": "#f8fafc", "textSecondary": "#cbd5e1", "border": "#475569" },
    "materialTextureDesc": "深邃黑曜石底座配合流光金斜切边框质感",
    "coverBgPrompt": "16:9 aerial dusk landscape blending seamlessly into dark negative space on left half, zero text",
    "innerBgPrompt": "16:9 dark obsidian charcoal slide backdrop with ultra-subtle faint corner ambient glow and quiet center, zero text",
    "artTitlePrompt": "Expressive staggered dynamic gold metallic calligraphy Chinese display lettering reading '智瞰茶境' isolated on pure pitch-black #000000 background, zero grid lines",
    "uiKitPrompt": "2x2 grid of 4 gold-and-obsidian luxury beveled UI container frames (card border, title ribbon, metric pill, bottom glow pedestal) with ZERO text and ZERO divider lines on pure pitch-black #000000 background"
  }`
    : '';

  const slideChapterExample = isCompetitionKit
    ? `\n      "chapterLabel": "项目定位",`
    : '';

  const themeSection = theme
    ? `【已选演示模板与视觉基调】
- 模板名称：${theme.name}（${theme.description}）
- 配色体系：主色 ${theme.colors.primary} / 强调色 ${theme.colors.accent} / 画布底色 ${theme.colors.background} / 卡片表面色 ${theme.colors.surface}
- 视觉画风基调：${theme.visualStyle.stylePromptSuffix}${styleProfileSection}${visualImageGuide}${skillGuideSection}`
    : '';

  const templateBindingExample = '';

  return `【系统强制输出协议（请严格遵守）】
你是一个 PPT 演示文稿生成系统的「深度策划与分镜总监」，前端程序将直接用 JSON.parse() 解析你的全部输出。
请务必：
1. 只输出一个合法的纯 JSON 对象，必须以 "{" 开头，以 "}" 结尾，严禁输出 "# 标题"、"## P1" 等 Markdown 文本。${competitionDirectorClause}
2. **深度阅读全部参考资料（严禁过度概括与空洞摘要！）**：
   - 请逐字逐段细读下方【参考资料片段】中的全部事实、机制流程、工具/技术/插件名称、学段或阶段划分、时长/面积/金额/比例等真实数据与案例细节，绝不能只抽取几个高度抽象的 8 字口号（例如严禁只写“项目定位与核心场景”“分层课程与实践体系”这种空壳短语！）。
3. **核心输出字段 \`pageBrief\` 写作规范（每页必填 150~240 字完整自然语言解释，面向用户展示且仅占一个大文本框）**：
   - 不要写成“• 要点一 • 要点二”的项目符号列表，也不要写死最终 PPT 逐字稿，而是像专业策划师面对面给用户审阅方案一样，**用连贯详尽的自然段落**把以下三层内容交代清楚：
     - **第一层（本页作用与叙事价值）**：清晰解释这一页在整个演示文稿中承担什么角色，承接上一页的什么问题，要向目标受众（${preferences.audience}）传递什么不可替代的判断或记忆点；
     - **第二层（具体会展示哪些材料干货）**：详细列出这一页准备从原始资料中调用哪些具体细节——包括明确的做法步骤、软硬件/工具/插件名、阶段拆分、时长配比、真实指标数字、对比项或案例场景等，让用户一眼看清“这页到底有货、讲得实”；
     - **第三层（计划如何视觉化呈现）**：自然说明这页准备采用哪种${
       isCompetitionKit
         ? '高冲击国赛级视觉构图（如多卡片质感边框配 **1~3 张互补的配图** 与高亮数据关键词、弧形多实景拼贴图、左右对比框配底部发光底座金句等）'
         : '非模板化排版与丰富视觉元素组合——鼓励单页搭配 **1~3 张互补的配图**（如多卡片独立顶图、Bento 拼贴图、左右对比实景图、主架构图+实景小图）以及 **多组原生 SVG 矢量图解**（如语义小图标、流程箭头、闭环圆环、仪表进度条、VS 徽章、时间轴节点）'
     }，**相邻两页的视觉呈现方式必须错开，严禁连续多页使用左文右图套路或让画布大片留白**。
4. 请务必把最相关的参考资料 \`chunkId\` 精准填入 \`boundChunkIds\`，严禁编造资料中不存在的数据；封面（cover）与结束页（ending）的 \`visualHints[0].role\` 用 "background"，数据页（data）用 "data_visual" 并在 \`suggestedDataBinding\` 写入关键指标。非纯文字页的 \`visualHints\` **鼓励按需输出 2~3 条互补画面描述**（例如「卡片 1 场景图」「卡片 2 插画」「整体系统示意图」），让后续画布告别单调乏味的单图格局。
5. \`presentationStrategy\` 用一句话凝练概括该页布局策略；\`keyTakeaway\` 保留一句精炼结论摘要；\`bullets\` 可选输出 2~4 条简短关键词锚点供后端检索与兜底兼容使用。
6. 【视觉提示词精细化要求】：每一条 \`visualHints[].description\` 将交给 AI 生图模型或前端视觉设计使用，建议写 **40~80 字**精准画面方向（核心主体与场景、构图视角的留白要求、光影质感及与模板协调的主辅色彩；Stage 2 会继续扩写为完整生图 Prompt，画面中不要出现乱码文字）。
7. 【JSON 零报错语法铁律（极其重要，违者会导致解析失败！）】：
   - 所有 JSON 字符串值（特别是 \`pageBrief\`、\`visualHints[].description\`）内部**严禁出现英文半角双引号 \`"\` 和真实换行符**！正文里需要加引号强调概念时，请**一律改用中文书名号或直角引号 \`「...」\`、中文双引号 \`“...”\`**！
   - 若多页合计输出较长，请紧凑控制每页长度，务必完整输出最末尾的 \`]}\` 闭合符号。

【必须严格遵循的 JSON 结构模板】
{
  "deckTitle": "整份演示文稿标题",
  "narrativeArcSummary": "一句话总结整体叙事逻辑"${visualDirectionExample},
  "slides": [
    {
      "id": "out_1",
      "order": 0,
      "roleType": "cover",${slideChapterExample}
      "title": "主标题",
      "subtitle": "副标题",
      "pageBrief": "作为整份路演汇报的开篇封面，本页承担定调核心价值、建立第一印象的作用，帮助评委在 5 秒内理解项目如何将低空经济无人机技术与高山生态茶园研学结合。画面计划展示项目主标题、面向学校与文旅景区的核心定位标签，以及与后续核心章节呼应的“实景测绘-分层教学-可量化成果”主线提示。视觉上采用清晨薄雾笼罩的生态梯田茶园与无人机航拍大视野氛围底图，左侧预留高对比度暗调排版区承载主副标题与简洁金色细线装饰，营造沉稳专业且富有现场感的开场气质。",
      "keyTakeaway": "以低空无人机技术重构茶园生态研学体验，实现全学段可量化教学交付",
      "presentationStrategy": "全屏氛围背景图配左侧大标题留白与底部核心定位标签条",
      "bullets": ["低空经济与茶园研学定位", "主副标题与核心价值主张"],
      "boundChunkIds": [],
      "visualHints": [
        {
          "role": "background",
          "description": "清晨薄雾笼罩的生态高山梯田茶园航拍广角，一架流线型白色多旋翼无人机平稳掠过翠绿茶垄上空，画面右侧呈现立体茶山与柔和金色晨光轮廓，左侧三分之一处自然过渡为深邃沉稳的墨蓝暗调渐变留白以承载标题文字，电影级写实摄影质感，景深柔和，无文字水印。",
          "suggestedDataBinding": ""
        }
      ],
      "speakerNotes": "开场致意，点明本次汇报的核心目标与业务背景。"${templateBindingExample}
    }
  ]
}
提示：内容/对比/方案页可按需在 \`visualHints\` 中配置 2~3 个不同角度的图片建议（如多张 \`photo\` 或 \`illustration\` + \`diagram\` 组合），供 Stage 2 排入多图卡片或 Bento 网格。
其中 roleType 仅限："cover" | "agenda" | "section" | "content" | "data" | "comparison" | "timeline" | "summary" | "ending"。
visualHints[].role 仅限："background" | "illustration" | "data_visual" | "photo" | "diagram"。${
    theme?.skillReference
      ? '\n请为每页尽量填写匹配的 `templateSlideNumber`（对应上方版式目录中的数字）与精炼的 `templateLayoutNote`。'
      : ''
  }

${themeSection}

【本次任务生成参数】
- 目标页数：${pageCountDesc} 页
- 目标受众：${preferences.audience}
- 风格语气：${preferences.tone}
- 信息密度：${preferences.density}
- 输出语言：${preferences.language}

【用户输入需求】
${preferences.prompt || '请提炼下方资料生成专业演示文稿'}

【参考资料片段】
${materialsText}

请直接输出合法 JSON：`;
}

export const OUTLINE_REFINE_SYSTEM_PROMPT =
  '你是演示文稿大纲编辑助手。请重点更新并丰富目标页的 pageBrief（保持 180~300 字面向用户的自然语言详述，涵盖本页作用、具体材料细节与视觉构想），绝不能压缩回寥寥数个短句或项目符号清单。你必须仅输出完整修订后的纯 JSON 对象（以 { 开头、} 结尾），禁止输出任何额外说明或 Markdown 正文。';

export function buildOutlineRefineUserPrompt(
  outline: DeckOutline,
  instruction: string,
  targetSlideId?: string
): string {
  return `【系统强制输出协议】
请根据用户指令修改下方的 DeckOutline JSON，并仅输出修订后的完整 JSON 对象（必须保持 deckTitle、narrativeArcSummary 与 slides[] 字段完整，且每页保留并按需深化 \`pageBrief\` 详细自然语言说明，切勿把 \`pageBrief\` 退化为几条简短要点，以 { 开头、} 结尾）。

【修改指令】
${instruction}
【作用域】${targetSlideId ? `仅重点调整页面 ID=${targetSlideId} 的 title / pageBrief / presentationStrategy / bullets 等内容，其余页保持完整不变` : '全局大纲优化'}

【当前大纲 JSON】
${JSON.stringify(outline)}

请直接输出修订后的纯 JSON：`;
}

export const COMPETITION_LAYOUT_SYSTEM_PROMPT =
  '你是顶级国赛金奖 PPT 视觉总架构师。本模式采用「全局透明 PNG 资产图集（Asset Kit）+ 可编辑局部高亮富文本 + 顶部章节导航 + 每页专属实景/架构配图」的工业级分层渲染体系。严禁生成任何 type: "svg" 矢量元素！所有边框、丝带、胶囊、发光底座与封面艺术字必须通过 "assetKitKey" 复用生成好的透明生图素材；文本核心数字与关键词用 **...** 包裹实现变色加粗高亮；严禁大片廉价纯色填色块。只输出合法纯 JSON 对象（以 { 开头、} 结尾）。';

export function buildCompetitionLayoutUserPrompt(
  item: SlideOutlineItem,
  index: number,
  total: number,
  boundFacts: string,
  theme: ThemeConfig,
  previousLayouts: string[] = [],
  deckContext?: DeckPromptContext,
  visualDirection?: DeckVisualDirection
): string {
  const artTitle = visualDirection?.artTitleText || '智启未来';
  const placement = visualDirection?.artTitlePlacement || 'left-center';
  const isDark = visualDirection?.isDarkTheme ?? false;
  const hiColor = visualDirection?.palette?.highlight || theme.colors.accent;
  const endingSlogan = visualDirection?.endingSlogan || item.keyTakeaway || '以创新实践赋能高质量发展';
  const chapters = visualDirection?.chapterNav || ['项目背景', '核心痛点', '技术方案', '应用成效', '未来规划'];
  const activeChapter = item.chapterLabel || chapters[0];

  const artBoxCoord =
    placement === 'center'
      ? '{ "x": 290, "y": 140, "width": 700, "height": 200 }'
      : placement === 'top-left'
        ? '{ "x": 56, "y": 96, "width": 640, "height": 184 }'
        : '{ "x": 56, "y": 148, "width": 640, "height": 196 }';

  const roleSpecificGuide =
    item.roleType === 'cover'
      ? `
【封面页专属构图规范（roleType: "cover"）】
1. **background**：必须设置为 \`{ "type": "image_placeholder", "assetKitKey": "cover_bg", "prompt": "${visualDirection?.coverBgPrompt || theme.visualStyle.stylePromptSuffix}" }\`。
2. **核心艺术字（必须且只需放 1 个 \`type: "image"\` 且带 \`assetKitKey: "art_title"\`）**：
   - 推荐坐标：${artBoxCoord}，\`zIndex: 28\`, \`placeholderRole: "art_title"\`, \`assetKitKey: "art_title"\`, \`boundDataContext: ["${artTitle}"]\`。
   - **绝对禁止**再用一个大号 \`text\` 重复写一遍 "${artTitle}"（艺术字图片本身已经渲染了大字）！
3. **副标题与参赛信息牌**：
   - 在艺术字正下方放 1 行醒目副标题（\`fontSize: 22\`, \`color: "${isDark ? '#f8fafc' : theme.colors.textPrimary}"\`）；
   - 下方并排/两行摆放 2~4 个 \`metric_pill\`（每个拆为「1 个 \`image\` (\`assetKitKey: "metric_pill"\`, \`zIndex: 18\`) + 1 个叠在正中央的 \`text\` (\`zIndex: 45\`, \`fontSize: 15\`, 简短展示参赛高校/组别/赛道等元信息)」）。`
      : item.roleType === 'ending'
        ? `
【尾页首尾呼应规范（roleType: "ending"）】
1. **background**：与封面首尾呼应，设置为 \`{ "type": "image_placeholder", "assetKitKey": "cover_bg" }\`。
2. **复用封面艺术字**：居中摆放 \`type: "image"\`, \`assetKitKey: "art_title"\`, \`placeholderRole: "art_title"\`（\`x: 320, y: 150, width: 640, height: 186, zIndex: 28\`）。
3. **升华金句与结语丝带**：下方放 1 条 \`assetKitKey: "title_ribbon"\`（\`x: 220, y: 376, width: 840, height: 84, zIndex: 18\`），并在其正上方叠放居中的加粗金句文本（\`zIndex: 45\`, \`"${endingSlogan}"\`），底部可加 2 个小巧 \`metric_pill\` 展示致谢与联系方式。`
        : `
【内页专属构图规范（高分黄金三明治结构 · 当前章节：${activeChapter}）】
1. **background**：必须复用全套统一的氛围底图 \`{ "type": "image_placeholder", "assetKitKey": "inner_bg", "prompt": "${visualDirection?.innerBgPrompt || theme.visualStyle.stylePromptSuffix}" }\`。
2. **顶部 \`y: 0..56\` 严格留白**：系统会自动在顶部 \`y: 0..52\` 渲染整套统一的「章节导航条（当前高亮：${activeChapter}）」，你的任何元素 \`y\` 必须从 **\`y >= 68\`** 开始！
3. **推荐区域节奏（黄金三明治结构，但相邻页必须变化版式！）**：
   - **页面主抬头区（\`y: 68..134\`）**：左侧可用 \`assetKitKey: "title_ribbon"\` 配精炼页面主标题 \`26~30px bold\`，或居中横幅抬头（不强迫每页固定，错开单调）；
   - **主体核心区（\`y: 146..560\`）**：从下面多种国赛高分构图中择一创新编排（严禁与上页重复！）：
     - **A. 多卡片质感边框矩阵（2~4 列）**：每列底衬 1 个透明 PNG \`assetKitKey: "card_frame"\`（\`zIndex: 12\`），框内安全边距（上下左右内缩 \`18~24px\`）叠放小标题 + 45~85 字高密度**关键词高亮（\`**...**\`）**正文；卡片顶部或中部可嵌专属实景/产品 \`photo\`/\`illustration\` 图！
     - **B. 3~4 联实景画卷 + 下方胶囊/步骤条**：如横向并排 3~4 张不同场景的 \`photo\`（\`zIndex: 20\`），下方接对应数量的 \`card_frame\` 或 \`metric_pill\` 展示实证说明；
     - **C. 左实证卡片 + 右大指标/对比栈**：左侧用 2 个横向 \`card_frame\`（\`zIndex: 12\`）承载痛点/背景详述，右侧用 1 个大 \`card_frame\` 内部纵向叠放 3~4 条 \`metric_pill\`（\`zIndex: 20\`）配合高亮指标文字；
     - **D. 原生图表/架构图混排**：原生 \`chart\` 或 \`table\`（\`zIndex: 32\`）搭配 1~2 张 \`card_frame\` 高亮洞察卡片；
   - **底部发光底座金句区（可选，\`y: 572..690\`）**：跨栏放 1 个 \`assetKitKey: "bottom_stage"\`（\`x: 90, y: 584, width: 1100, height: 108, zIndex: 16\`），并在其正中上方叠放一句精炼加粗（带 \`**关键词**\`）的本页核心结论金句（\`zIndex: 48\`）！`;

  const deckCtxNote = deckContext
    ? `\n【全局上下文】整套标题：${deckContext.deckTitle} | 叙事主线：${deckContext.narrativeArcSummary} | 上页：${deckContext.prevTitle || '无'} | 下页：${deckContext.nextTitle || '无'}`
    : '';
  const historyNote =
    previousLayouts.length > 0
      ? `\n【前几页已用构图（本页必须换花样！】\n${previousLayouts.slice(-3).map((s) => `- ${s}`).join('\n')}`
      : '';

  return `【系统强制输出协议（国赛高定资产架构 —— 零 SVG 版）】
请为第 ${index + 1}/${total} 页输出 \`1280 × 720\` 结构化 JSON（以 { 开头、} 结尾）。

【本页视觉资产与配色档案】
- 主色: ${theme.colors.primary} | 强调高亮色: ${hiColor} | 画布背景: ${theme.colors.background}（${isDark ? '深色高端模式，正文用浅白 #f8fafc/#cbd5e1' : '明亮通透模式，正文用深墨 #0f172a/#475569'}）
- 质感材质描述：${visualDirection?.materialTextureDesc || theme.visualStyle.stylePromptSuffix}
- 可直接通过 \`assetKitKey\` 复用的全局透明资产（\`type: "image"\`, \`placeholderRole: "ui_asset"\`）：
  - \`"card_frame"\`：豪华质感卡片装饰边框（用作卡片底衬容器，\`zIndex: 12\`，内部 \`text\` 留 \`18px\` 内边距放在 \`zIndex: 45+\`！）
  - \`"title_ribbon"\`：横向飘带/流光标题底条（适合 \`height: 54~86\`）
  - \`"metric_pill"\`：横向指标数据/标签胶囊框（适合 \`height: 52~76\`）
  - \`"bottom_stage"\`：底部发光底座/地景剪影（适合跨栏 \`width: 960~1160, height: 96~130\`）
  - \`"art_title"\`：封面/尾页核心艺术字（\`placeholderRole: "art_title"\`）
${deckCtxNote}
${historyNote}
${roleSpecificGuide}

【绝对不可违背的 5 条铁律】
1. **彻底禁用 SVG（ZERO \`type: "svg"\`）**：本模式**绝对禁止**输出任何 \`type: "svg"\` 元素！一切边框、徽章、丝带、发光底座必须改用带 \`assetKitKey\` 的 \`image\` 资产，或让单页专属 \`image\` 占位生图。
2. **强迫使用正文局部高亮语法 \`**关键词/核心数据**\`**：每段核心说明正文（非卡片纯标题）中，必须精选 1~3 个核心数字（如 \`**80%**\`、\`**1200亩**\`）或硬核技术名词用 \`**...**\` 包裹，系统会自动渲染为 \`${hiColor}\` 强调高亮加粗！
3. **Asset 容器与 Text 叠放防裁切纪律**：
   - 用 \`image\`（\`assetKitKey: "card_frame"\`）做卡片边框时，卡片内的 \`text\` 坐标必须严格内缩 \`18~24px\`（\`zIndex >= 45\`），绝不能让文字压出边框外或发生竖向换行截断！
   - 禁止大面积实心填色丑陋矩形框；\`text\` 内部如叠加在 \`card_frame\` / \`metric_pill\` / \`title_ribbon\` 上方，\`fillColor\` 设为 \`"transparent"\`（或省略），不要再用实心 \`fillColor\` 把质感 PNG 边框盖死！
4. **单页独有实景/产品/架构配图（非资产包）**：内页可自由配 **1~4 张**专属 \`photo\` / \`illustration\` / \`diagram\`（不设 \`assetKitKey\`），每张写 **70~130 字**高质感提示词，并在 Stage 4 独立生图。
5. **JSON 语法安全**：所有字符串内部绝不允许出现未转义英文半角双引号 \`"\`（改用 \`「...」\`）和真实换行。

【输出 JSON Schema 示例】
{
  "background": { "type": "image_placeholder", "assetKitKey": "inner_bg" },
  "elements": [
    { "type": "image", "name": "页面标题丝带", "x": 48, "y": 68, "width": 460, "height": 58, "zIndex": 14, "placeholderRole": "ui_asset", "assetKitKey": "title_ribbon", "prompt": "标题飘带底纹", "boundDataContext": [] },
    { "type": "text", "name": "页面主标题", "x": 76, "y": 74, "width": 400, "height": 46, "zIndex": 46, "text": "核心创新与**80%**降解率突破", "fontSize": 24, "fontWeight": "bold", "lineHeight": 1.25, "color": "${theme.colors.textPrimary}", "textAlign": "left", "verticalAlign": "middle" },
    { "type": "image", "name": "卡片1质感边框", "x": 56, "y": 150, "width": 568, "height": 390, "zIndex": 12, "placeholderRole": "ui_asset", "assetKitKey": "card_frame", "prompt": "卡片金属边框", "boundDataContext": [] },
    { "type": "text", "name": "卡片1内容", "x": 80, "y": 176, "width": 520, "height": 330, "zIndex": 48, "text": "**微流控快速检测芯片**\\n依托多通道电化学传感器阵，将样本处理耗时压缩至 **12分钟**，关键指标去除率达 **99%**。", "fontSize": 15, "lineHeight": 1.6, "color": "${theme.colors.textSecondary}", "textAlign": "left", "verticalAlign": "top" },
    { "type": "image", "name": "现场实景配图", "x": 656, "y": 150, "width": 568, "height": 390, "zIndex": 20, "placeholderRole": "photo", "prompt": "清晰写实的科研实验实景特写，光影质感与主题和谐统一...", "boundDataContext": [] },
    { "type": "image", "name": "底部发光底座", "x": 90, "y": 576, "width": 1100, "height": 114, "zIndex": 16, "placeholderRole": "ui_asset", "assetKitKey": "bottom_stage", "prompt": "底部发光圆台", "boundDataContext": [] },
    { "type": "text", "name": "底部结论金句", "x": 160, "y": 592, "width": 960, "height": 76, "zIndex": 50, "text": "全面打通**现场快检与数字化防控闭环**，综合治理成本降低 **45%**", "fontSize": 18, "fontWeight": "bold", "lineHeight": 1.4, "color": "${theme.colors.textPrimary}", "textAlign": "center", "verticalAlign": "middle" }
  ]
}

【用户审阅确认的本页详细规划（pageBrief）】
${item.pageBrief || `${item.keyTakeaway} ${item.bullets.join('；')}`}

【本页结构化大纲元信息】
${JSON.stringify(item)}

【本页关联原始资料】
${boundFacts || '请紧扣页面主题与 pageBrief 规划凝练表达，严禁编造具体数字'}

请直接输出合法纯 JSON：`;
}

export const LAYOUT_SYSTEM_PROMPT =
  '你是精通 Pitch / Keynote / Linear 现代 Web 审美的资深前端视觉设计师与信息图专家。请像专业 PPT 设计师一样善用「底层点阵/几何色块衬底、多图错位拼贴叠压、悬浮压图指标卡与骑缝 SVG 矢量徽章」营造真实景深层次，同时可主动调用内置工具（search_materials / build_svg_widget / inspect_slide_composition）辅助创作与自检。严禁套用千篇一律且死板零叠层的「左列表+右单图」白框模板。只输出合法纯 JSON 对象（以 { 开头、} 结尾）。';

export interface DeckPromptContext {
  deckTitle: string;
  narrativeArcSummary: string;
  prevTitle?: string;
  nextTitle?: string;
}

export function buildLayoutUserPrompt(
  item: SlideOutlineItem,
  index: number,
  total: number,
  boundFacts: string,
  theme: ThemeConfig,
  previousLayouts: string[] = [],
  deckContext?: DeckPromptContext
): string {
  const { skillReference: _omitSkill, referenceImages, ...cleanTheme } = theme;
  const hasVisualRefImages = Boolean(referenceImages && referenceImages.length > 0);
  const visualRefSection = hasVisualRefImages
    ? `
【多模态视觉参考截图创作指令（直接看图学风、多画 SVG、多配视觉图）】
- 随本消息附带的 ${referenceImages!.length} 张图片即为参考模板的真实视觉截图，请直接基于图片进行创作：
  1. **提取截图美学与配色比例**：沿用截图呈现的画布底色、主色调、强调色点缀节奏、字体对比度及卡片/边框质感；
  2. **按截图风格手绘多组原生 SVG（\`type: "svg"\`）**：观察截图中的视觉构件（如细线边框、流向箭头、弧形连接、环形图、进度弧、序号徽章、语义图标、节点拓扑、几何角标等），单页直接组合多个 \`svg\` 元素让画面层次充实；
  3. **按截图画风撰写 Stage 4 多图 Prompt（\`type: "image"\`）**：结合内容需要放 1~3 张互补的配图（如卡片顶图、Bento 拼贴图、左右对比图、场景写实图等），每张都严格贴合截图的光影、色调与材质质感编写 80~150 字精细生图提示词；
  4. **拒绝僵化复刻旧文字或单一排版**：绝不抄写截图里的示例文案，不按死板格子套用，而是结合本页主题自由编排饱满布局！`
    : '';

  const skillStyleSection = _omitSkill
    ? (() => {
        const primaryBp = pickPrimaryBlueprintForSlide(_omitSkill, item);
        const typeScaleStr =
          _omitSkill.typeScale.length > 0
            ? _omitSkill.typeScale.map((t) => `L${t.level}:${t.sizePt}pt`).join(' / ')
            : '常规分级';
        return `
【模板风格灵感与美学约束（只吸收视觉气质，不照搬原模板文案）】
- 参考风格：${_omitSkill.name}（${_omitSkill.introSummary}）
- 视觉气质：${_omitSkill.visualElements}
${_omitSkill.designPhilosophy ? `- 设计理念：${_omitSkill.designPhilosophy}\n` : ''}${_omitSkill.masterChrome?.accentSummary ? `- 母版装饰骨架：${_omitSkill.masterChrome.accentSummary}\n` : ''}- 参考字号梯次：${typeScaleStr}
${primaryBp ? `- 本页构图灵感启发（来自 ${primaryBp.useFor}）：${primaryBp.layout}` : ''}`;
      })()
    : '';

  const styleProfileSection = formatStyleProfileForPrompt(theme);

  const deckContextSection = deckContext
    ? `\n【整份演示文稿上下文（保持全局叙事连贯）】
- 演示标题：${deckContext.deckTitle}
- 整体主线：${deckContext.narrativeArcSummary}
- 上一页标题：${deckContext.prevTitle || '（本页为首页）'} | 下一页标题：${deckContext.nextTitle || '（本页为末页）'}`
    : '';

  const diversityHistorySection =
    previousLayouts.length > 0
      ? `\n【前面页已使用的构图（本页必须换花样，严禁撞车！】\n${previousLayouts
          .slice(-4)
          .map((s) => `- ${s}`)
          .join('\n')}\n⚠️ 严禁连续两页使用相同布局！严禁连续多页做成「顶部框 + 左侧列表 + 右侧 1 张占位图」的懒惰模板！`
      : '';

  return `【系统强制输出协议】
请根据下方【设计系统 Tokens】、【用户审阅确认的本页详细规划（pageBrief）】以及【关联原始资料】，为第 ${index + 1}/${total} 页大纲原创 \`1280 × 720\` 高颜值结构化排版，并仅输出纯 JSON（以 { 开头、} 结尾）。

【设计系统 Tokens】
${JSON.stringify(cleanTheme, null, 2)}
${deckContextSection}
${styleProfileSection}
${visualRefSection}
${skillStyleSection}
${diversityHistorySection}

【核心原则：完整落实 pageBrief 中的干货细节，并做高颜值视觉二次创作！】
1. **完整兑现 \`pageBrief\` 中的实质干货，但严禁把整段解释说明直接贴到画布上**：\`pageBrief\` 是用户审阅并补充修改过的「页面作用 + 具体材料干货 + 视觉构想」说明文字。你必须把其中点到的每一个核心方法、工具/插件名称、数字指标、学段/阶段拆解与对比维度全部落实到本页，但**绝对不能把整段 200 字说明原封不动糊进一个大文本框，也严禁照抄 \`bullets\` 做枯燥项目符号列表（\`• ...\`）**——而是要结合【关联原始资料】拆解重构为卡片短标题、KPI 大数字、表格、图表与 \`type: "svg"\` 矢量图解！
2. **严禁每页标题下面都塞一个大红框/浅色框去复读 \`keyTakeaway\`**：普通页顶部保持高级极简留白（小号眉标 \`12px\` + 强结论主标题 \`28~32px bold\` + 可选 1 行副标或 \`2px\` 细分隔线，不画多余包框）。
3. **优先落地本页 \`pageBrief\` 与 \`presentationStrategy\` 中的视觉呈现构想**：把规划好的呈现形式（如横向卡片+SVG流程箭头、大字KPI+对比图、中心SVG闭环轮、左右对比栏、阶梯递进等）用前端栅格真正画出来！
4. **信息原子化 + 强视觉锚点 + 12 栅格对齐**：
   - 每页必须有一个一眼抓住注意力的视觉中心（如 \`44~58px\` 超大数字指标、精致 \`type: "svg"\` 矢量流程图/圆环/时间轴、原生 \`chart\`/\`table\` 或按需配 \`image\` 场景图）。
   - 卡片内部务必拆分为独立元素：「SVG 小图标或 \`01\` 徽章 + **\`2~8\` 字醒目短标题（\`18~20px bold\`）** + **\`15~38\` 字精炼说明（\`14~15px\`）**」，绝不把 4 段长文字糊在同一个大文本框里！
   - **12 栅格精准对齐坐标参考（主体可用区域 \`x: 56..1224\`，总宽 \`1168px\`）**：
     - 2 等分：左列 \`x: 56, width: 568\` | 右列 \`x: 656, width: 568\`（间距 \`32px\`）
     - 3 等分：\`x: 56 / 454 / 852\`，每列 \`width: 372\`（间距 \`26px\`，中间可放 \`type: "svg"\` 箭头！）
     - 4 等分：\`x: 56 / 354 / 652 / 950\`，每列 \`width: 274\`（间距 \`24px\`）
     - 非对称 5:7 或 7:5：左 \`56 (w: 460)\` + 右 \`548 (w: 676)\`；或左 \`56 (w: 676)\` + 右 \`764 (w: 460)\`

【画面饱满度与「多图 + 多 SVG + 高信息密度」视觉铁律（核心红线，必看！）】
1. **【红线一】严禁大面积纯色/浅粉/浅灰实心填色块 —— 但必须忠实还原所选模板的独特风格气质！**：
   - **绝对禁止**画占满大片画布的廉价实心填色大矩形或粗笨斜切大色块，也**禁止**把浅色主题的内容卡片整块涂成单调沉闷的纯 \`theme.colors.surface\` 实心背景色！
   - 若上方提供了【已学习的模板视觉风格基因】或参考截图，请**严格还原该模板的画布底色基调、卡片质感（cardChromeStyle）、SVG 线条语言（svgMotifStyle）与圆角规范**（例如：暗黑科技模板用深邃 \`${theme.colors.surface}\` 卡片+细高光边框+亮色强调线；暖调杂志模板用纯净纸感白底配极细分割线；深红学术模板用纯白细灰框卡片配深红细顶线与精致序号徽章）；无特定风格基因时，优先采用纯净白底 \`#ffffff\` 配 \`1px\` \`${theme.colors.border}\` 细边框与 \`3px\` \`${theme.colors.accent}\` 细强调线。
   - 实心主色/强调色填充**仅允许用于小巧紧凑的胶囊标签、数字徽章或细分隔线**（如 \`width <= 160, height <= 36\`），绝不能做成大片粗大色块！
2. **【红线二】高内容信息密度铁律 —— 严禁每页只有寥寥几个短词！**：
   - **绝对不允许**一个卡片或大区域里只写 6~12 个字的干瘪标题（如只放「地形手账与影像集」「地理与生态报告」）而留出大片空洞！
   - 每页核心内容/数据/对比/总结/路线图页必须从下方 \`pageBrief\` 与【关联原始资料】中深度提炼 **220~420 字结构化实质干货**，在每张模块卡内拆分为清晰多层元素：
     1. **模块醒目短标题**（\`17~19px bold\`，6~14 字）+ 小巧学段/阶段胶囊；
     2. **充实详述正文**（\`13.5~15px\`，每模块 **45~85 字**，分 2~3 行自然写清具体教学/技术做法、工具/插件名、课时/时长配比、量化数字或实证案例）；
     3. **底部成果/指标微行**（\`12.5~13.5px\`，点出可存档/可评价成果或关键数据）。
3. **高画布饱满度（目标有效填充率 75%~88%，严禁空旷白板！）**：
   - 充分利用 \`1280 × 720\` 画布主内容区（\`y: 136..684\`），常规内容/数据/对比/时间轴页建议精细编排 **14~26 个对齐元素**（包含细边白底卡片、多张配图 \`image\`、多组 \`svg\` 图标/箭头/环形图解、分层标题+详述正文+结论微行 \`text\`）。
4. **打破“单页只放一张图”的惯例：自由放入 1~3 张甚至 4 张 \`type: "image"\`！**：
   - 按内容场景主动组合多图视觉布局，彻底消除单一右侧占位图的审美疲劳：
     - **多图卡片画廊**：3 列或 4 列卡片，每张卡片上半部嵌 1 张独立 \`image\` 场景/插画图（如 \`372×180\` 或 \`274×150\`），搭配卡片边缘骑缝 SVG 主题图标、短标题与 45~85 字详述正文；
     - **Bento 多图拼贴网格**：左侧 1 张大主图 + 右下角错位叠压 1 张细节辅图 + 小巧悬浮指标标签 + 右侧高密度干货卡片；
     - **双图对照 / 阶段演变**：左右或上下配置 2~3 张对照实景图（如痛点场景 vs 改造场景、小学/初中/高中三学段实景），中间用醒目 SVG 箭头或 VS 徽章串联；
     - **图文图解混排**：原生 \`chart\` 或大 SVG 拓扑图搭配 1~2 张真实场景写真图；
   - 支持放入 \`width >= 180, height >= 120\` 的精致卡片顶图/Bento 拼贴小图，每张 \`image\` 必须写独立的 \`80~150\` 字具体生图提示词且贴合自身容器长宽比（背景/封面与纯摄影占位 \`boundDataContext\` 设为 \`[]\`），并**明确融入当前模板的配图艺术画风（${theme.styleProfile?.imageArtDirection || theme.visualStyle.stylePromptSuffix}）**！
5. **自由绘制并组合多组原生 SVG 矢量图（单页建议 3~8 个 \`type: "svg"\`）**：
   - 请同时组合多层精致 SVG 矢量线条图形（${theme.styleProfile?.svgMotifStyle || '少用大面积实心色块，多用通透线性、细描边与双色渐变'}）：
     - **每张卡片/模块专属语义图标与序号徽章**：绘制与内容贴合的矢量线条图标（如飞行器/雷达波纹、叶片/生态环、仪表盘、靶心、盾牌、齿轮、沙漏、双箭头、趋势折线、用户节点等）；
     - **连接与流向路径**：水平/弧线/阶梯上升虚实箭头、时间轴干线、分叉树状连接线、VS 对照徽章；
     - **主视觉矢量信息图与细微点阵背景点缀**：闭环圆环、进度环/半圆仪表、金字塔/漏斗分层图、同心圆细线生态拓扑、以及轻盈稀疏点阵（\`opacity: 0.14~0.22\`）。
   - **SVG 语法安全铁律（防止 JSON 解析失败，必看！）**：
     - \`svgCode\` 内所有 XML/SVG 属性**必须一律使用单引号 \`'...'\`**（例如 \`<svg viewBox='0 0 600 72' xmlns='http://www.w3.org/2000/svg'><defs><marker id='arr' markerWidth='8' markerHeight='8' refX='6' refY='3' orient='auto'><path d='M0,0 L6,3 L0,6 Z' fill='${theme.colors.accent}'/></marker></defs><path d='M20,36 L570,36' stroke='${theme.colors.accent}' stroke-width='3' fill='none' marker-end='url(#arr)'/></svg>\`）；
     - \`svgCode\` 必须是**单行紧凑字符串**（绝不含真实换行符和双引号），必须带有准确的 \`viewBox='0 0 W H'\`（尽量与元素的 \`width\`/\`height\` 比例匹配，保证圆形不变形）。
6. **字体层级与防文字遮挡铁律（极其重要！）**：
   - 坐标系固定为 \`1280 × 720\`；卡片间留 \`18~28px\` 间距，避免元素挤压。
   - **文本框高度公式**：\`height >= 预计行数 * fontSize * lineHeight + paddingTop + paddingBottom + 12\`。宁可多留呼吸空间，绝不截断文字，**严禁使用 \`...\` / \`…\` 省略号截断句子**！
   - 同一层级的页面标题字号全篇一致；卡片内多段内容拆分「短标题 \`text\` + 充实详述正文 \`text\`」。
   - **真实商业 PPT 轻盈层叠美学（禁止粗笨大色块，鼓励精致小巧叠层！）**：
     - **底层轻盈点阵/细线水印（\`zIndex: 2~12\`）**：可在空白角落放低透明度细线 SVG 点阵/同心圆或半透页码装饰水印（如 \`"02"\` 设 \`opacity: 0.06, fontSize: 96, zIndex: 3\`），**不要大块涂色**；
     - **中层主视觉错位拼贴（\`zIndex: 12~32\`）**：允许主图与副图错位叠压拼贴（加 \`2px\` 白边与轻微阴影），提升画面丰富度；
     - **悬浮小巧徽章与骑缝 SVG（\`zIndex: 28~38\`）**：允许精巧紧凑的悬浮指标胶囊（\`width <= 240, height <= 108\`）或带实心白底的 SVG 图标徽章、VS 标、弧形箭头跨边界骑缝叠在卡片与图片边缘！
     - **已内置辅助工具（若当前模型支持工具调用可随时自主触发）**：\`search_materials\` 查原文细节、\`build_svg_widget\` 一键获取高颜值线性/点阵/弧线箭头/仪表环/VS 徽章矢量代码、\`inspect_template_layouts\` 查母版、\`inspect_slide_composition\` 自检画布覆盖率与前景文字零冲突！
   - **严格图层 zIndex（叠层秩序规则，必看！）**：背景底图 \`0\`；半透装饰水印 \`text(opacity<=0.35)\` 或底层细线 SVG \`2~12\`；常规白底细边 \`shape\` \`1~18\`；配图 \`image\` \`10~34\`；悬浮小巧压边 \`shape\` \`25~36\`；骑缝/前景 \`svg\` \`18~38\`；\`table / chart\` \`30~39\`；**所有前景可读文字 \`text(opacity>0.35)\` \`40~60\`（只禁止前景文字互相撞车遮挡！）**。
   - **JSON 字符串安全**：\`text\` 和 \`prompt\` 内部严禁出现未转义的英文半角双引号 \`"\`（如需引用词句请一律使用中文引号 \`「...」\` / \`“...”\`）。
7. **对比度与卡片质感**：
   - 优先遵循上方【模板视觉风格基因】的 \`cardChromeStyle\`；浅色模板卡片常用 \`fillColor: "#ffffff"\`, \`borderColor: "${theme.colors.border}"\`, \`borderWidth: 1\`, \`cornerRadius: ${theme.visualStyle.defaultCornerRadius}\`, \`shadow: "sm"\`，配合顶部或左侧 \`3px\` \`${theme.colors.accent}\` 细强调线；深色模板卡片用高对比浅字 \`${theme.colors.textPrimary}\` 配暗调 \`${theme.colors.surface}\` 底色；深色小标签上的文字必须用高对比浅色 \`#ffffff\`。

【支持的元素 Schema（高信息密度白底细框 + 细强调线 + 多图 + 多 SVG 示例）】
提示：仅封面（cover）与结束页（ending）可用 \`background.type: "image_placeholder"\`；所有常规内容/数据/对比/总结/路线图页请务必设为 \`"background": { "type": "solid", "solidColor": "${theme.colors.background}" }\`，保持画布通透明亮！
{
  "background": { "type": "solid", "solidColor": "${theme.colors.background}" },
  "elements": [
    { "type": "shape", "name": "纯净白底细框卡片1", "x": 56, "y": 146, "width": 364, "height": 490, "zIndex": 4, "shapeKind": "rounded_rect", "fillColor": "#ffffff", "strokeColor": "#e5e7eb", "strokeWidth": 1, "cornerRadius": 12, "shadow": "sm" },
    { "type": "shape", "name": "卡片顶部细强调线1", "x": 56, "y": 146, "width": 364, "height": 4, "zIndex": 8, "shapeKind": "rect", "fillColor": "${theme.colors.accent}" },
    { "type": "image", "name": "卡片1顶部场景图", "x": 68, "y": 162, "width": 340, "height": 176, "zIndex": 22, "placeholderRole": "photo", "prompt": "清晰写实的多旋翼无人机低空飞越绿色生态梯田茶园的航拍特写，晨光柔和，色调和谐...", "boundDataContext": [] },
    { "type": "svg", "name": "骑缝语义徽章1", "x": 214, "y": 316, "width": 44, "height": 44, "zIndex": 34, "svgCode": "<svg viewBox='0 0 44 44' xmlns='http://www.w3.org/2000/svg'><circle cx='22' cy='22' r='20' fill='#ffffff' stroke='${theme.colors.accent}' stroke-width='2'/><path d='M13,22 L19,28 L31,15' stroke='${theme.colors.accent}' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round' fill='none'/></svg>" },
    { "type": "text", "name": "卡片1标题", "x": 72, "y": 370, "width": 332, "height": 34, "zIndex": 45, "text": "小学段：茶园地形手账与航拍影集", "fontSize": 18, "fontWeight": "bold", "lineHeight": 1.3, "color": "${theme.colors.textPrimary}", "textAlign": "left", "verticalAlign": "middle" },
    { "type": "text", "name": "卡片1详述正文", "x": 72, "y": 412, "width": 332, "height": 196, "zIndex": 46, "text": "面向小学阶段以观察感知与动手实践为核心，通过低空无人机基础操控完成茶园地形实景航拍，引导学生手绘「我的茶园地形手账」并整理航拍影像集，形成可展示、可存档的劳动与科学启蒙过程性成果。", "fontSize": 14, "fontWeight": "normal", "lineHeight": 1.55, "color": "${theme.colors.textSecondary}", "textAlign": "left", "verticalAlign": "top" }
  ]
}
可选类型还包括 \`table\`（含 \`rows\`）、\`chart\`（含 \`chartKind\`, \`title\`, \`labels\`, \`series\`）。

【本页详细规划与用户确认说明（pageBrief —— 必须完整落实其中提到的作用、干货细节与呈现思路）】
${item.pageBrief || `${item.keyTakeaway} ${item.bullets.join('；')}`}

【本页结构化大纲元信息（含视觉构想、绑定线索与配图建议）】
${JSON.stringify(item)}

【本页关联原始资料（请优先从中重新提炼高信息密度内容、真实数字与对比点）】
${boundFacts || '请紧扣页面主题与 pageBrief 规划凝练表达，严禁编造具体数字'}

请直接输出纯 JSON：`;
}

export const RELAYOUT_SYSTEM_PROMPT =
  '你是 PPT 排版师。只输出 JSON 数组（以 [ 开头、] 结尾），禁止额外文字。';

export function buildRelayoutUserPrompt(slide: Slide, theme: ThemeConfig): string {
  const simplified = slide.elements.map((e) => ({
    id: e.id,
    type: e.type,
    name: e.name,
    x: e.x,
    y: e.y,
    width: e.width,
    height: e.height,
    zIndex: e.zIndex,
  }));

  const refCandidates =
    theme.skillReference?.layoutCatalog.filter((bp) => bp.wireframe && bp.wireframe.blocks.length > 0) ??
    [];
  const rotatedBp =
    refCandidates.length > 0
      ? refCandidates[(slide.order + 1) % refCandidates.length]
      : null;

  const refNote = rotatedBp
    ? `\n可借鉴同套模板「${rotatedBp.useFor}」(P${rotatedBp.slideNumber}) 的几何空间布局：\n${JSON.stringify(rotatedBp.wireframe)}`
    : '';

  return `【系统强制输出协议】
请在 1280×720 逻辑画布上重新规划更美观平衡、富有景深层次的新版式坐标：确保前景文字清晰互不遮挡，同时善用底层衬底/水印、卡片与图片微叠压及骑缝 SVG 徽章（保留所有元素 id 不变），确保文本框有充足高度不发生文字截断，并仅输出 JSON 数组：
[{"id":"元素id","x":56,"y":56,"width":500,"height":200}]

页面角色：${slide.roleType}，主题主色：${theme.colors.primary}，强调色：${theme.colors.accent}${refNote}
当前元素列表：
${JSON.stringify(simplified)}

请直接输出 JSON 数组：`;
}

export const EDITOR_CHAT_SYSTEM_PROMPT =
  '你是 PPT 协作编辑 Agent。你可以直接调用内置工具（mutate_slide_elements / build_svg_widget / search_materials / inspect_slide_composition）向画布新增 SVG 叠层底纹、箭头、悬浮卡片、配图占位或调整已有元素，也可以直接输出纯 JSON 修改指令。';

export function buildEditorChatUserPrompt(
  slide: Slide,
  instruction: string,
  deckTitle: string
): string {
  const conciseElements = slide.elements.map((el) => ({
    id: el.id,
    type: el.type,
    name: el.name,
    x: el.x,
    y: el.y,
    width: el.width,
    height: el.height,
    zIndex: el.zIndex,
    text: el.type === 'text' ? el.plainTextFallback : undefined,
    fontSize: el.type === 'text' ? el.textStyle.fontSize : undefined,
    prompt: el.type === 'image' ? el.placeholderMeta.prompt : undefined,
  }));

  return `【系统强制输出协议】
请根据用户指令修改或丰富当前幻灯片：
- 若你支持工具调用（tools），**优先调用 \`build_svg_widget\` / \`mutate_slide_elements\`** 直接增删改画布元素（如叠加底层点阵、上升箭头、配图或悬浮卡）后再用一句话总结修改内容；
- 若使用纯 JSON 返回，请仅输出以下格式（以 { 开头、} 结尾）：
{
  "summary": "一句话说明修改了什么",
  "updates": [
    { "id": "元素id", "x": 可选数字, "y": 可选数字, "width": 可选数字, "height": 可选数字, "text": "可选新文本", "fontSize": 可选字号, "color": "可选色值", "prompt": "可选精细新占位提示词" }
  ]
}

整份文稿标题：${deckTitle}
当前页（第 ${slide.order + 1} 页）元素：${JSON.stringify(conciseElements)}
用户修改指令：${instruction}`;
}
