import React, { useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Sliders,
  XCircle,
} from 'lucide-react';
import { useTheme } from '@/components/theme-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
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
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  fetchAvailableModels,
  testImageModelConnection,
  testLlmConnection,
} from '@/services/agent-service';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import {
  VISUAL_ART_PRESETS,
  useImageGenStore,
  type VisualArtPresetId,
} from '@/stores/image-gen.store';
import { useProjectStore } from '@/stores/project.store';
import {
  IMAGE_PROVIDER_PRESETS,
  LLM_PROVIDER_PRESETS,
  useSettingsStore,
  type ImageProtocolType,
  type SettingsTabId,
} from '@/stores/settings.store';

const NAV_ITEMS: Array<{
  id: SettingsTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'general', label: '通用与外观', icon: Settings2 },
  { id: 'models', label: '模型与接口', icon: Cpu },
  { id: 'editor', label: '编辑器与生图', icon: Sliders },
];

function ModelSelectorField({
  inputId,
  label,
  value,
  onChange,
  baseUrl,
  apiKey,
  disabled,
  placeholder,
}: {
  inputId: string;
  label: string;
  value: string;
  onChange: (val: string) => void;
  baseUrl: string;
  apiKey: string;
  disabled: boolean;
  placeholder: string;
}) {
  const [fetching, setFetching] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');

  const handleFetchModels = async () => {
    setFetching(true);
    setFetchError(null);
    try {
      const list = await fetchAvailableModels({ baseUrl, apiKey });
      setModels(list);
      setQuery('');
      setPickerOpen(true);
    } catch (err) {
      setFetchError((err as Error).message || '拉取模型失败');
    } finally {
      setFetching(false);
    }
  };

  const filtered = query.trim()
    ? models.filter((m) => m.toLowerCase().includes(query.trim().toLowerCase()))
    : models;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={inputId}>{label}</Label>
        {models.length > 0 && (
          <span className="text-[10px] text-muted-foreground">已拉取 {models.length} 个</span>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <Input
          id={inputId}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="h-8 text-xs font-mono flex-1"
        />

        <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
          {models.length > 0 && (
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                disabled={disabled}
                className="h-8 w-8 shrink-0"
                title="从已拉取模型列表中选择"
                aria-label="展开模型列表"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
            </PopoverTrigger>
          )}
          <PopoverContent align="end" className="w-72 p-2 space-y-2">
            <div className="relative flex items-center">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索模型名称..."
                className="h-7 text-xs pl-7"
              />
            </div>
            <div className="max-h-52 overflow-y-auto space-y-0.5 pr-1">
              {filtered.length === 0 ? (
                <div className="py-4 text-center text-xs text-muted-foreground">
                  无匹配模型
                </div>
              ) : (
                filtered.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      onChange(m);
                      setPickerOpen(false);
                    }}
                    className={cn(
                      'w-full text-left px-2 py-1.5 rounded text-xs font-mono flex items-center justify-between gap-2 cursor-pointer',
                      m === value ? 'bg-accent font-semibold' : 'hover:bg-muted/60'
                    )}
                  >
                    <span className="truncate">{m}</span>
                    {m === value && <Check className="h-3 w-3 shrink-0" />}
                  </button>
                ))
              )}
            </div>
          </PopoverContent>
        </Popover>

        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={disabled || fetching}
          onClick={handleFetchModels}
          className="h-8 shrink-0"
          title="根据当前 URL 和 Key 请求 /models 接口拉取模型列表"
        >
          {fetching ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <RefreshCw className="h-3 w-3" />
          )}
          拉取模型
        </Button>
      </div>

      {fetchError && <p className="text-[11px] text-destructive">{fetchError}</p>}
    </div>
  );
}

