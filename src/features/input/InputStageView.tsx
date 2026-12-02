import React, { useRef, useState } from 'react';
import {
  ArrowUp,
  ClipboardPaste,
  FileText,
  FileUp,
  Layers,
  Palette,
  Paperclip,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import {
  createPastedMaterialSource,
  generateOutlineStream,
  hasValidLlmConfig,
  parseUploadedMaterial,
} from '@/services/agent-service';
import {
  buildThemeFromGordenSkill,
  inspectCustomPptxTemplate,
} from '@/services/gorden-skill-service';
import {
  QUICK_PROMPT_SUGGESTIONS,
  THEME_TEMPLATES,
  createDemoMaterials,
} from '@/mocks/templates';
import { useAgentChatStore } from '@/stores/agent-chat.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import { useImageGenStore } from '@/stores/image-gen.store';
import { startOutlineAbortController, useProjectStore } from '@/stores/project.store';
import { useSettingsStore } from '@/stores/settings.store';
import type { ThemeConfig } from '@/types/deck';
import type { DesignMode } from '@/types/project';

export function InputStageView() {
  const materials = useProjectStore((s) => s.materials);
  const preferences = useProjectStore((s) => s.preferences);
  const templateId = useProjectStore((s) => s.templateId);
  const customThemes = useProjectStore((s) => s.customThemes);
  const addMaterialSource = useProjectStore((s) => s.addMaterialSource);
  const removeMaterialSource = useProjectStore((s) => s.removeMaterialSource);
  const toggleChunkSelected = useProjectStore((s) => s.toggleChunkSelected);
  const updatePreferences = useProjectStore((s) => s.updatePreferences);
  const setTemplateId = useProjectStore((s) => s.setTemplateId);
  const upsertCustomTheme = useProjectStore((s) => s.upsertCustomTheme);
  const setTitle = useProjectStore((s) => s.setTitle);
  const setOutline = useProjectStore((s) => s.setOutline);
  const setOutlineVisualDirection = useProjectStore((s) => s.setOutlineVisualDirection);
  const setDesignMode = useProjectStore((s) => s.setDesignMode);
  const upsertStreamedOutlineSlide = useProjectStore((s) => s.upsertStreamedOutlineSlide);
  const setOutlineStreaming = useProjectStore((s) => s.setOutlineStreaming);
  const setStage = useProjectStore((s) => s.setStage);

  const addMessage = useAgentChatStore((s) => s.addMessage);
  const updateMessageById = useAgentChatStore((s) => s.updateMessageById);
  const resetChat = useAgentChatStore((s) => s.resetChat);
  const setChatOpen = useAgentChatStore((s) => s.setChatOpen);

  const useMockMode = useSettingsStore((s) => s.useMockMode);
  const llmModel = useSettingsStore((s) => s.llmModel);
  const llmBaseUrl = useSettingsStore((s) => s.llmBaseUrl);
  const llmApiKey = useSettingsStore((s) => s.llmApiKey);
  const openSettings = useSettingsStore((s) => s.openSettings);
  const setGordenSkillModalOpen = useEditorUIStore((s) => s.setGordenSkillModalOpen);

  const llmConfigured =
    useMockMode ||
    (Boolean(llmBaseUrl.trim()) &&
      Boolean(llmModel.trim()) &&
      (Boolean(llmApiKey.trim()) || /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(llmBaseUrl.trim())));

  const fileInputRef = useRef<HTMLInputElement>(null);
  const customTplRef = useRef<HTMLInputElement>(null);

  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteBody, setPasteBody] = useState('');
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const allTemplates = [...THEME_TEMPLATES, ...customThemes];
  const activeTemplate = allTemplates.find((t) => t.id === templateId) ?? allTemplates[0];

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files) return;
    for (const file of Array.from(files)) {
      const parsed = await parseUploadedMaterial(file);
      addMaterialSource(parsed);
    }
  };

  const handleAddPasted = () => {
    if (!pasteBody.trim()) return;
    const src = createPastedMaterialSource(pasteTitle.trim() || '粘贴参考文本', pasteBody.trim());
    addMaterialSource(src);
    setPasteTitle('');
    setPasteBody('');
    setPasteOpen(false);
  };

  const handleLoadDemo = () => {
    const demos = createDemoMaterials();
    for (const d of demos) {
      if (!materials.some((m) => m.id === d.id)) {
        addMaterialSource(d);
      }
    }
    if (!preferences.prompt.trim()) {
      updatePreferences({ prompt: QUICK_PROMPT_SUGGESTIONS[0].prompt });
    }
    setTitle('2026 Q3 AI 企业增长与产品战略复盘');
  };

  const handleCustomTemplateUpload = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const inspected = await inspectCustomPptxTemplate(file);
      const parsedTheme = buildThemeFromGordenSkill(
        inspected.detail,
        '',
        undefined,
        {
          masterChrome: inspected.masterChrome,
          wireframes: inspected.wireframes,
        }
      );
      upsertCustomTheme(parsedTheme, true);
      useImageGenStore.getState().setGlobalStylePreset('match-template');
      useImageGenStore.getState().setLockThemePalette(true);
    } catch {
      const customId = `custom_${Date.now()}`;
      const fallbackTheme: ThemeConfig = {
        id: customId,
        name: `${file.name.replace(/\.pptx$/i, '')} (自定义母版)`,
        description: '本地导入的自定义 PPTX 模板（默认极简配色兜底）',
        isCustomTemplate: true,
        colors: {
          primary: '#18181b',
          secondary: '#3f3f46',
          accent: '#2563eb',
          background: '#ffffff',
          surface: '#f8fafc',
          textPrimary: '#18181b',
          textSecondary: '#52525b',
          border: '#e4e4e7',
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
          stylePromptSuffix: 'clean modern enterprise brand visual',
          defaultCornerRadius: 10,
        },
      };
      upsertCustomTheme(fallbackTheme, true);
    }
  };

  const selectedChunkCount = materials.reduce(
    (sum, m) => sum + m.chunks.filter((c) => c.selected).length,
    0
  );
  const canStart = selectedChunkCount > 0 || preferences.prompt.trim().length > 0;

  const handleSubmit = async () => {
    if (!canStart) return;
    if (!useMockMode && !hasValidLlmConfig()) {
      openSettings('models');
      return;
    }
    resetChat();
    setChatOpen(true);

    const userText =
      preferences.prompt.trim() ||
      `请根据我上传的 ${materials.length} 份参考资料生成结构化 PPT 大纲。`;

    addMessage({
      role: 'user',
      content: userText,
      attachments: materials.map((m) => ({
        name: m.name,
        chunks: m.chunks.filter((c) => c.selected).length,
      })),
    });

    const assistantMsgId = addMessage({
      role: 'assistant',
      content: useMockMode
        ? `正在整合 ${selectedChunkCount} 个资料片段，为您规划「${activeTemplate.name}」风格的逐页大纲...`
        : `正在调用 ${llmModel} 整合 ${selectedChunkCount} 个资料片段，为您规划「${activeTemplate.name}」风格的逐页大纲...`,
      card: {
        type: 'outline_stage',
        title: '逐页大纲生成中',
        subtitle: '可随时在右侧编辑要点或绑定资料',
        status: 'running',
      },
    });

    setOutline(null);
    setOutlineStreaming(true);
    setStage('outline');

    const ctrl = startOutlineAbortController();
    try {
      await generateOutlineStream(
        materials,
        preferences,
        (deckTitle, summary, slide) => {
          upsertStreamedOutlineSlide(deckTitle, summary, slide);
          setTitle(deckTitle);
        },
        ctrl.signal,
        activeTemplate,
        (vd) => {
          setOutlineVisualDirection(vd);
        }
      );

      const finalOutline = useProjectStore.getState().outline;
      updateMessageById(assistantMsgId, {
        content: `已为您生成 ${finalOutline?.slides.length ?? 0} 页大纲并关联资料关键指标。您可以在右侧逐页审阅修改，或在下方直接告诉我如何调整；确认无误后点击生成页面布局。`,
        card: {
          type: 'outline_stage',
          title: `大纲已就绪 (${finalOutline?.slides.length ?? 0} 页)`,
          subtitle: `母版：${activeTemplate.name}`,
          status: 'done',
        },
      });
    } catch (err) {
      const isAborted = (err as Error).name === 'AbortError';
      updateMessageById(assistantMsgId, {
        content: isAborted
          ? '已手动停止大纲生成。您可以直接编辑当前已生成的大纲卡片，或点击「重新生成大纲」。'
          : `大纲生成失败：${(err as Error).message || '请检查模型与 API Key 设置'}`,
        card: {
          type: 'outline_stage',
          title: isAborted ? '已停止生成' : '大纲生成中断',
          subtitle: isAborted ? '可继续修改或重新生成' : '请核对模型配置后点击重新生成',
          status: 'done',
        },
      });
    } finally {
      setOutlineStreaming(false);
    }
  };

  return (
    <main
      className="flex-1 flex flex-col items-center justify-center px-4 sm:px-8 py-8 overflow-y-auto bg-background relative"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFiles(true);
      }}
      onDragLeave={() => setIsDraggingFiles(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFiles(false);
        handleFilesSelected(e.dataTransfer.files);
      }}
    >
      {isDraggingFiles && (
        <div className="absolute inset-4 rounded-2xl border-2 border-dashed border-primary bg-background/90 backdrop-blur-xs z-30 flex flex-col items-center justify-center gap-2 pointer-events-none">
          <FileUp className="h-8 w-8 text-primary" />
          <p className="text-sm font-medium">松开即可解析并挂载参考资料</p>
        </div>
      )}

      <div className="w-full max-w-3xl mx-auto space-y-6">
        {/* Hero Headline */}
        <div className="text-center space-y-2.5">
          <Badge variant="secondary" className="font-normal gap-1.5 px-3 py-1">
            <Sparkles className="h-3 w-3" />
            PPTer Agent · 大纲确认 → 占位布局 → 类 PPT 精修 → AI 生图
          </Badge>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            输入资料与想法，协同生成可自由编辑的 PPT
          </h1>
          <p className="text-sm text-muted-foreground">
            先生成逐页大纲供您把关，再输出带占位区域的原生可编辑版式，最后根据上下文精绘视觉插图与数据图表。
          </p>
        </div>

        {/* Unified Agent Composer Box */}
        <div className="rounded-2xl border bg-card shadow-sm focus-within:ring-1 focus-within:ring-ring transition-shadow">
          {/* Attached Material Chips */}
          {materials.length > 0 && (
            <div className="px-4 pt-3.5 pb-1 flex flex-wrap gap-2">
              {materials.map((source) => {
                const activeCount = source.chunks.filter((c) => c.selected).length;
                return (
                  <div
                    key={source.id}
                    className="inline-flex items-center gap-1 rounded-lg border bg-muted/50 px-2.5 py-1 text-xs"
                  >
                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className="inline-flex items-center gap-1.5 hover:underline cursor-pointer"
                        >
                          <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                          <span className="font-medium max-w-[180px] truncate">{source.name}</span>
                          {source.status === 'error' ? (
                            <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                              解析失败
                            </Badge>
                          ) : (
                            <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                              {activeCount}/{source.chunks.length} 片段
                            </Badge>
                          )}
                        </button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-80 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold truncate">{source.name}</span>
                          <span className="text-[11px] text-muted-foreground">
                            {source.status === 'error' ? '错误详情' : '勾选启用片段'}
                          </span>
                        </div>
                        {source.status === 'error' && source.errorMessage && (
                          <p className="text-xs text-destructive leading-relaxed">
                            {source.errorMessage}
                          </p>
                        )}
                        <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                          {source.chunks.map((chunk) => (
                            <label
                              key={chunk.id}
                              className="flex items-start gap-2 p-2 rounded border bg-background hover:bg-muted/40 cursor-pointer text-xs"
                            >
                              <Checkbox
                                checked={chunk.selected}
                                onCheckedChange={() => toggleChunkSelected(source.id, chunk.id)}
                                className="mt-0.5"
                              />
                              <div className="min-w-0 space-y-1">
                                <div className="font-medium truncate">
                                  {chunk.title || chunk.pageOrSection}
                                </div>
                                <p className="text-[11px] text-muted-foreground line-clamp-2">
                                  {chunk.content}
                                </p>
                              </div>
                            </label>
                          ))}
                        </div>
                      </PopoverContent>
                    </Popover>

                    <button
                      type="button"
                      onClick={() => removeMaterialSource(source.id)}
                      className="ml-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                      aria-label={`移除 ${source.name}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Prompt Textarea */}
          <div className="px-4 pt-3 pb-2">
            <Textarea
              rows={3}
              value={preferences.prompt}
              onChange={(e) => updatePreferences({ prompt: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && canStart) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder="描述你想制作的演示文稿主题、受众或核心诉求（Enter 发送，Shift+Enter 换行）..."
              className="border-0 shadow-none focus-visible:ring-0 px-0 py-1 resize-none text-sm min-h-[84px]"
            />
          </div>

          <Separator />

          {/* Composer Bottom Bar */}
          <div className="px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.docx,.md,.txt,.pptx,.json,.csv"
                className="hidden"
                onChange={(e) => handleFilesSelected(e.target.files)}
              />
              <Button
                variant="ghost"
                size="xs"
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip className="h-3.5 w-3.5" />
                上传资料
              </Button>

              <Button variant="ghost" size="xs" onClick={() => setPasteOpen(true)}>
                <ClipboardPaste className="h-3.5 w-3.5" />
                粘贴文本
              </Button>

              {/* Template Picker Popover */}
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="ghost" size="xs">
                    <Palette className="h-3.5 w-3.5" />
                    模板：{activeTemplate.name}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-80 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">选择预设母版风格</span>
                    <input
                      ref={customTplRef}
                      type="file"
                      accept=".pptx"
                      className="hidden"
                      onChange={(e) => handleCustomTemplateUpload(e.target.files)}
                    />
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => customTplRef.current?.click()}
                    >
                      <FileUp className="h-3 w-3" />
                      上传 .pptx
                    </Button>
                  </div>
                  <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                    {allTemplates.map((tpl) => {
                      const active = tpl.id === templateId;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => setTemplateId(tpl.id)}
                          className={cn(
                            'w-full text-left p-2 rounded-lg border flex items-center justify-between gap-2 cursor-pointer transition-colors',
                            active
                              ? 'border-primary bg-accent/50'
                              : 'hover:bg-muted/50'
                          )}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate">{tpl.name}</div>
                            <div className="text-[11px] text-muted-foreground truncate">
                              {tpl.description}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {[tpl.colors.primary, tpl.colors.accent, tpl.colors.background].map(
                              (hex, idx) => (
                                <span
                                  key={`${tpl.id}-sw-${idx}`}
                                  className="h-3.5 w-3.5 rounded-full border border-black/15"
                                  style={{ backgroundColor: hex }}
                                />
                              )
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </PopoverContent>
              </Popover>

              <Button
                variant="ghost"
                size="xs"
                onClick={() => setGordenSkillModalOpen(true)}
                title="从 GordenPPTSkill 21 套模板或自有 .pptx 学习配色与布局风格"
              >
                <Layers className="h-3.5 w-3.5" />
                模板风格库
              </Button>

              <Select
                value={preferences.designMode ?? 'competition-kit'}
                onValueChange={(v) => setDesignMode(v as DesignMode)}
              >
                <SelectTrigger
                  className="h-7 w-auto gap-1 px-2 text-xs border-0 bg-muted/60 hover:bg-muted shadow-none"
                  title="切换 PPT 视觉生成架构"
                >
                  <Sparkles className="h-3 w-3 text-amber-500" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="competition-kit">国赛高定视觉（默认）</SelectItem>
                  <SelectItem value="minimal-classic">极简模板排版</SelectItem>
                </SelectContent>
              </Select>

              {/* Preferences Popover */}
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="ghost" size="xs">
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    参数 ({preferences.targetPageCount === 'auto' ? '自动页数' : `${preferences.targetPageCount}页`})
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-72 space-y-3">
                  <div className="text-xs font-semibold">演示生成偏好</div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <Label>目标页数</Label>
                      <Select
                        value={String(preferences.targetPageCount)}
                        onValueChange={(val) =>
                          updatePreferences({
                            targetPageCount: val === 'auto' ? 'auto' : Number(val),
                          })
                        }
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">智能匹配</SelectItem>
                          <SelectItem value="6">6 页</SelectItem>
                          <SelectItem value="8">8 页</SelectItem>
                          <SelectItem value="10">10 页</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label>风格语气</Label>
                      <Select
                        value={preferences.tone}
                        onValueChange={(val) =>
                          updatePreferences({ tone: val as typeof preferences.tone })
                        }
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="professional">专业严谨</SelectItem>
                          <SelectItem value="concise">简洁有力</SelectItem>
                          <SelectItem value="storytelling">故事叙事</SelectItem>
                          <SelectItem value="persuasive">路演说服</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label>信息密度</Label>
                    <Select
                      value={preferences.density}
                      onValueChange={(val) =>
                        updatePreferences({ density: val as typeof preferences.density })
                      }
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="minimal">极简图文</SelectItem>
                        <SelectItem value="balanced">均衡标准</SelectItem>
                        <SelectItem value="detailed">详实数据</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>目标受众</Label>
                    <Input
                      value={preferences.audience}
                      onChange={(e) => updatePreferences({ audience: e.target.value })}
                      className="h-8 text-xs"
                    />
                  </div>
                </PopoverContent>
              </Popover>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openSettings('models')}
                className={cn(
                  'px-2 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer',
                  llmConfigured
                    ? 'bg-muted/50 text-muted-foreground hover:text-foreground border-border'
                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/40 hover:bg-amber-500/20'
                )}
                title="点击配置大模型接口与 API Key"
              >
                {useMockMode
                  ? 'Mock 演示模式'
                  : llmConfigured
                    ? `模型: ${llmModel}`
                    : '未配置 API Key · 点击设置'}
              </button>
              <Button variant="secondary" size="xs" onClick={handleLoadDemo}>
                <Sparkles className="h-3.5 w-3.5" />
                加载示例资料
              </Button>
              <Button
                size="sm"
                disabled={!canStart}
                onClick={handleSubmit}
                className="rounded-lg gap-1.5"
              >
                <span>开始生成逐页大纲</span>
                <ArrowUp className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>

        {/* Starter Suggestion Chips */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {QUICK_PROMPT_SUGGESTIONS.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                updatePreferences({ prompt: item.prompt });
              }}
              className="rounded-xl border bg-card/60 hover:bg-accent/50 p-3 text-left transition-colors cursor-pointer space-y-1"
            >
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <Sparkles className="h-3 w-3 text-muted-foreground" />
                {item.label}
              </div>
              <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
                {item.prompt}
              </p>
            </button>
          ))}
        </div>
      </div>

      {/* Paste Raw Text Dialog */}
      <Dialog open={pasteOpen} onOpenChange={setPasteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>粘贴参考文本 / 会议纪要</DialogTitle>
            <DialogDescription>
              系统将按空行自动切分为知识片段并提取核心数字指标。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <Input
              placeholder="资料名称（可选，如：Q3 经营会纪要）"
              value={pasteTitle}
              onChange={(e) => setPasteTitle(e.target.value)}
            />
            <Textarea
              rows={6}
              placeholder="在此粘贴正文内容..."
              value={pasteBody}
              onChange={(e) => setPasteBody(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setPasteOpen(false)}>
              取消
            </Button>
            <Button size="sm" disabled={!pasteBody.trim()} onClick={handleAddPasted}>
              加入资料库
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
