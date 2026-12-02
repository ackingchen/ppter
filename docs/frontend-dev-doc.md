# PPT 生成 Agent 前端开发文档 (Frontend Development Specification)

> **文档定位**：本文档面向前端工程落地，完整定义「PPT 生成 Agent」前端系统架构、交互流程、核心数据契约、画布编辑引擎、占位区与 AI 生图工作流、前后端接口协议（含 Mock-First 方案）及分阶段研发验收标准。  
> **适用范围**：Web 前端研发（本次优先交付前端全流程与编辑器能力，后端通过 REST + SSE 协议及 MSW Mock 联调）。

---

## 1. 文档概述与产品核心闭环

### 1.1 产品定位
PPT 生成 Agent 是一个 **Human-in-the-Loop（人机协同、分阶段确认）** 的智能演示文稿创作工作台。系统不直接“黑盒一次性出图出稿”，而是将复杂生成拆解为可控的 4 个核心阶段，确保内容逻辑准确、版式可像原生 PPT 一样自由微调、视觉图片贴合页面数据与语境：

1. **Stage 0 · 资料、提示词与模板输入（Input & Template）**：上传多格式参考资料（PDF / DOCX / MD / TXT / PPTX）、粘贴文本、编写提示词，并选择预设模板或自定义母版风格。
2. **Stage 1 · LLM 逐页大纲生成与审核（Outline Gate）**：LLM 基于资料抽取与提示词流式生成逐页大纲卡片（页面类型、核心观点、要点拆解、绑定资料片段、视觉槽位建议）；用户可内联修改、拖拽重排、增删或触发单页/全局 AI 润色，确认无误后放行。
3. **Stage 2 & 3 · 占位符布局生成与类 PPT 可视化编辑（Layout & PPT Editor）**：LLM 根据确认后的大纲生成每页的结构化元素布局；所有背景图、配图、信息图/数据可视化插图先以**语义化占位区域（Placeholder）**呈现。用户可在类 PPT 画布中自由拖拽、缩放、旋转、对齐、编辑富文本、修改占位区生图提示词及绑定数据。
4. **Stage 4 · 生图模型视觉替换与终稿导出（Visual Generation & Export）**：在布局与文案最终确认后，调度生图模型结合全盘风格参数、单页上下文及绑定资料生成高质量背景图、插画与数据视觉图并替换占位区；支持候选图对比、局部重绘、可读性蒙层调节、全屏放映及 PPTX / PDF / 图片导出。

### 1.2 核心状态流转与非破坏性回退路径

```mermaid
flowchart LR
    S0["Stage 0: 资料/提示词/模板输入"] -->|"提交解析与生成请求"| S1["Stage 1: LLM 逐页大纲生成"]
    S1 -->|"用户审阅/编辑大纲"| S1_GATE{"大纲确认闸门"}
    S1_GATE -->|"继续修改/AI 局部重写"| S1
    S1_GATE -->|"确认大纲，生成页面布局"| S2["Stage 2: 含占位区的布局生成"]
    S2 -->|"流式渲染完成"| S3["Stage 3: 类 PPT 可视化编辑"]
    S3 -->|"修改大纲结构(仅受影响页重建)"| S1
    S3 -->|"调整元素/文案/占位区提示词"| S3_GATE{"布局与占位确认闸门"}
    S3_GATE -->|"确认无误，生成视觉图片"| S4["Stage 4: AI 生图替换与调优"]
    S4 -->|"单槽位重绘/换候选图/调蒙层"| S4
    S4 -->|"回退修改布局(标记关联槽位脏状态)"| S3
    S4 -->|"确认终稿"| EXPORT["全屏演示 / PPTX & PDF 导出"]
```

---

## 2. 前端技术栈选型与关键架构决策 (ADR)

### 2.1 技术栈总览

| 领域 | 选型方案 | 版本基线 | 选型理由 |
| :--- | :--- | :--- | :--- |
| 核心框架 | React + TypeScript + Vite | React 19 / TS 5 (strict) / Vite 6 | 生态成熟、强类型契约保障复杂画布状态安全、Vite 热更新极快 |
| UI 与样式 | Tailwind CSS + shadcn/ui (Radix UI) + Lucide Icons | Tailwind v4 | 原子化样式开发效率高，Radix 无障碍原语天然适配编辑器弹出层/菜单/快捷键 |
| 状态管理 | Zustand + Immer + TanStack Query | Zustand 5 / Immer 10 | Zustand 细粒度订阅避免画布卡顿；Immer 简化深层不可变更新与 Patch 历史栈；TanStack Query 管理资料解析/模板等异步服务端状态 |
| 富文本引擎 | TipTap (ProseMirror) | TipTap 2 | 可扩展 JSON 文档模型（天然支持结构化 runs 转 PPTX），对中英文混排、列表、局部加粗/着色支持好 |
| 列表拖拽排序 | `@dnd-kit/core` + `@dnd-kit/sortable` | dnd-kit 6 | 支持 Stage 1 大纲卡片、Stage 3 缩略图栏与图层列表的无障碍高精度拖拽排序 |
| 契约校验 | Zod | Zod 3 | 运行时严格校验 LLM 流式 JSON 输出、修复缺失字段与越界坐标，防止异常数据击穿画布 |
| 流式通信 | Fetch + `ReadableStream` / `@microsoft/fetch-event-source` | - | 原生 `EventSource` 仅支持 GET；Agent 需携带大段提示词与上下文，必须采用 **POST SSE** |
| 导出能力 | 服务端导出 API + `pptxgenjs` (可选前端兜底) | - | 复杂模板母版与矢量字体嵌入由后端高精度生成，前端保留轻量级 `pptxgenjs` 快速预览导出能力 |
| 测试与 Mock | Vitest + React Testing Library + Playwright + MSW | MSW 2 | 先行搭建 MSW Mock 引擎模拟流式 SSE 与生图延迟，实现前端 0 阻塞独立开发与 E2E 回归 |

### 2.2 ADR-001：画布渲染方案选型（Scaled DOM + SVG 辅助层 vs HTML5 Canvas）

**决策结论**：采用 **Scaled DOM（缩放逻辑画布）+ SVG 辅助交互层** 作为编辑器核心渲染架构，**不采用**纯 HTML5 Canvas（Konva / Fabric.js）。

