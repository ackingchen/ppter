import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  FileText,
  Layers,
  Loader2,
  PanelLeftClose,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { refineOutline, relayoutSlide, runEditorChatInstruction } from '@/services/agent-service';
import { THEME_TEMPLATES } from '@/mocks/templates';
import { useAgentChatStore } from '@/stores/agent-chat.store';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import { useImageGenStore } from '@/stores/image-gen.store';
import { useProjectStore } from '@/stores/project.store';
import { collectDeckVisualSlots } from '@/features/visual-gen/VisualGenDrawer';
import { confirmOutlineAndBuildLayout, enterVisualGenStage } from './workflow-actions';

export function AgentChatPanel() {
  const stage = useProjectStore((s) => s.stage);
  const outline = useProjectStore((s) => s.outline);
  const materials = useProjectStore((s) => s.materials);
  const outlineStreaming = useProjectStore((s) => s.outlineStreaming);
  const layoutStreaming = useProjectStore((s) => s.layoutStreaming);
  const setOutline = useProjectStore((s) => s.setOutline);

  const deck = useDeckStore((s) => s.deck);
  const replaceSlide = useDeckStore((s) => s.replaceSlide);
  const applyThemeToDeck = useDeckStore((s) => s.applyThemeToDeck);
  const updateElement = useDeckStore((s) => s.updateElement);

  const activeSlideId = useEditorUIStore((s) => s.activeSlideId);
  const selectedElementIds = useEditorUIStore((s) => s.selectedElementIds);

  const isBatchRunning = useImageGenStore((s) => s.isBatchRunning);

  const messages = useAgentChatStore((s) => s.messages);
  const isThinking = useAgentChatStore((s) => s.isThinking);
  const addMessage = useAgentChatStore((s) => s.addMessage);
  const updateMessageById = useAgentChatStore((s) => s.updateMessageById);
  const appendToolCallToMessage = useAgentChatStore((s) => s.appendToolCallToMessage);
  const setIsThinking = useAgentChatStore((s) => s.setIsThinking);
  const setChatOpen = useAgentChatStore((s) => s.setChatOpen);

  const [input, setInput] = useState('');
  const [expandedToolMsgIds, setExpandedToolMsgIds] = useState<Record<string, boolean>>({});
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isThinking]);

  const visualSlots = deck ? collectDeckVisualSlots(deck.slides) : [];
  const completedVisuals = visualSlots.filter((s) => s.hasImage).length;

  const placeholderByStage =
    stage === 'outline'
      ? '输入大纲调整指令，如：精简第 3 页要点并突出 ROI...'
      : stage === 'layout_edit'
        ? '对当前页提要求，如：换个版式 / 切换科技蓝主题 / 进入生图...'
        : '输入生图调整指令，如：一键生成全部视觉 / 重绘当前页配图...';

  const handleSend = async () => {
    const text = input.trim();
    if (!text || isThinking) return;
    setInput('');
    addMessage({ role: 'user', content: text });
    setIsThinking(true);

    try {
      if (stage === 'outline' && outline) {
        const refined = await refineOutline(outline, text);
        setOutline(refined);
        addMessage({
          role: 'assistant',
          content: `已根据指令「${text}」完成大纲优化，右侧卡片内容已同步更新。确认无误后可直接生成页面布局。`,
        });
        return;
      }

      if ((stage === 'layout_edit' || stage === 'visual_gen') && deck) {
        const activeSlide = deck.slides.find((s) => s.id === activeSlideId) ?? deck.slides[0];

        if (/生图|生成全部|开始生成/.test(text)) {
          enterVisualGenStage(true);
          return;
        }

        if (/换版式|排版|镜像|布局/.test(text) && activeSlide) {
          const nextSlide = await relayoutSlide(activeSlide, deck.theme);
          replaceSlide(activeSlide.id, nextSlide, 'agent-relayout');
          addMessage({
            role: 'assistant',
            content: `已将第 ${activeSlide.order + 1} 页「${activeSlide.title}」重新排布版式布局。`,
          });
          return;
        }

        const matchedTheme = THEME_TEMPLATES.find(
          (t) =>
            (text.includes('科技') && t.id === 'cobalt-tech') ||
            (text.includes('深色') && t.id === 'obsidian-pro') ||
            (text.includes('暗夜') && t.id === 'obsidian-pro') ||
            (text.includes('绿') && t.id === 'emerald-eco') ||
            (text.includes('刊物') && t.id === 'ivory-editorial') ||
            (text.includes('极简') && t.id === 'zinc-minimal')
        );
        if (matchedTheme) {
          applyThemeToDeck(matchedTheme);
          addMessage({
            role: 'assistant',
            content: `已将整套演示文稿母版切换为「${matchedTheme.name}」，配色与字体层级已同步更新。`,
          });
          return;
        }

        if (activeSlide) {
          const pendingMsgId = addMessage({
            role: 'assistant',
            content: '正在分析指令并按需调用内置画布工具...',
          });
          const result = await runEditorChatInstruction(
            activeSlide,
            text,
            deck,
            materials,
            (log) => appendToolCallToMessage(pendingMsgId, log)
          );
          if (result.slide !== activeSlide) {
            replaceSlide(activeSlide.id, result.slide, 'agent-chat-edit');
          } else {
            const targetPlaceholder =
              activeSlide.elements.find(
                (el) => selectedElementIds.includes(el.id) && el.type === 'image'
              ) ?? activeSlide.elements.find((el) => el.type === 'image');

            if (targetPlaceholder && targetPlaceholder.type === 'image') {
              updateElement(
                activeSlide.id,
                targetPlaceholder.id,
                (draft) => {
                  if (draft.type === 'image') {
                    draft.placeholderMeta.prompt = `${draft.placeholderMeta.prompt}；补充要求：${text}`;
                  }
                },
                'agent-update-prompt'
              );
            }
          }
          updateMessageById(pendingMsgId, { content: result.summary });
          return;
        }

        addMessage({
          role: 'assistant',
          content:
            '已记录您的修改建议。您也可以直接在右侧画布双击文字修改内容、拖拽缩放元素，或点击上方「换版式」快速切换构图。',
        });
      }
    } catch (err) {
      addMessage({
        role: 'assistant',
        content: `执行失败：${(err as Error).message || '请检查模型配置或稍后重试'}`,
      });
    } finally {
      setIsThinking(false);
    }
  };

  return (
    <aside className="w-[280px] xl:w-[336px] shrink-0 border-r bg-background flex flex-col min-h-0">
      {/* Header */}
      <div className="h-12 shrink-0 border-b px-3.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="h-6 w-6 rounded-md bg-primary text-primary-foreground flex items-center justify-center">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <span className="text-xs font-semibold">PPTer Agent</span>
          {(outlineStreaming || layoutStreaming || isBatchRunning || isThinking) && (
            <Badge variant="secondary" className="text-[10px] gap-1 px-1.5 py-0 font-normal">
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
              运行中
            </Badge>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => setChatOpen(false)}
          aria-label="收起 Agent 对话栏"
          title="收起对话栏以最大化画布"
        >
          <PanelLeftClose className="h-3.5 w-3.5 text-muted-foreground" />
        </Button>
      </div>

      {/* Conversation Messages */}
      <ScrollArea className="flex-1 px-3.5 py-4">
        <div className="space-y-4">
          {messages.map((msg) =>
            msg.role === 'user' ? (
              <div key={msg.id} className="flex flex-col items-end gap-1.5">
                {msg.attachments && msg.attachments.length > 0 && (
                  <div className="flex flex-wrap justify-end gap-1 max-w-[90%]">
                    {msg.attachments.map((att, idx) => (
                      <Badge
                        key={`${msg.id}-att-${idx}`}
                        variant="outline"
                        className="text-[10px] font-normal gap-1 bg-background"
                      >
                        <FileText className="h-2.5 w-2.5" />
                        <span className="truncate max-w-[140px]">{att.name}</span>
                      </Badge>
                    ))}
                  </div>
                )}
                <div className="max-w-[90%] rounded-2xl rounded-tr-sm bg-secondary text-secondary-foreground px-3.5 py-2 text-xs leading-relaxed">
                  {msg.content}
                </div>
              </div>
            ) : (
              <div key={msg.id} className="flex items-start gap-2.5">
                <div className="h-6 w-6 rounded-full border bg-muted flex items-center justify-center shrink-0 mt-0.5">
                  <Sparkles className="h-3 w-3 text-foreground" />
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-xs leading-relaxed text-foreground">{msg.content}</p>

                  {/* Agent Built-in Tool Execution Trace */}
                  {msg.toolCalls && msg.toolCalls.length > 0 && (() => {
                    const isExpanded = Boolean(expandedToolMsgIds[msg.id]);
                    const visibleCalls = isExpanded ? msg.toolCalls : msg.toolCalls.slice(-4);
                    const hiddenCount = msg.toolCalls.length - visibleCalls.length;
                    return (
                      <div className="rounded-lg border border-border/70 bg-muted/30 px-2.5 py-2 space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                          <span className="flex items-center gap-1 font-medium">
                            <Wrench className="h-3 w-3" />
                            内置工具调用（{msg.toolCalls.length} 次）
                          </span>
                          {hiddenCount > 0 && (
                            <button
                              type="button"
                              className="underline hover:text-foreground"
                              onClick={() =>
                                setExpandedToolMsgIds((prev) => ({ ...prev, [msg.id]: true }))
                              }
                            >
                              展开全部 {msg.toolCalls.length} 条
                            </button>
                          )}
                        </div>
                        <div className="space-y-1">
                          {visibleCalls.map((tc) => (
                            <div
                              key={tc.id}
                              className="flex items-start gap-1.5 text-[11px] leading-snug"
                            >
                              {tc.status === 'running' ? (
                                <Loader2 className="h-3 w-3 animate-spin text-primary shrink-0 mt-0.5" />
                              ) : tc.status === 'error' ? (
                                <AlertCircle className="h-3 w-3 text-destructive shrink-0 mt-0.5" />
                              ) : (
                                <CheckCircle2 className="h-3 w-3 text-emerald-600 shrink-0 mt-0.5" />
                              )}
                              <span className="font-medium text-foreground/90 shrink-0">
                                {tc.label}
                              </span>
                              <span className="text-muted-foreground truncate">{tc.summary}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Embedded Interactive Workflow Gate Card */}
                  {msg.card && (() => {
                    const isVisualCard = msg.card.type === 'visual_stage';
                    const allDone = isVisualCard && visualSlots.length > 0 && completedVisuals >= visualSlots.length;
                    const cardStatus = isVisualCard
                      ? isBatchRunning
                        ? 'running'
                        : allDone
                          ? 'done'
                          : 'running'
                      : msg.card.status;
                    const cardSubtitle = isVisualCard
                      ? allDone
                        ? `全部 ${visualSlots.length} 个视觉槽位已替换完成`
                        : `${completedVisuals} / ${visualSlots.length} 槽位已替换`
                      : msg.card.subtitle;

                    return (
                    <div className="rounded-xl border bg-muted/35 p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {cardStatus === 'running' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                          )}
                          <span className="text-xs font-semibold truncate">{msg.card.title}</span>
                        </div>
                        {isVisualCard && visualSlots.length > 0 && (
                          <Badge variant="outline" className="font-mono text-[10px] px-1.5 py-0 shrink-0">
                            {completedVisuals}/{visualSlots.length}
                          </Badge>
                        )}
                      </div>

                      {cardSubtitle && (
                        <p className="text-[11px] text-muted-foreground">{cardSubtitle}</p>
                      )}

                      {msg.card.type === 'outline_stage' &&
                        stage === 'outline' &&
                        !outlineStreaming &&
                        outline &&
                        outline.slides.length > 0 && (
                          <Button
                            size="xs"
                            className="w-full"
                            onClick={confirmOutlineAndBuildLayout}
                          >
                            <Layers className="h-3 w-3" />
                            确认大纲，生成页面布局
                            <ArrowRight className="h-3 w-3" />
                          </Button>
                        )}

                      {msg.card.type === 'layout_stage' &&
                        stage === 'layout_edit' &&
                        !layoutStreaming && (
                          <Button
                            size="xs"
                            className="w-full"
                            onClick={() => enterVisualGenStage(false)}
                          >
                            <Sparkles className="h-3 w-3" />
                            确认布局，进入 AI 生图
                            <ArrowRight className="h-3 w-3" />
                          </Button>
                        )}

                      {msg.card.type === 'visual_stage' &&
                        stage === 'visual_gen' &&
                        visualSlots.length > completedVisuals && (
                          <Button
                            size="xs"
                            className="w-full"
                            disabled={isBatchRunning}
                            onClick={() => enterVisualGenStage(true)}
                          >
                            {isBatchRunning ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Sparkles className="h-3 w-3" />
                            )}
                            {isBatchRunning
                              ? '正在批量生成替换中...'
                              : `一键生成剩余 ${visualSlots.length - completedVisuals} 个视觉`}
                          </Button>
                        )}
                    </div>
                    );
                  })()}
                </div>
              </div>
            )
          )}

          {isThinking && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground pl-8">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Agent 正在思考并执行修改...</span>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </ScrollArea>

      {/* Bottom Persistent Chat Composer */}
      <div className="p-3 border-t bg-background shrink-0">
        <div className="rounded-xl border bg-muted/30 p-2 focus-within:ring-1 focus-within:ring-ring transition-shadow">
          <Textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder={placeholderByStage}
            className="border-0 shadow-none focus-visible:ring-0 p-1 resize-none text-xs min-h-[48px] bg-transparent"
          />
          <div className="flex items-center justify-between pt-1">
            <span className="text-[10px] text-muted-foreground pl-1">
              Enter 发送 · 随时对话调整当前页
            </span>
            <Button
              size="icon-xs"
              disabled={!input.trim() || isThinking}
              onClick={handleSend}
              aria-label="发送指令"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </aside>
  );
}
