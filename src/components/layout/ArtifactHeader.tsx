import React, { useState } from 'react';
import {
  Download,
  PanelLeftOpen,
  PanelRight,
  Play,
  Redo2,
  Undo2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useAgentChatStore } from '@/stores/agent-chat.store';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import { useHistoryStore } from '@/stores/history.store';
import { getStageIndex, useProjectStore } from '@/stores/project.store';
import type { WorkflowStage } from '@/types/project';

const ARTIFACT_TABS: Array<{ id: WorkflowStage; label: string }> = [
  { id: 'outline', label: '大纲' },
  { id: 'layout_edit', label: '画布编辑' },
  { id: 'visual_gen', label: '视觉生图' },
];

export function ArtifactHeader() {
  const title = useProjectStore((s) => s.title);
  const setTitle = useProjectStore((s) => s.setTitle);
  const stage = useProjectStore((s) => s.stage);
  const unlockedMaxStageIndex = useProjectStore((s) => s.unlockedMaxStageIndex);
  const setStage = useProjectStore((s) => s.setStage);

  const deck = useDeckStore((s) => s.deck);
  const undo = useDeckStore((s) => s.undo);
  const redo = useDeckStore((s) => s.redo);

  const canUndo = useHistoryStore((s) => s.past.length > 0);
  const canRedo = useHistoryStore((s) => s.future.length > 0);

  const chatOpen = useAgentChatStore((s) => s.chatOpen);
  const setChatOpen = useAgentChatStore((s) => s.setChatOpen);
  const inspectorOpen = useAgentChatStore((s) => s.inspectorOpen);
  const setInspectorOpen = useAgentChatStore((s) => s.setInspectorOpen);

  const setVisualPanelOpen = useEditorUIStore((s) => s.setVisualPanelOpen);
  const setPresenterOpen = useEditorUIStore((s) => s.setPresenterOpen);
  const setExportModalOpen = useEditorUIStore((s) => s.setExportModalOpen);

  const [editingTitle, setEditingTitle] = useState(false);

  const inEditor = stage === 'layout_edit' || stage === 'visual_gen';

  const handleTabClick = (target: WorkflowStage) => {
    const idx = getStageIndex(target);
    if (idx > unlockedMaxStageIndex) return;
    setStage(target);
    if (target === 'visual_gen') {
      setVisualPanelOpen(true);
    } else if (target === 'layout_edit') {
      setVisualPanelOpen(false);
    }
  };

  return (
    <header className="h-12 shrink-0 border-b bg-background px-3.5 flex items-center justify-between gap-3">
      {/* Left: Reopen Agent Chat + Editable Title */}
      <div className="flex items-center gap-2 min-w-0">
        {!chatOpen && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setChatOpen(true)}
                aria-label="展开 Agent 对话栏"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>展开 Agent 对话</TooltipContent>
          </Tooltip>
        )}

        {editingTitle ? (
          <Input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => setEditingTitle(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') setEditingTitle(false);
            }}
            className="h-7 w-52 text-xs font-medium px-2"
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditingTitle(true)}
            className="text-sm font-semibold truncate max-w-[200px] text-left hover:underline cursor-pointer"
            title="点击修改项目标题"
          >
            {title}
          </button>
        )}
      </div>

      {/* Center: Compact Segmented Artifact Mode Switch */}
      <div
        role="tablist"
        aria-label="工作区阶段"
        className="inline-flex items-center rounded-lg bg-muted p-0.5 border shrink-0"
      >
        {ARTIFACT_TABS.map((tab) => {
          const isUnlocked = getStageIndex(tab.id) <= unlockedMaxStageIndex;
          const active = tab.id === stage;
          return (
            <button
              key={tab.id}
              type="button"
              disabled={!isUnlocked}
              onClick={() => handleTabClick(tab.id)}
              className={cn(
                'px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-all cursor-pointer',
                active && 'bg-background text-foreground shadow-xs',
                !active && isUnlocked && 'text-muted-foreground hover:text-foreground',
                !isUnlocked && 'text-muted-foreground/45 cursor-not-allowed'
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Right: Undo/Redo, Inspector Toggle, Present & Export */}
      <div className="flex items-center gap-1.5 shrink-0">
        {inEditor && (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  disabled={!canUndo}
                  onClick={undo}
                  aria-label="撤销"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>撤销 (Ctrl+Z)</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  disabled={!canRedo}
                  onClick={redo}
                  aria-label="重做"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>重做 (Ctrl+Shift+Z)</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={inspectorOpen ? 'secondary' : 'ghost'}
                  size="icon-xs"
                  onClick={() => setInspectorOpen(!inspectorOpen)}
                  aria-label="切换右侧属性检查器"
                >
                  <PanelRight className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{inspectorOpen ? '隐藏属性面板' : '显示属性面板'}</TooltipContent>
            </Tooltip>
            <Separator orientation="vertical" className="h-4 mx-0.5" />
          </>
        )}

        {deck && deck.slides.length > 0 && (
          <>
            <Button
              variant="outline"
              size="xs"
              onClick={() => setPresenterOpen(true)}
              className="hidden sm:inline-flex"
            >
              <Play className="h-3 w-3" />
              放映
            </Button>
            <Button size="xs" onClick={() => setExportModalOpen(true)}>
              <Download className="h-3 w-3" />
              导出
              {stage === 'layout_edit' && (
                <Badge variant="secondary" className="ml-0.5 px-1 py-0 text-[10px]">
                  草稿
                </Badge>
              )}
            </Button>
          </>
        )}
      </div>
    </header>
  );
}