| 评估维度 | Scaled DOM + SVG 辅助层（推荐） | HTML5 Canvas (Konva / Fabric.js) |
| :--- | :--- | :--- |
| **中文 IME 输入法与富文本编辑** | **极佳**。原生支持浏览器输入法候选框定位、双击即用 TipTap 编辑局部字体/字号/列表/行距，无光标偏移与换行失真问题 | **较差**。Canvas 无法原生承载复杂富文本与中文 IME，通常需在编辑态临时叠放 DOM `textarea`，导致字体度量不一致与闪烁 |
| **AI 占位区域交互复杂度** | **极佳**。占位框内包含角色徽章、宽高比标签、Prompt 悬浮预览、绑定资料胶囊、生成进度 Shimmer 动画及操作浮条，React 组件直接渲染维护成本极低 | **高成本**。需手动用 Canvas API 绘制所有徽章、多行截断文本与按钮命中区域，难以复用 shadcn/ui 组件 |
| **画布缩放与清晰度** | **优秀**。外层容器通过 `transform: scale(zoom)` 缩放 `1280×720` 逻辑容器，矢量文字与 SVG 在任意比例下均保持视网膜级锐利 | **良好**。需手动处理 `devicePixelRatio` 与重绘脏矩形，缩放高频操作时文字易出现亚像素模糊 |
| **参考线、框选与变换手柄** | **清晰解耦**。上层独立叠加一层无指针穿透（`pointer-events: none`，手柄自身开启 `auto`）的 DOM/SVG Overlay，统一渲染 8 向缩放柄、旋转柄、智能吸附线与等距标尺 | **耦合度高**。Transformer 与业务图形同处 Canvas 图层树，导出清洗时需剔除辅助节点 |
| **与 PPTX 坐标映射** | **1:1 精确映射**。元素全部基于逻辑坐标 `1280×720` 绝对定位，直接对应 PowerPoint 宽屏 `13.333" × 7.5"`（96 DPI） | 同样支持逻辑坐标映射，但富文本分段样式转换仍需额外交由 DOM/JSON 处理 |

---

## 3. 页面信息架构与分阶段 UI / 交互详细设计

### 3.1 全局顶部工作流导航栏（Global Header & Stepper）

所有阶段共享统一的顶部导航条（高度 `56px`），保证用户随时感知当前所处阶段、保存状态与回退能力：

- **左侧**：项目返回入口 + 可内联编辑的项目标题 + 自动保存状态指示（`已保存` / `保存中...` / `离线变更`）。
- **中部（4 步流程进度条）**：
  - `1. 资料与模板` → `2. 大纲确认` → `3. 布局与内容编辑` → `4. 视觉生图与导出`
  - 已完成阶段可点击回看；未解锁阶段置灰禁用；若用户在 Stage 3 回改 Stage 1 大纲，弹窗提示影响范围。
- **右侧**：全局 `撤销 (Ctrl+Z)` / `重做 (Ctrl+Y)`（Stage 1/3/4 有效）、画布预览按钮（全屏放映）、导出按钮（Stage 3 可导出含占位草稿，Stage 4 导出终稿）。

---

### 3.2 Stage 0：项目创建与资料/提示词/模板输入页

采用 **左右双栏工作区**（左栏输入与资料解析，右栏模板与生成配置）：

1. **资料上传与解析区**：
   - 支持拖拽/点击多文件上传（`.pdf`, `.docx`, `.md`, `.txt`, `.pptx`），展示单文件解析状态（`上传中` → `解析分段中` → `已提取 N 个知识片段` / `失败重试`）。
   - 支持纯文本/大纲笔记粘贴框，自动与上传文件一起归入 `MaterialSource[]`。
   - 点击任意资料可展开**片段抽屉预览**，用户可勾选/剔除特定片段或查看系统提取的数据指标。
2. **核心提示词与演示目标配置**：
   - 主题提示词输入框（支持快捷 Prompt 模板芯片：如“季度业务复盘”“融资路演”“技术方案评审”）。
   - 结构化参数：目标页数范围（如 `8-12 页` / `自动`）、受众定位（高管/客户/技术团队）、语言风格（专业严谨/简洁有力/故事化）、信息密度（精简图文/详实数据）。
3. **模板与主题画廊**：
   - 内置多套结构化主题卡片（预览主色板、标题/正文字体、默认生图视觉风格）。
   - **自定义 PPTX 模板上传入口**：用户上传企业模板 `.pptx` 后，展示提取到的母版配色、字体与版式缩略预览。
4. **底部主行动按钮**：`开始生成逐页大纲`（校验至少存在有效资料或非空提示词）。

---

### 3.3 Stage 1：LLM 逐页大纲生成与审核页

此阶段作为 **内容准确性把关闸门**，不渲染复杂像素排版，聚焦逻辑结构与资料溯源：

1. **流式生成态**：
   - 页面左侧展示整体叙事脉络（总页数、预计时长、章节结构树），右侧按页流式逐张滑入大纲卡片。
   - 生成过程中提供 `停止生成` 按钮；全部完成或停止后进入可编辑审核态。
2. **单页大纲卡片（Outline Slide Card）结构**：
   - **页眉**：页码序号 + 拖拽手柄（`@dnd-kit`）+ 页面类型标签选择器（`cover` 封面 / `agenda` 目录 / `content` 常规内容 / `data` 数据洞察 / `comparison` 对比 / `timeline` 时间线 / `summary` 总结 / `ending` 致谢）+ 单页操作（AI 重写本页 / 向上插入页 / 复制 / 删除）。
   - **主内容区**：可内联编辑的页面标题、副标题、核心结论句（Key Takeaway）、有序/无序要点列表（支持回车新增、Backspace 合并）。
   - **资料溯源标签（Source Binding）**：展示本页关联的 `MaterialChunk` 胶囊标签，悬停可见原文摘录；支持点击增删绑定资料。
   - **视觉占位建议（Visual Intent Preview）**：展示 LLM 规划的配图/图表意图（例如：`[数据视觉] 2024-2026 营收增长对比柱状图`、`[背景图] 极简科技感深蓝几何纹理`），用户可提前微调意图描述。
3. **全局 AI 润色指令栏**：底部悬浮条支持输入全局指令（如“第 3-5 页太啰嗦，合并为两页并突出 ROI 数据”），流式 Diff 更新大纲。
4. **阶段确认闸门**：主按钮 `确认大纲，生成页面布局`（右侧附带当前选定模板摘要，可快捷切换模板后生成）。