export function SettingsModal() {
  const { theme, setTheme } = useTheme();

  const settingsOpen = useSettingsStore((s) => s.settingsOpen);
  const settingsActiveTab = useSettingsStore((s) => s.settingsActiveTab);
  const setSettingsOpen = useSettingsStore((s) => s.setSettingsOpen);
  const setSettingsActiveTab = useSettingsStore((s) => s.setSettingsActiveTab);

  const autoSave = useSettingsStore((s) => s.autoSave);
  const useMockMode = useSettingsStore((s) => s.useMockMode);
  const llmBaseUrl = useSettingsStore((s) => s.llmBaseUrl);
  const llmApiKey = useSettingsStore((s) => s.llmApiKey);
  const llmModel = useSettingsStore((s) => s.llmModel);
  const imageBaseUrl = useSettingsStore((s) => s.imageBaseUrl);
  const imageApiKey = useSettingsStore((s) => s.imageApiKey);
  const imageModel = useSettingsStore((s) => s.imageModel);
  const imageProtocol = useSettingsStore((s) => s.imageProtocol);
  const enableSnapping = useSettingsStore((s) => s.enableSnapping);
  const showGridByDefault = useSettingsStore((s) => s.showGridByDefault);
  const exportIncludeNotes = useSettingsStore((s) => s.exportIncludeNotes);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const resetSettings = useSettingsStore((s) => s.resetSettings);

  const preferences = useProjectStore((s) => s.preferences);
  const updatePreferences = useProjectStore((s) => s.updatePreferences);

  const setShowGrid = useEditorUIStore((s) => s.setShowGrid);

  const globalStylePreset = useImageGenStore((s) => s.globalStylePreset);
  const variantCount = useImageGenStore((s) => s.variantCount);
  const setGlobalStylePreset = useImageGenStore((s) => s.setGlobalStylePreset);
  const setVariantCount = useImageGenStore((s) => s.setVariantCount);

  const llmUrlInputRef = useRef<HTMLInputElement>(null);
  const imgUrlInputRef = useRef<HTMLInputElement>(null);

  const [showLlmKey, setShowLlmKey] = useState(false);
  const [showImgKey, setShowImgKey] = useState(false);
  const [testingLlm, setTestingLlm] = useState(false);
  const [llmTestResult, setLlmTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingImg, setTestingImg] = useState(false);
  const [imgTestResult, setImgTestResult] = useState<{
    ok: boolean;
    message: string;
    previewUrl?: string;
  } | null>(null);

  const handleReset = () => {
    resetSettings();
    setShowGrid(false);
    setGlobalStylePreset('match-template');
    setVariantCount(2);
    updatePreferences({ targetPageCount: 8 });
    setLlmTestResult(null);
    setImgTestResult(null);
  };

  const handleTestLlm = async () => {
    setTestingLlm(true);
    setLlmTestResult(null);
    const res = await testLlmConnection({
      baseUrl: llmBaseUrl,
      apiKey: llmApiKey,
      model: llmModel,
    });
    setLlmTestResult({ ok: res.ok, message: res.message });
    setTestingLlm(false);
  };

  const handleTestImg = async () => {
    setTestingImg(true);
    setImgTestResult(null);
    const res = await testImageModelConnection({
      baseUrl: imageBaseUrl,
      apiKey: imageApiKey,
      model: imageModel,
      protocol: imageProtocol,
    });
    setImgTestResult({ ok: res.ok, message: res.message, previewUrl: res.previewUrl });
    setTestingImg(false);
  };

  const isLlmCustomActive = !LLM_PROVIDER_PRESETS.some(
    (p) => !p.isCustom && p.baseUrl === llmBaseUrl
  );
  const isImgCustomActive = !IMAGE_PROVIDER_PRESETS.some(
    (p) => !p.isCustom && p.baseUrl === imageBaseUrl
  );

  return (
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
      <DialogContent className="sm:max-w-2xl p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b">
          <DialogTitle>工作台设置</DialogTitle>
          <DialogDescription>
            文本模型与生图模型各自独立配置 URL 与 API Key，支持自动拉取模型列表与连通性测试。
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-[440px] max-h-[72vh]">
          {/* Left Settings Navigation */}
          <nav
            aria-label="设置分类"
            className="w-40 shrink-0 border-r bg-muted/30 p-2.5 space-y-1"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = settingsActiveTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSettingsActiveTab(item.id)}
                  className={cn(
                    'w-full flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer text-left',
                    active
                      ? 'bg-background text-foreground shadow-xs border border-border/60'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Settings Content */}
          <div className="flex-1 p-5 overflow-y-auto space-y-5">
            {settingsActiveTab === 'general' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <Label className="text-sm font-medium">界面外观主题</Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      切换工作台的浅色或深色 Zinc 主题模式
                    </p>
                  </div>
                  <Select value={theme} onValueChange={(v) => setTheme(v as 'light' | 'dark')}>
                    <SelectTrigger className="w-32 h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="light">浅色模式</SelectItem>
                      <SelectItem value="dark">深色模式</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <Separator />

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <Label className="text-sm font-medium">自动保存工程状态</Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      编辑大纲或画布元素时自动记录修改快照
                    </p>
                  </div>
                  <Switch
                    checked={autoSave}
                    onCheckedChange={(v) => updateSettings({ autoSave: v })}
                  />
                </div>

                <Separator />

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <Label className="text-sm font-medium">默认生成页数</Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      新建演示文稿时 Stage 0 的默认目标页数
                    </p>
                  </div>
                  <Select
                    value={String(preferences.targetPageCount)}
                    onValueChange={(v) =>
                      updatePreferences({
                        targetPageCount: v === 'auto' ? 'auto' : Number(v),
                      })
                    }
                  >
                    <SelectTrigger className="w-32 h-8 text-xs">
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

                <Separator />

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <Label className="text-sm font-medium">导出 PPTX 包含演讲者备注</Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      将每页 Speaker Notes 写入 PowerPoint 备注区
                    </p>
                  </div>
                  <Switch
                    checked={exportIncludeNotes}
                    onCheckedChange={(v) => updateSettings({ exportIncludeNotes: v })}
                  />
                </div>
              </div>
            )}

            {settingsActiveTab === 'models' && (
              <div className="space-y-4">
                {/* Mock Mode Toggle */}
                <div className="flex items-center justify-between gap-4 rounded-lg border bg-muted/30 p-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Label className="text-sm font-medium">本地 Mock 演示模式</Label>
                      <Badge
                        variant={useMockMode ? 'secondary' : 'default'}
                        className="text-[10px]"
                      >
                        {useMockMode ? 'Mock 模拟中' : '真实 API 模式'}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      关闭后将通过下方配置的真实大模型与生图接口生成大纲、布局和图片
                    </p>
                  </div>
                  <Switch
                    checked={useMockMode}
                    onCheckedChange={(v) => {
                      updateSettings({ useMockMode: v });
                      setLlmTestResult(null);
                      setImgTestResult(null);
                    }}
                  />
                </div>

                {/* 1. LLM Config */}
                <div className="space-y-3 rounded-lg border p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">
                      1. 大纲与排版模型 (LLM · OpenAI 兼容)
                    </span>
                    <Button
                      variant="outline"
                      size="xs"
                      disabled={useMockMode || testingLlm}
                      onClick={handleTestLlm}
                    >
                      {testingLlm && <Loader2 className="h-3 w-3 animate-spin" />}
                      测试 LLM 连接
                    </Button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {LLM_PROVIDER_PRESETS.map((p) => {
                      const active = p.isCustom ? isLlmCustomActive : llmBaseUrl === p.baseUrl;
                      return (
                        <Button
                          key={p.id}
                          type="button"
                          variant={active ? 'secondary' : 'outline'}
                          size="xs"
                          disabled={useMockMode}
                          className="h-6 px-2 text-[11px]"
                          onClick={() => {
                            updateSettings({
                              llmBaseUrl: p.baseUrl,
                              llmModel: p.defaultModel,
                            });
                            setLlmTestResult(null);
                            if (p.isCustom) {
                              setTimeout(() => llmUrlInputRef.current?.focus(), 20);
                            }
                          }}
                        >
                          {p.label}
                        </Button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <Label htmlFor="llm-base-url">Base URL (含 /v1)</Label>
                      <Input
                        ref={llmUrlInputRef}
                        id="llm-base-url"
                        value={llmBaseUrl}
                        disabled={useMockMode}
                        onChange={(e) => updateSettings({ llmBaseUrl: e.target.value })}
                        placeholder="https://api.example.com/v1"
                        className="h-8 text-xs font-mono"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="llm-api-key">API Key（仅存本地）</Label>
                      <div className="relative flex items-center">
                        <Input
                          id="llm-api-key"
                          type={showLlmKey ? 'text' : 'password'}
                          value={llmApiKey}
                          disabled={useMockMode}
                          onChange={(e) => updateSettings({ llmApiKey: e.target.value })}
                          placeholder={useMockMode ? 'Mock 模式下无需填写' : 'sk-...（本地部署可留空）'}
                          className="h-8 text-xs font-mono pr-9"
                        />
                        <button
                          type="button"
                          disabled={useMockMode}
                          onClick={() => setShowLlmKey((v) => !v)}
                          className="absolute right-2.5 text-muted-foreground hover:text-foreground disabled:opacity-40 cursor-pointer"
                          aria-label="显隐 LLM API Key"
                        >
                          {showLlmKey ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  <ModelSelectorField
                    inputId="llm-model"
                    label="模型名称 (支持手动输入或拉取列表选择)"
                    value={llmModel}
                    onChange={(v) => updateSettings({ llmModel: v })}
                    baseUrl={llmBaseUrl}
                    apiKey={llmApiKey}
                    disabled={useMockMode}
                    placeholder="gpt-4o-mini / deepseek-chat / 自定义模型名"
                  />

                  {llmTestResult && (
                    <div
                      className={cn(
                        'rounded-md px-2.5 py-1.5 text-xs flex items-center gap-1.5',
                        llmTestResult.ok
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'bg-destructive/10 text-destructive'
                      )}
                    >
                      {llmTestResult.ok ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span className="break-all">{llmTestResult.message}</span>
                    </div>
                  )}
                </div>

                {/* 2. Independent Image Gen Config */}
                <div className="space-y-3 rounded-lg border p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">2. 视觉生图模型 (Stage 4 · 独立配置)</span>
                    <Button
                      variant="outline"
                      size="xs"
                      disabled={useMockMode || testingImg}
                      onClick={handleTestImg}
                    >
                      {testingImg && <Loader2 className="h-3 w-3 animate-spin" />}
                      测试生图连接
                    </Button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {IMAGE_PROVIDER_PRESETS.map((p) => {
                      const active = p.isCustom ? isImgCustomActive : imageBaseUrl === p.baseUrl;
                      return (
                        <Button
                          key={p.id}
                          type="button"
                          variant={active ? 'secondary' : 'outline'}
                          size="xs"
                          disabled={useMockMode}
                          className="h-6 px-2 text-[11px]"
                          onClick={() => {
                            updateSettings({
                              imageBaseUrl: p.baseUrl,
                              imageModel: p.defaultModel,
                              imageProtocol: p.protocol,
                            });
                            setImgTestResult(null);
                            if (p.isCustom) {
                              setTimeout(() => imgUrlInputRef.current?.focus(), 20);
                            }
                          }}
                        >
                          {p.label}
                        </Button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <Label htmlFor="img-base-url">生图 Base URL (含 /v1)</Label>
                      <Input
                        ref={imgUrlInputRef}
                        id="img-base-url"
                        value={imageBaseUrl}
                        disabled={useMockMode}
                        onChange={(e) => updateSettings({ imageBaseUrl: e.target.value })}
                        placeholder="https://api.example.com/v1"
                        className="h-8 text-xs font-mono"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="img-api-key">生图 API Key（仅存本地）</Label>
                      <div className="relative flex items-center">
                        <Input
                          id="img-api-key"
                          type={showImgKey ? 'text' : 'password'}
                          value={imageApiKey}
                          disabled={useMockMode}
                          onChange={(e) => updateSettings({ imageApiKey: e.target.value })}
                          placeholder={useMockMode ? 'Mock 模式下无需填写' : 'sk-...（本地部署可留空）'}
                          className="h-8 text-xs font-mono pr-9"
                        />
                        <button
                          type="button"
                          disabled={useMockMode}
                          onClick={() => setShowImgKey((v) => !v)}
                          className="absolute right-2.5 text-muted-foreground hover:text-foreground disabled:opacity-40 cursor-pointer"
                          aria-label="显隐生图 API Key"
                        >
                          {showImgKey ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  <ModelSelectorField
                    inputId="img-model"
                    label="生图模型名 (支持手动输入或拉取列表选择)"
                    value={imageModel}
                    onChange={(v) => updateSettings({ imageModel: v })}
                    baseUrl={imageBaseUrl}
                    apiKey={imageApiKey}
                    disabled={useMockMode}
                    placeholder="gpt-image-1 / FLUX.1-schnell / 自定义模型名"
                  />

                  <div className="space-y-1">
                    <Label>生图接口协议</Label>
                    <Select
                      value={imageProtocol}
                      disabled={useMockMode}
                      onValueChange={(v) =>
                        updateSettings({ imageProtocol: v as ImageProtocolType })
                      }
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="openai_images">
                          标准 Images API (/images/generations)
                        </SelectItem>
                        <SelectItem value="chat_multimodal">
                          多模态对话生图 (/chat/completions)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {imgTestResult && (
                    <div
                      className={cn(
                        'rounded-md px-2.5 py-2 text-xs flex items-center justify-between gap-2',
                        imgTestResult.ok
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'bg-destructive/10 text-destructive'
                      )}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {imgTestResult.ok ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="break-all">{imgTestResult.message}</span>
                      </div>
                      {imgTestResult.previewUrl && (
                        <img
                          src={imgTestResult.previewUrl}
                          alt="测试生图预览"
                          className="h-9 w-9 rounded border object-cover shrink-0"
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {settingsActiveTab === 'editor' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <Label className="text-sm font-medium">画布智能吸附与对齐线</Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      拖拽元素时自动吸附画布中心、安全边距与相邻元素边缘
                    </p>
                  </div>
                  <Switch
                    checked={enableSnapping}
                    onCheckedChange={(v) => updateSettings({ enableSnapping: v })}
                  />
                </div>

                <Separator />

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <Label className="text-sm font-medium">默认显示画布辅助网格</Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      在 1280×720 编辑画布上叠加 40px 对齐点阵参考网格
                    </p>
                  </div>
                  <Switch
                    checked={showGridByDefault}
                    onCheckedChange={(v) => {
                      updateSettings({ showGridByDefault: v });
                      setShowGrid(v);
                    }}
                  />
                </div>

                <Separator />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>默认 AI 视觉画风</Label>
                    <Select
                      value={globalStylePreset}
                      onValueChange={(v) => setGlobalStylePreset(v as VisualArtPresetId)}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {VISUAL_ART_PRESETS.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label>单槽位默认候选图数量</Label>
                    <Select
                      value={String(variantCount)}
                      onValueChange={(v) => setVariantCount(Number(v) as 1 | 2 | 3)}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1">1 张</SelectItem>
                        <SelectItem value="2">2 张 (A/B 对比)</SelectItem>
                        <SelectItem value="3">3 张</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="px-5 py-3 border-t bg-muted/20 flex items-center justify-between sm:justify-between">
          <Button variant="ghost" size="sm" onClick={handleReset}>
            <RotateCcw className="h-3.5 w-3.5" />
            恢复默认设置
          </Button>
          <Button size="sm" onClick={() => setSettingsOpen(false)}>
            完成
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
