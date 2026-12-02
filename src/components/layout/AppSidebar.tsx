import React from 'react';
import {
  FileText,
  History,
  Layers,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Presentation,
  Settings,
  Sun,
} from 'lucide-react';
import { useTheme } from '@/components/theme-provider';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useAgentChatStore } from '@/stores/agent-chat.store';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import { useProjectStore } from '@/stores/project.store';
import { useSettingsStore } from '@/stores/settings.store';

const EXAMPLE_HISTORY = [
  { id: 'hist_1', title: '2026 Q2 商业化复盘', time: '昨天' },
  { id: 'hist_2', title: '企业级 RAG 架构方案', time: '3天前' },
];

export function AppSidebar() {
  const { theme, toggleTheme } = useTheme();
  const stage = useProjectStore((s) => s.stage);
  const title = useProjectStore((s) => s.title);
  const setStage = useProjectStore((s) => s.setStage);
  const setOutline = useProjectStore((s) => s.setOutline);
  const setTitle = useProjectStore((s) => s.setTitle);

  const setDeck = useDeckStore((s) => s.setDeck);
  const setVisualPanelOpen = useEditorUIStore((s) => s.setVisualPanelOpen);
  const setGordenSkillModalOpen = useEditorUIStore((s) => s.setGordenSkillModalOpen);

  const sidebarCollapsed = useAgentChatStore((s) => s.sidebarCollapsed);
  const setSidebarCollapsed = useAgentChatStore((s) => s.setSidebarCollapsed);
  const resetChat = useAgentChatStore((s) => s.resetChat);
  const setChatOpen = useAgentChatStore((s) => s.setChatOpen);
  const setSettingsOpen = useSettingsStore((s) => s.setSettingsOpen);

  const isCompact = sidebarCollapsed || stage !== 'input';

  const handleNewProject = () => {
    setStage('input');
    setOutline(null);
    setDeck(null, true);
    setTitle('未命名智能演示文稿');
    setVisualPanelOpen(false);
    resetChat();
    setChatOpen(true);
    setSidebarCollapsed(false);
  };

  return (
    <aside
      className={cn(
        'h-full shrink-0 border-r bg-muted/30 flex flex-col justify-between transition-all duration-200 select-none',
        isCompact ? 'w-14' : 'w-56'
      )}
    >
      {/* Top Brand + Collapse */}
      <div className="p-2.5 space-y-2.5">
        <div
          className={cn(
            'flex items-center',
            isCompact ? 'justify-center' : 'justify-between px-1'
          )}
        >
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0 shadow-xs">
              <Presentation className="h-4 w-4" />
            </div>
            {!isCompact && (
              <div className="leading-tight">
                <div className="text-sm font-semibold tracking-tight">PPTer</div>
                <div className="text-[10px] text-muted-foreground">Agent Studio</div>
              </div>
            )}
          </div>
          {!isCompact && stage === 'input' && (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="收起侧边栏"
            >
              <PanelLeftClose className="h-3.5 w-3.5 text-muted-foreground" />
            </Button>
          )}
        </div>

        {/* Expand button when collapsed on Stage 0 */}
        {isCompact && stage === 'input' && (
          <div className="flex justify-center">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setSidebarCollapsed(false)}
                  aria-label="展开侧边栏"
                >
                  <PanelLeftOpen className="h-4 w-4 text-muted-foreground" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">展开侧边栏</TooltipContent>
            </Tooltip>
          </div>
        )}

        {/* New Deck Action */}
        {isCompact ? (
          <div className="flex justify-center">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon-sm"
                  onClick={handleNewProject}
                  aria-label="新建演示文稿"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">新建演示文稿</TooltipContent>
            </Tooltip>
          </div>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="w-full justify-start bg-background"
            onClick={handleNewProject}
          >
            <Plus className="h-4 w-4" />
            新建演示文稿
          </Button>
        )}

        {!isCompact && (
          <>
            <Separator className="my-2" />
            <div className="space-y-1">
              <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground flex items-center gap-1.5">
                <History className="h-3 w-3" />
                最近会话
              </div>
              <div className="px-2 py-1.5 rounded-md bg-accent text-accent-foreground text-xs font-medium flex items-center gap-2">
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{title}</span>
              </div>
              {EXAMPLE_HISTORY.map((item) => (
                <div
                  key={item.id}
                  className="px-2 py-1.5 rounded-md text-xs text-muted-foreground hover:bg-muted/60 flex items-center justify-between gap-2 cursor-default"
                >
                  <span className="truncate">{item.title}</span>
                  <span className="text-[10px] opacity-60 shrink-0">{item.time}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Bottom Theme Toggle & Settings */}
      <div className="p-2.5 border-t space-y-1">
        {isCompact ? (
          <div className="flex flex-col items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setGordenSkillModalOpen(true)}
                  aria-label="模板风格库"
                >
                  <Layers className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">GordenPPTSkill 模板风格库</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setSettingsOpen(true)}
                  aria-label="打开设置"
                >
                  <Settings className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">工作台设置</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={toggleTheme}
                  aria-label="切换浅色或深色主题"
                >
                  {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
              </TooltipContent>
            </Tooltip>
          </div>
        ) : (
          <>
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start text-muted-foreground hover:text-foreground"
              onClick={() => setGordenSkillModalOpen(true)}
              aria-label="模板风格库"
            >
              <Layers className="h-4 w-4" />
              <span>模板风格库</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start text-muted-foreground hover:text-foreground"
              onClick={() => setSettingsOpen(true)}
              aria-label="打开设置"
            >
              <Settings className="h-4 w-4" />
              <span>设置</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start text-muted-foreground hover:text-foreground"
              onClick={toggleTheme}
              aria-label="切换浅色或深色主题"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              <span>{theme === 'light' ? '深色模式' : '浅色模式'}</span>
            </Button>
          </>
        )}
      </div>
    </aside>
  );
}