---

### 3.4 Stage 2 & 3：含占位符布局生成与类 PPT 交互编辑器（核心模块）

Stage 2 的流式布局生成**无缝衔接**进入 Stage 3 编辑器：左栏缩略图逐页亮起骨架屏并替换为实时微缩画布，用户无需等待全部页面生成完毕即可先行编辑已就绪页面。

#### 3.4.1 编辑器经典四栏布局（ASCII 原型图）

```text
+---------------------------------------------------------------------------------------------------+
| [<-] 项目名称 (已保存)    (1)资料 -> (2)大纲 -> [3.布局与编辑] -> (4)生图与导出   [撤销][重做][放映][导出] |
+---------------------------------------------------------------------------------------------------+
| 插入: [T 文本] [□ 形状] [🖼 图片/占位] [📊 数据图/表] | 对齐: [左/中/右/等距] | 层级: [上/下] | [切换AI视觉面板] |
+---------------+---------------------------------------------------------------+-------------------+
| [缩略图] [图层] |                                                               | 属性检查器         |
|               |                  画布缩放栏: [ - 85% + ] [适应] [网格/参考线]    | (Context-Aware)   |
| +-----------+ |                                                               |                   |
| | 1  封面   | |      +-------------------------------------------------+      | [位置与尺寸]       |
| +-----------+ |      |  标题文本框 (双击编辑 TipTap 富文本)             |      | X: 80   Y: 160    |
|               |      |                                                 |      | W: 560  H: 320    |
| +-----------+ |      |  +-------------------+   +-------------------+  |      | 旋转: 0°  圆角: 8  |
| |*2* 数据页 | |      |  | 要点列表...       |   | ░░░░ 占位区域 ░░░░ |  |      |                   |
| +-----------+ |      |  | - 绑定资料片段    |   | [数据视觉] 16:9   |  |      | [AI 占位配置]     |
|               |      |  +-------------------+   | Prompt: ...       |  |      | 类型: data_visual |
| +-----------+ |      |                          | 绑定: Q3财报.pdf  |  |      | 生图提示词:       |
| | 3  方案   | |      |                          +-------------------+  |      | [多行可编辑框]     |
| +-----------+ |      +-------------------------------------------------+      | 绑定资料: [标签+]  |
|               |                                                               |                   |
| [+ 新增页面]  |                 底部快捷备注栏 (演讲者备注 Speaker Notes)        | [确认并前往生图 ->] |
+---------------+---------------------------------------------------------------+-------------------+
```

#### 3.4.2 完整类 PPT 编辑交互清单

| 交互类别 | 具体能力描述 |
| :--- | :--- |
| **画布视口控制** | 滚轮缩放（`Ctrl/Cmd + Wheel`）、空格键拖拽平移（Pan）、一键“适应屏幕（Fit）”、`50% ~ 200%` 缩放预设 |
| **元素选择机制** | 单击选中、按住 `Shift` 多选、画布空白处拖拽框选（Marquee Selection）、`Ctrl/Cmd + A` 全选当页元素 |
| **直接变换操作** | 拖拽移动（方向键 1px / `Shift+方向键` 10px 微调）、8 向控制点缩放（四角按 `Shift` 锁定宽高比，按 `Alt` 中心对称缩放）、顶部旋转手柄（按 `Shift` 15° 步进吸附） |
| **智能吸附与参考线** | 拖拽/缩放时自动检测页面中心线、安全边距（48px）及同页兄弟元素边缘/中心线，实时显示洋红色辅助对齐线与等间距标尺（距离像素值） |
| **排版与组合** | 多选对齐（左/水平居中/右/顶/垂直居中/底）、水平/垂直等距分布、置于顶层/底层/上移/下移一层、锁定/解锁、隐藏/显示、编组（`Ctrl+G`）与解组（`Ctrl+Shift+G`） |
| **富文本编辑（双击进入）** | 基于 TipTap 实现字体、字号、粗体/斜体/下划线/删除线、文字颜色/高亮、对齐方式、行距、段间距、项目符号/编号列表及**自动字号适配（Auto-fit）** |
| **剪贴板与页面操作** | 跨页/同页复制粘贴（`Ctrl+C/V`）、原位快速复制（`Ctrl+D`）、跨页格式刷（可选增强）、左侧缩略图拖拽重排、右键菜单（复制页/删页/AI 重新排版当前页） |

#### 3.4.3 核心快捷键映射表

| 快捷键（Windows / macOS） | 触发行为 | 作用域 |
| :--- | :--- | :--- |
| `Delete` / `Backspace` | 删除选中元素或选中的幻灯片 | 选中元素 / 缩略图聚焦时（非文本输入态） |
| `Ctrl/Cmd + Z` / `Ctrl/Cmd + Shift + Z` | 撤销 / 重做画布变更 | 全局编辑器 |
| `Ctrl/Cmd + C` / `V` / `X` / `D` | 复制 / 粘贴 / 剪切 / 原位复刻 | 选中元素时 |
| `Ctrl/Cmd + G` / `Ctrl/Cmd + Shift + G` | 编组 / 取消编组 | 多选元素 / 组合元素时 |
| `Arrow` / `Shift + Arrow` | 1px / 10px 方向微调元素位置 | 选中元素时（非文本输入态） |
| `Space + Drag` | 平移画布视口 | 画布聚焦时 |
| `Ctrl/Cmd + 0` | 缩放画布至适应当前视口大小 | 画布聚焦时 |
| `Esc` | 退出富文本编辑态 → 取消元素选中 | 编辑态 / 选中态 |

#### 3.4.4 核心特色：占位区域（Placeholder）的可视化与交互设计

本系统与传统在线 PPT 最大的差异在于 Stage 2/3 中的图片与复杂数据视觉均先以**可控的语义占位区域**存在，设计规范如下：

