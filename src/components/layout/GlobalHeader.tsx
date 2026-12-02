import React, { useState } from 'react';
import {
  Check,
  Download,
  Moon,
  Play,
  Presentation,
  Redo2,
  Sun,
  Undo2,
} from 'lucide-react';
import { useTheme } from '@/components/theme-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import { useHistoryStore } from '@/stores/history.store';
import { getStageIndex, useProjectStore } from '@/stores/project.store';
import type { WorkflowStage } from '@/types/project';

const STEPS: Array<{ id: WorkflowStage; label: string; short: string }> = [
  { id: 'input', label: '1. 资料与模板', short: '资料' },
  { id: 'outline', label: '2. 大纲确认', short: '大纲' },
  { id: 'layout_edit', label: '3. 布局与编辑', short: '布局' },
  { id: 'visual_gen', label: '4. 视觉生图', short: '生图' },
];

export function GlobalHeader() {
  const { theme, toggleTheme } = useTheme();
  const title = useProjectStore((s) => s.title);
  const setTitle = useProjectStore((s) => s.setTitle);
  const stage = useProjectStore((s) => s.stage);
  const unlockedMaxStageIndex = useProjectStore((s) => s.unlockedMaxStageIndex);
  const setStage = useProjectStore((s) => s.setStage);

  const deck = useDeckStore((s) => s.deck);
  const lastSavedAt = useDeckStore((s) => s.lastSavedAt);
  const undo = useDeckStore((s) => s.undo);
  const redo = useDeckStore((s) => s.redo);

  const canUndo = useHistoryStore((s) => s.past.length > 0);
  const canRedo = useHistoryStore((s) => s.future.length > 0);

  const setVisualPanelOpen = useEditorUIStore((s) => s.setVisualPanelOpen);
  const setPresenterOpen = useEditorUIStore((s) => s.setPresenterOpen);
  const setExportModalOpen = useEditorUIStore((s) => s.setExportModalOpen);

  const [editingTitle, setEditingTitle] = useState(false);

  const handleStepClick = (targetStage: WorkflowStage, idx: number) => {
    if (idx > unlockedMaxStageIndex) return;
    setStage(targetStage);
    if (targetStage === 'visual_gen') {
      setVisualPanelOpen(true);
    } else if (targetStage === 'layout_edit') {
      setVisualPanelOpen(false);
    }
  };

  const inEditor = stage === 'layout_edit' || stage === 'visual_gen';

  return (
    <header className="h-14 shrink-0 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 px-4 flex items-center justify-between gap-3 z-30">
      {/* Left: Brand & Project Title */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0 shadow-xs">
          <Presentation className="h-4 w-4" />
        </div>
        <div className="flex flex-col min-w-0">
          {editingTitle ? (
            <Input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => setEditingTitle(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') setEditingTitle(false);
              }}
              className="h-7 w-52 text-sm font-medium px-2"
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
          <span className="text-[11px] text-muted-foreground leading-none mt-0.5">
            {lastSavedAt ? '已自动保存' : '本地工作区就绪'}
          </span>
        </div>
      </div>

      {/* Center: 4-Stage Stepper */}
      <nav aria-label="工作流阶段" className="hidden lg:flex items-center gap-0.5 bg-muted/60 p-1 rounded-lg border shrink-0">
        {STEPS.map((step, idx) => {
          const currentIdx = getStageIndex(stage);
          const isCurrent = step.id === stage;
          const isDone = idx < currentIdx;
          const isUnlocked = idx <= unlockedMaxStageIndex;

          return (
            <React.Fragment key={step.id}>
              <button
                type="button"
                disabled={!isUnlocked}
                onClick={() => handleStepClick(step.id, idx)}
                className={cn(
                  'flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-all cursor-pointer',
                  isCurrent && 'bg-background text-foreground shadow-xs border border-border/60',
                  !isCurrent && isUnlocked && 'text-muted-foreground hover:text-foreground',
                  !isUnlocked && 'text-muted-foreground/45 cursor-not-allowed'
                )}
              >
                {isDone && !isCurrent ? (
                  <span className="h-3.5 w-3.5 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Check className="h-2.5 w-2.5" />
                  </span>
                ) : null}
                <span>{step.label}</span>
              </button>
              {idx < STEPS.length - 1 && (
                <div className="h-3 w-px bg-border/80 mx-0.5 shrink-0" />
              )}
            </React.Fragment>
          );
        })}
      </nav>

      {/* Right: Undo/Redo, Theme, Presenter, Export */}
      <div className="flex items-center gap-1.5 shrink-0">
        {inEditor && (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={!canUndo}
                  onClick={undo}
                  aria-label="撤销"
                >
                  <Undo2 className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>撤销 (Ctrl+Z)</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={!canRedo}
                  onClick={redo}
                  aria-label="重做"
                >
                  <Redo2 className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>重做 (Ctrl+Shift+Z)</TooltipContent>
            </Tooltip>
            <Separator orientation="vertical" className="h-5 mx-1" />
          </>
        )}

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
          <TooltipContent>{theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}</TooltipContent>
        </Tooltip>

        {deck && deck.slides.length > 0 && (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPresenterOpen(true)}
              className="hidden sm:inline-flex"
            >
              <Play className="h-3.5 w-3.5" />
              放映
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={() => setExportModalOpen(true)}
            >
              <Download className="h-3.5 w-3.5" />
              导出
              {stage === 'layout_edit' && (
                <Badge variant="secondary" className="ml-1 px-1 py-0 text-[10px]">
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