1. **占位语义分类与差异化视觉呈现**：
   - `background`（整页或局部背景）：淡色网格底纹 + 左上角“背景占位”半透明胶囊，默认锁定于最底层（`zIndex: 0`），点击可专门唤醒背景配置；不遮挡前景文字选区。
   - `illustration`（主题插画 / 概念图）：虚线边框（2px dashed）+ 居中插画图标 + 建议宽高比标签 + 生图 Prompt 摘要（最多 2 行截断）。
   - `data_visual`（基于资料的数据信息图 / 概念结构图）：数据图标 + **绿色数据绑定胶囊**（显示引用的资料名称与关键数值，如 `绑定: 营收增长 +42%`），直观告知用户该图将携带真实资料数据送入生图模型。
   - `photo`（写实摄影场景图）：相机图标 + 景别/构图提示徽章。
   - `diagram`（流程图 / 架构示意图）：拓扑节点图标 + 结构要素摘要。
2. **占位区域双向交互**：
   - 用户可像普通矩形一样自由拖拽、缩放占位框；尺寸变化后，占位框徽章**实时重算目标宽高比**（如 `16:9`、`4:3`、`1:1`、`9:16`）并更新给生图参数。
   - 选中占位框时，右侧属性检查器与框体上方浮动工具条提供：
     - **生图提示词（Prompt）编辑**：直接修改或点击 `AI 润色提示词`。
     - **资料上下文绑定**：勾选当前页关联的 `MaterialChunk` 或手动补充数据要点（直接注入生图上下文）。
     - **模式切换（针对 `data_visual`）**：支持一键将 `data_visual` 占位框切换为可编辑的原生 `TableElement` / `ChartElement`，反之亦然。
     - **占位与实图切换**：也可直接上传本地图片替换占位，跳过该槽位 AI 生图。
3. **布局阶段确认闸门**：右下角或顶部高亮 CTA：`确认布局与占位，开始 AI 生图`（附带当前待生图槽位统计，如 `共 14 个占位区域待生成`）。

---

### 3.5 Stage 4：生图模型视觉替换与终稿预览

进入 Stage 4 时**不切换掉编辑器页面**，而是在保留画布与右侧检查器的基础上，展开**视觉生成控制台（Visual Generation Drawer / Panel）**，做到边生成边查看、边调优：

1. **全局视觉一致性控制**：
   - 全局画风预设（如：3D 商业极简、扁平矢量插画、电影级写实摄影、水彩商务、赛博科技等）与主色调锁定开关（自动注入主题 `ThemeConfig` 色值词）。
2. **批量排队与并发流式渲染**：
   - 点击“一键生成全部占位视觉”后，按页面顺序或优先级队列并发调用生图接口。
   - 画布上对应占位框即时进入 `generating` Shimmer 骨架脉冲态；当某张图片生成完成（`image_slot_completed`），占位框通过平滑淡入（Fade-in）替换为高清图片，左侧缩略图同步刷新。
   - 支持暂停队列、失败槽位一键重试、优先生成当前页。
3. **单槽位精细调优（选中已生成图片时）**：
   - **前后对比（Before / After）**：长按或切换按钮对比原占位意图与当前生图结果。
   - **多候选版本（A/B Variants）**：支持一次生成 2~4 张候选图并在右侧检查器点击切换激活。
   - **局部提示词修改与单张重绘**：微调 Prompt 或补充资料约束后单独重新生成。
   - **非破坏性裁剪与焦点调节（Focal Point）**：拖动裁切焦点，确保人物/核心主体在矩形框内不被边缘裁掉。
   - **背景可读性保护（Scrim / Overlay）**：当槽位为 `background` 或图文混排底层图时，提供**蒙层颜色、透明度（0%–90%）与高斯模糊度**滑块，防止背景过花导致前景文字看不清。
4. **全屏演示与多格式导出**：
   - **Presenter Mode**：全屏 16:9 居中自适应缩放播放，支持键盘翻页、缩略图速览与演讲者备注双屏视图弹窗。
   - **Export Modal**：选择导出格式（`.pptx` 可编辑原文件 / `.pdf` / `.png` 逐页压缩包），展示导出任务进度与下载链接（若仍有未生成的占位区，导出前弹窗提醒“包含 N 个未替换占位区，是否继续”）。

---

## 4. 核心数据模型与 Schema 设计 (TypeScript 契约)

### 4.1 画布逻辑坐标系约定
- **标准宽屏逻辑尺寸**：`1280 × 720`（16:9），全系统（前端编辑器、LLM 布局输出、后端 PPTX 导出）均以此逻辑像素为准。
- **PPTX 物理单位换算基准**：以 96 DPI 计算，逻辑画布 `1280 × 720 px` 精确对应 PowerPoint 宽屏标准尺寸 **`13.333 in × 7.5 in`**（`px / 96 = inches`）。

### 4.2 核心 TypeScript 接口定义

```typescript
// ==========================================
// 1. 工作流与项目基础模型
// ==========================================

export type WorkflowStage = 'input' | 'outline' | 'layout_edit' | 'visual_gen';

export type MaterialStatus = 'uploading' | 'parsing' | 'ready' | 'error';

export interface MaterialChunk {
  id: string;
  sourceId: string;
  title?: string;
  content: string;
  pageOrSection?: string;
  /** 提取出的结构化事实/数据摘要，供 Stage 1 绑定与 Stage 4 生图注入 */
  keyMetrics?: string[];
  selected: boolean;
}

export interface MaterialSource {
  id: string;
  name: string;
  fileType: 'pdf' | 'docx' | 'md' | 'txt' | 'pptx' | 'pasted_text';
  fileSize?: number;
  status: MaterialStatus;
  errorMessage?: string;
  chunks: MaterialChunk[];
  createdAt: string;
}

export interface GenerationPreferences {
  prompt: string;
  targetPageCount: number | 'auto';
  audience: string;
  tone: 'professional' | 'concise' | 'storytelling' | 'persuasive';
  density: 'minimal' | 'balanced' | 'detailed';
  language: 'zh-CN' | 'en-US' | 'bilingual';
}

export interface Project {
  id: string;
  title: string;
  stage: WorkflowStage;
  templateId: string;
  materials: MaterialSource[];
  preferences: GenerationPreferences;
  outline: DeckOutline | null;
  deck: PresentationDeck | null;
  /** 跨阶段脏标记：如大纲修改后或布局调整后，标记受影响页需重新同步/重绘 */
  dirtySlideIds: string[];
  updatedAt: string;
  createdAt: string;
}

// ==========================================
// 2. Stage 1：大纲模型
// ==========================================

export type SlideRoleType =
  | 'cover'
  | 'agenda'
  | 'section'
  | 'content'
  | 'data'
  | 'comparison'
  | 'timeline'
  | 'summary'
  | 'ending';

export interface OutlineVisualHint {
  role: PlaceholderRole;
  description: string;
  suggestedDataBinding?: string;
}

export interface SlideOutlineItem {
  id: string;
  order: number;
  roleType: SlideRoleType;
  title: string;
  subtitle?: string;
  keyTakeaway: string;
  bullets: string[];
  boundChunkIds: string[];
  visualHints: OutlineVisualHint[];
  speakerNotes?: string;
}

export interface DeckOutline {
  id: string;
  deckTitle: string;
  narrativeArcSummary: string;
  slides: SlideOutlineItem[];
  confirmedAt?: string;
}

// ==========================================
// 3. 主题与模板配置模型
// ==========================================

export interface ThemeConfig {
  id: string;
  name: string;
  isCustomTemplate?: boolean;
  colors: {
    primary: string;
    secondary: string;
    accent: string;
    background: string;
    surface: string;
    textPrimary: string;
    textSecondary: string;
    border: string;
  };
  typography: {
    headingFont: string;
    bodyFont: string;
    titleSizePx: number;
    headingSizePx: number;
    bodySizePx: number;
  };
  visualStyle: {
    presetId: string;
    stylePromptSuffix: string;
    defaultCornerRadius: number;
  };
}

// ==========================================
// 4. Stage 2-4：演示文稿与画布元素模型
// ==========================================

export interface PresentationDeck {
  id: string;
  title: string;
  logicalWidth: 1280;
  logicalHeight: 720;
  theme: ThemeConfig;
  slides: Slide[];
}

export interface SlideBackground {
  type: 'solid' | 'gradient' | 'image_placeholder' | 'image';
  solidColor?: string;
  gradientCss?: string;
  /** 当背景为 image_placeholder 或 image 时复用 ImageSlotPayload */
  imageSlot?: Omit<ImageElement, 'id' | 'type' | 'x' | 'y' | 'width' | 'height' | 'rotation' | 'zIndex'>;
}

export interface Slide {
  id: string;
  outlineId: string;
  order: number;
  roleType: SlideRoleType;
  background: SlideBackground;
  elements: SlideElement[];
  speakerNotes: string;
  /** 若用户在 Stage 3 改动过本页布局，可用于标记生图同步状态 */
  layoutDirtyForImageGen?: boolean;
}

export interface BaseElement {
  id: string;
  type: 'text' | 'shape' | 'image' | 'table' | 'chart';
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  zIndex: number;
  opacity: number; // 0 ~ 1
  locked: boolean;
  hidden: boolean;
  groupId?: string;
}

/** 富文本结构：兼容 TipTap JSONContent */
export interface TipTapDocJSON {
  type: 'doc';
  content: Array<Record<string, unknown>>;
}

export interface TextElement extends BaseElement {
  type: 'text';
  content: TipTapDocJSON;
  plainTextFallback: string;
  textStyle: {
    fontFamily: string;
    fontSize: number;
    color: string;
    lineHeight: number;
    textAlign: 'left' | 'center' | 'right' | 'justify';
    verticalAlign: 'top' | 'middle' | 'bottom';
    padding: { top: number; right: number; bottom: number; left: number };
    autoFit: 'none' | 'shrink_text' | 'expand_box';
  };
  fillColor?: string;
  borderColor?: string;
  borderWidth?: number;
  cornerRadius?: number;
}

export interface ShapeElement extends BaseElement {
  type: 'shape';
  shapeKind: 'rect' | 'rounded_rect' | 'ellipse' | 'line' | 'arrow' | 'triangle';
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  cornerRadius?: number;
  dashed?: boolean;
}

// ==========================================
// 5. 核心特色：图片与 AI 占位区域模型
// ==========================================

export type PlaceholderRole =
  | 'background'
  | 'illustration'
  | 'data_visual'
  | 'photo'
  | 'diagram';

export type ImageGenerationStatus =
  | 'idle'       // 处于占位状态，尚未生图
  | 'queued'     // 已进入 Stage 4 队列等待
  | 'generating' // 生图模型生成中
  | 'completed'  // 已生成并替换
  | 'failed';    // 生成失败

export interface ImageCandidate {
  id: string;
  url: string;
  promptUsed: string;
  seed?: number;
  width: number;
  height: number;
  createdAt: string;
}

export interface PlaceholderMeta {
  role: PlaceholderRole;
  /** 送入生图模型的详细描述 */
  prompt: string;
  /** 建议或参考的风格描述 */
  styleHint: string;
  /** 从资料/当前页正文提取并绑定到该槽位的事实数据，用于生成准确的信息图/数据图 */
  boundDataContext: string[];
  boundChunkIds: string[];
  /** 根据元素 width / height 动态计算，如 "16:9", "4:3", "1:1" */
  aspectRatioLabel: string;
  /** 是否在用户改动尺寸或页面文本后被标记为待重绘 */
  isStale?: boolean;
}

export interface ImageElement extends BaseElement {
  type: 'image';
  sourceMode: 'placeholder' | 'ai_generated' | 'uploaded';
  placeholderMeta: PlaceholderMeta;
  generationStatus: ImageGenerationStatus;
  errorMessage?: string;
  candidates: ImageCandidate[];
  activeCandidateId?: string;
  /** 实际展示地址（ai_generated 取激活候选图，uploaded 取上传图） */
  imageUrl?: string;
  crop: {
    objectFit: 'cover' | 'contain';
    focalPointX: number; // 0 ~ 1，默认 0.5
    focalPointY: number; // 0 ~ 1，默认 0.5
    scale: number;       // >= 1
  };
  cornerRadius: number;
  /** 覆盖蒙层（主要用于背景图或压字底图的可读性保护） */
  overlay: {
    enabled: boolean;
    color: string;
    opacity: number;     // 0 ~ 0.9
    blurPx?: number;
  };
}

// ==========================================
// 6. 结构化表格与原生图表模型（可与 data_visual 互转）
// ==========================================

export interface TableElement extends BaseElement {
  type: 'table';
  rows: Array<{
    cells: Array<{
      text: string;
      isHeader?: boolean;
      fillColor?: string;
      textColor?: string;
      align?: 'left' | 'center' | 'right';
    }>;
  }>;
  borderColor: string;
  headerFillColor: string;
}

export interface ChartElement extends BaseElement {
  type: 'chart';
  chartKind: 'bar' | 'line' | 'pie' | 'donut';
  title?: string;
  labels: string[];
  series: Array<{
    name: string;
    data: number[];
    color?: string;
  }>;
  showLegend: boolean;
  /** 保留原始生图意图，允许一键切换回 data_visual AI 信息图占位 */
  fallbackPlaceholderMeta?: PlaceholderMeta;
}

export type SlideElement =
  | TextElement
  | ShapeElement
  | ImageElement
  | TableElement
  | ChartElement;
```

---

## 5. 前端状态管理与画布引擎架构

### 5.1 Zustand 多 Store 分层职责

为避免高频画布拖拽或流式生图状态变更引发全局树级重渲染，状态按更新频率与生命周期拆分为 5 个轻量 Store：

1. **`useProjectStore`**：项目元信息、当前 `WorkflowStage`、`materials` 列表、全局生成偏好 `preferences` 与 `outline`。
2. **`useDeckStore`**（配合 Immer）：持有 `PresentationDeck`（`theme` 与 `slides[]`）。提供原子级 Mutation Actions（如 `updateElement`, `batchUpdateElements`, `reorderSlides`, `replacePlaceholderWithImage`）。
3. **`useEditorUIStore`**（高频易变状态，**不入 Undo 历史栈**）：`activeSlideId`、`selectedElementIds`、`editingTextElementId`、`zoom`、`panOffset`、`snapGuides`、`marqueeBox`、右侧检查器当前 Tab。
4. **`useHistoryStore`**：基于 Immer `produceWithPatches` 的 Undo/Redo 堆栈（上限建议 80 步），仅记录 `useDeckStore` 的实质文档变更，支持连续微调合并（如方向键连续移动在 400ms 内合并为一条历史记录）。
5. **`useImageGenStore`**：管理 Stage 4 生图任务队列（全局画风配置、并发控制状态、各 `elementId` 的实时进度与 SSE 订阅句柄）。

### 5.2 核心数据流图

```mermaid
flowchart TD
    SSE["POST SSE 流式通道 (Outline / Layout / ImageGen)"] -->|"Zod 校验与修复"| STORE_D["useDeckStore / useProjectStore"]
    UI_EVT["用户画布指针与键盘事件"] -->|"60fps 瞬态变换"| ENGINE["Canvas Engine (坐标映射 / 智能吸附)"]
    ENGINE -->|"pointermove: 本地状态/Ref"| OVERLAY["SVG 辅助层 (选框 / 手柄 / 对齐线)"]
    ENGINE -->|"pointerup: 单次原子提交"| HIST["useHistoryStore (Immer Patches)"]
    HIST --> STORE_D
    STORE_D -->|"细粒度 Selector 订阅"| RENDER["Scaled DOM 幻灯片渲染器"]
    STORE_U["useEditorUIStore (选区 / 缩放 / 编辑态)"] --> RENDER
    STORE_U --> OVERLAY
```

### 5.3 画布引擎核心机制

1. **视口缩放与精确坐标换算**：
   - 外层视口监听 `ResizeObserver`，自动计算适应居中缩放比 `fitZoom = Math.min((vw - padding) / 1280, (vh - padding) / 720)`。
   - 指针事件统一通过 `screenToCanvas(clientX, clientY)` 换算为 `1280×720` 逻辑坐标，彻底隔离浏览器分辨率差异：
     ```ts
     const rect = canvasRootEl.getBoundingClientRect();
     const canvasX = (clientX - rect.left) / zoom;
     const canvasY = (clientY - rect.top) / zoom;
     ```
2. **60fps 拖拽与缩放防卡顿模式**：
   - `pointerdown` 启动变换会话，记录初始快照 `initialBounds`；
   - `pointermove` 期间仅更新瞬态变换状态（或通过 `requestAnimationFrame` 更新局部变换 Preview），**不写入 `useHistoryStore` 且不触发侧边缩略图重绘**；
   - `pointerup` 时执行一次原子提交，写入 `useDeckStore` 并生成单条 Undo Patch。
3. **智能吸附与参考线算法**：
   - 提取当前页未选中元素与画布参考基准（`0`, `640`, `1280` 及 `0`, `360`, `720`，加上 `48px` 安全边距）的左/中/右、上/中/下坐标集合；
   - 当拖动边缘差值 `< 6 / zoom` 逻辑像素时触发吸附并输出 `SnapGuide[]` 供 SVG 层绘制洋红虚线与间距数字。
4. **TipTap 双模式渲染优化（性能关键）**：
   - **静止态（默认）**：每页可能存在 5–15 个文本框，缩略图列表更有数十页；静止态下只渲染轻量级无编辑器实例的静态 DOM/React 节点（直接消费 `TipTapDocJSON` 渲染为语义化 `<p><ul><span>`），零 ProseMirror 实例开销。
   - **编辑态（双击进入）**：仅当 `editingTextElementId === element.id` 时，在该元素位置按需挂载唯一的 `<TipTapEditor />` 实例；失焦或按 `Esc` 时提交 JSON 并卸载实例。

---

## 6. 前端工程目录结构

```text
src/
├── app/                          # 应用入口、路由、全局 ErrorBoundary 与 Provider
│   ├── App.tsx
│   ├── routes.tsx
│   └── providers.tsx
├── components/
│   ├── ui/                       # shadcn/ui 基础组件 (Button, Dialog, Popover, Slider, Tabs...)
│   └── layout/                   # GlobalHeader、WorkflowStepper、ExportModal
├── schemas/                      # Zod 运行时校验与 LLM 输出容错修复器
│   ├── outline.schema.ts
│   ├── deck.schema.ts
│   └── sse-events.schema.ts
├── types/                        # 核心 TypeScript 契约定义 (与第 4 节一致)
│   ├── project.ts
│   ├── outline.ts
│   ├── deck.ts
│   └── api.ts
├── stores/                       # Zustand 状态分片
│   ├── project.store.ts
│   ├── deck.store.ts
│   ├── editor-ui.store.ts
│   ├── history.store.ts
│   └── image-gen.store.ts
├── engine/                       # 纯函数画布几何、吸附、快捷键与 TipTap 静态渲染器
│   ├── geometry.ts               # 坐标换算、旋转包围盒、宽高比计算
│   ├── snapping.ts               # 边缘/中心吸附与等间距计算
│   ├── alignment.ts              # 多选对齐与分布算法
│   ├── shortcuts.ts              # 全局快捷键注册与输入态隔离
│   └── tiptap-static-renderer.tsx
├── features/
│   ├── input/                    # Stage 0: 资料上传、片段抽屉、提示词与模板选择
│   ├── outline/                  # Stage 1: 流式大纲卡片、@dnd-kit 排序、溯源绑定与 AI 润色
│   ├── editor/                   # Stage 2 & 3: 类 PPT 四栏编辑器
│   │   ├── components/
│   │   │   ├── TopToolbar.tsx
│   │   │   ├── SlideFilmstrip.tsx
│   │   │   ├── LayerPanel.tsx
│   │   │   ├── CanvasViewport.tsx
│   │   │   ├── SlideStage.tsx
│   │   │   ├── SelectionOverlay.tsx      # SVG/DOM 变换手柄与吸附参考线
│   │   │   ├── PlaceholderCard.tsx       # 占位区域专用交互渲染
│   │   │   ├── ElementRenderer.tsx       # 文本/形状/图片/表格/图表分发渲染
│   │   │   ├── InspectorPanel.tsx        # 右侧上下文属性面板
│   │   │   └── SpeakerNotesBar.tsx
│   │   └── hooks/
│   ├── visual-gen/               # Stage 4: 生图队列控制台、候选图对比、蒙层与风格锁定
│   └── presenter/                # 全屏演示模式与演讲者视图
├── services/
│   └── api/                      # REST 客户端与 POST SSE 流式解析器
│       ├── client.ts
│       ├── sse-client.ts
│       ├── materials.api.ts
│       ├── agent.api.ts
│       └── export.api.ts
└── mocks/                        # MSW Mock-First 联调与演示数据集
    ├── handlers.ts
    ├── sse-simulator.ts
    └── fixtures/
```

---

## 7. 前后端接口契约与流式协议 (Mock-First 方案)

### 7.1 REST 与 SSE 接口清单

| 接口用途 | 方法与路径 | 传输模式 | 核心请求参数 | 核心返回内容 |
| :--- | :--- | :--- | :--- | :--- |
| 上传并解析资料 | `POST /api/projects/:id/materials` | REST (`multipart/form-data`) | 文件流或纯文本 | `MaterialSource`（含初始解析状态） |
| 轮询/获取资料片段 | `GET /api/projects/:id/materials` | REST | - | `MaterialSource[]`（含提取后的 `MaterialChunk[]`） |
| 获取模板与主题库 | `GET /api/templates` | REST | `category?` | `ThemeConfig[]` + 缩略图 URL |
| 上传自定义 PPTX 模板 | `POST /api/templates/custom-pptx` | REST (`multipart/form-data`) | `.pptx` 文件 | 解析出的 `ThemeConfig` 与可用版式列表 |
| 流式生成逐页大纲 | `POST /api/projects/:id/outline/generate` | **POST SSE** | `chunkIds`, `preferences`, `templateId` | 逐页推送大纲卡片事件 |
| 单页/全局 AI 改写大纲 | `POST /api/projects/:id/outline/refine` | **POST SSE** | `slideId?`, `instruction`, `currentOutline` | 局部或全局更新后的 `SlideOutlineItem` |
| 流式生成含占位页布局 | `POST /api/projects/:id/deck/generate-layout` | **POST SSE** | `confirmedOutline`, `templateId`, `slideIds?` | 逐页推送结构化 `Slide` JSON（含占位元数据） |
| 单页 AI 重新排版 | `POST /api/projects/:id/slides/:slideId/relayout` | REST | `slide`, `layoutPreference?` | 保持文案/槽位不变的新布局 `Slide` |
| 批量生成视觉图片 | `POST /api/projects/:id/images/generate-batch` | **POST SSE** | `slots[]`（含 `prompt`, `boundDataContext`, `aspectRatio`, `globalStyle`） | 各槽位排队/生成中/完成/失败状态推送 |
| 单槽位重绘 / AI 润色提示词 | `POST /api/projects/:id/images/regenerate` | REST / SSE | `slideId`, `elementId`, `prompt`, `boundDataContext`, `variantCount` | 新的 `ImageCandidate[]` |
| 保存项目完整状态 | `PUT /api/projects/:id` | REST | `Project` 增量或全量 DTO | `{ updatedAt }` |
| 导出终稿 / 预览稿 | `POST /api/projects/:id/export` | REST | `format: 'pptx' \| 'pdf' \| 'png_zip'`, `deck` | `{ taskId, downloadUrl }` |

### 7.2 关键 SSE 事件格式定义

所有流式接口统一使用标准 SSE 帧格式（`event: <event_name>\ndata: <json>\n\n`）：

```json
// 1. 大纲生成事件 (Stage 1)
event: outline_slide_delta
data: {
  "slideIndex": 2,
  "isFinal": true,
  "slide": {
    "id": "out_slide_3",
    "order": 2,
    "roleType": "data",
    "title": "Q3 核心业务营收同比增长 42%",
    "keyTakeaway": "AI 产品线成为主要增长引擎",
    "bullets": ["总营收达到 1.8 亿元", "企业级客户续费率提升至 118%"],
    "boundChunkIds": ["chunk_12", "chunk_15"],
    "visualHints": [
      {
        "role": "data_visual",
        "description": "展示 2024-2026 Q3 营收跃迁及 AI 业务占比的扁平信息图",
        "suggestedDataBinding": "2024 Q3: 1.27亿 -> 2026 Q3: 1.80亿 (+42%)"
      }
    ]
  }
}

// 2. 布局生成事件 (Stage 2)
event: layout_slide_ready
data: {
  "slideIndex": 2,
  "totalSlides": 10,
  "slide": { "id": "slide_3", "...": "完整 Slide 对象，经 Zod 校验后直接写入 useDeckStore" }
}

// 3. 批量生图状态与结果事件 (Stage 4)
event: image_slot_status
data: { "slideId": "slide_3", "elementId": "el_img_9", "status": "generating", "progress": 45 }

event: image_slot_completed
data: {
  "slideId": "slide_3",
  "elementId": "el_img_9",
  "candidates": [
    {
      "id": "cand_1",
      "url": "https://cdn.example.com/gen/slide3_el9_v1.png",
      "promptUsed": "...",
      "width": 1024,
      "height": 576,
      "createdAt": "2026-11-29T12:10:00Z"
    }
  ]
}

event: image_slot_failed
data: { "slideId": "slide_3", "elementId": "el_img_9", "errorMessage": "生图服务超时，请点击重试" }
```

### 7.3 Mock-First 前端独立开发方案
- 基于 **MSW 2（Mock Service Worker）** 在浏览器 Service Worker 层拦截上述全部 REST 与 POST SSE 请求。
- 编写 `sse-simulator.ts`：通过 `ReadableStream` 按 300ms–800ms 间隔分片推送真实结构的 `outline_slide_delta`、`layout_slide_ready` 与 `image_slot_completed` 事件，使 Stage 0 → Stage 4 的全流程、异常重试、取消生成及编辑器交互无需等待后端即可完整运行与 E2E 测试。

---

## 8. 关键技术难点与工程容错策略

1. **LLM 流式 JSON 容错与坐标越界修复**：
   - LLM 生成的版式坐标偶发溢出 `1280×720` 或缺少可选样式字段。在写入 `useDeckStore` 前统一经过 `normalizeSlideFromLLM()` + Zod Schema `.catch()` / `.default()` 清洗：钳位 `x, y, width, height` 至安全范围、补全默认 `zIndex`（背景固定为 0，文本层大于装饰与图片层）。
   - 文本溢出检测：当文本在给定高度内实际渲染 `scrollHeight > clientHeight` 时，若开启 `autoFit: 'shrink_text'` 则在合理下限（如最小 `12px`）内自动微调字号，或向用户展示轻量的“文本溢出警告角标”。
2. **跨阶段回退与脏状态（Dirty State）保护**：
   - **Stage 3 → Stage 1 回退**：若用户在大纲页仅修改第 4 页，提交确认时仅针对第 4 页重生成布局（或提供“仅更新变更页 / 全量重排”选项），保留用户已在其他页手工精调过的排版。
   - **Stage 4 → Stage 3 回退**：若用户在 Stage 4 后又回到 Stage 3 修改某占位框宽高比（如 `16:9` 改为 `1:1`）或大幅修改绑定数据，将该元素 `placeholderMeta.isStale` 置为 `true` 并展示角标提示“尺寸/内容已变更，建议重新生图”，不强行清空已有图片。
3. **生图尺寸偏差与前景文字可读性保护**：
   - 生图模型返回分辨率未必严格等于元素像素比例，渲染层默认采用 `object-fit: cover` 配合用户可拖动的 `focalPointX / focalPointY`（`object-position`）实现无拉伸自适应裁剪。
   - 针对 AI 生成的背景图局部高亮导致浅色文字看不清的问题，默认在 `background` 槽位启用智能渐变/半透明 Scrim 蒙层（`overlay.enabled: true`），并在右侧检查器一键调节透明度与模糊度。
4. **多页缩略图栏性能控制**：
   - 左侧 Filmstrip 面对 20–50+ 页时，直接全量渲染同等 DOM 节点会带来滚动掉帧：
     - 使用虚拟列表（如 `@tanstack/react-virtual`）按需渲染可视区缩略图；
     - 非激活页缩略图禁用一切指针事件、TipTap 实例与动画，仅渲染纯静态微缩 DOM（`scale(0.14)`）或轻量缓存快照。

---

## 9. 前端分阶段研发计划与验收标准 (Milestones)

| 里程碑 | 核心交付内容 | 可验证验收标准 (Acceptance Criteria) |
| :--- | :--- | :--- |
| **M1：工程脚手架、契约与 Mock 底座** | Vite + React 19 + TS + Tailwind + shadcn/ui 初始化；完成第 4 节全套 TS 类型与 Zod Schema；搭建 5 个 Zustand Store、History Patch 引擎与 MSW Mock SSE 模拟服务 | 1. TypeScript 严格模式零报错构建通过；<br>2. Zod 单元测试覆盖非法坐标修复与流式事件解析；<br>3. MSW 可稳定模拟大纲、布局与生图三类 SSE 流并支持中断 |
| **M2：Stage 0 输入页与 Stage 1 大纲审核页** | 资料上传与片段预览抽屉、提示词配置、模板选择画廊；大纲流式生成、卡片内联编辑、`@dnd-kit` 拖拽排序、资料绑定标签与 AI 改写 | 1. 完整跑通 Stage 0 → Stage 1 状态流转；<br>2. 大纲卡片支持增删改排与关联资料切换；<br>3. 点击“确认大纲”后正确携带大纲快照进入 Stage 2 |
| **M3：Stage 2/3 类 PPT 编辑器核心引擎** | 四栏布局壳子；`1280×720` 缩放画布；选择/框选/拖拽/8向缩放/旋转/智能吸附参考线/对齐分布/组合层级；TipTap 双击富文本编辑；Undo/Redo 与快捷键 | 1. 拖拽与缩放保持流畅（pointerup 提交单条历史）；<br>2. 快捷键（复制粘贴、Undo/Redo、微调、编组、Delete）在文本编辑态与画布态互不冲突；<br>3. 文本富样式修改可正确回写 `TipTapDocJSON` |
| **M4：占位符语义交互、Stage 4 生图与导出** | 5 类占位区差异化视觉与双向交互（Prompt 编辑、资料绑定、`data_visual`/图表互转）；Stage 4 批量生图队列、Shimmer 过渡、候选图 A/B 切换、裁剪焦点与背景蒙层；全屏演示与导出弹窗 | 1. 缩放占位框时宽高比标签实时重算；<br>2. 生图过程中支持暂停/失败重试/单张重绘，完成后平滑替换占位；<br>3. 背景蒙层调节实时生效且全屏播放比例准确 |
| **M5：跨阶段回退、性能优化与 E2E 回归** | Stage 1↔3↔4 脏状态联动与增量重排提示；缩略图虚拟列表优化；Playwright 端到端测试覆盖完整 4 阶段闭环 | 1. 40 页测试文稿下缩略图滚动与单页拖拽无明显卡顿；<br>2. Playwright 自动化测试完整跑通“输入→确认大纲→编辑布局与占位→生图替换→触发导出”全链路 |
