import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileJson, Loader2, Presentation } from 'lucide-react';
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
import { exportDeckToPptx } from '@/engine/pptx-exporter';
import { countPendingVisualSlots } from '@/features/editor/components/TopToolbar';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';

export function ExportModal() {
  const deck = useDeckStore((s) => s.deck);
  const exportModalOpen = useEditorUIStore((s) => s.exportModalOpen);
  const setExportModalOpen = useEditorUIStore((s) => s.setExportModalOpen);

  const [exporting, setExporting] = useState(false);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  if (!deck) return null;
  const pendingCount = countPendingVisualSlots(deck.slides);

  const handleExportPptx = async () => {
    setExporting(true);
    setDoneMessage(null);
    try {
      await exportDeckToPptx(deck);
      setDoneMessage('已成功生成并下载 .pptx 文件（支持 PowerPoint / WPS / Keynote 继续编辑）');
    } finally {
      setExporting(false);
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(deck, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${deck.title || 'presentation'}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setDoneMessage('已下载结构化 Deck JSON 工程文件');
  };

  return (
    <Dialog open={exportModalOpen} onOpenChange={setExportModalOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>导出演示文稿</DialogTitle>
          <DialogDescription>
            共 {deck.slides.length} 页 · 1280×720 宽屏比例（导出映射为 16:9 PowerPoint 原生元素）
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          {pendingCount > 0 ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 flex items-start gap-2.5 text-xs">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium text-amber-900 dark:text-amber-300">
                  当前仍有 {pendingCount} 个视觉占位区尚未替换为 AI 生成图
                </p>
                <p className="text-muted-foreground">
                  你可以先导出带虚线占位框的草稿 PPTX，或前往 Stage 4 完成生图后再导出终稿。
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              所有页面视觉槽位已就绪，可直接导出完整终稿。
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5">
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportPptx}
              className="flex items-center justify-between p-3.5 rounded-lg border hover:bg-muted/50 transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-md bg-primary/10 text-primary flex items-center justify-center">
                  {exporting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Presentation className="h-4 w-4" />
                  )}
                </div>
                <div>
                  <div className="text-sm font-semibold flex items-center gap-2">
                    PowerPoint (.pptx)
                    <Badge variant="secondary" className="text-[10px]">
                      可编辑原文件
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    保留全部文本框、表格、矢量图表与 AI 视觉图片
                  </p>
                </div>
              </div>
              <Download className="h-4 w-4 text-muted-foreground" />
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              className="flex items-center justify-between p-3.5 rounded-lg border hover:bg-muted/50 transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-md bg-muted flex items-center justify-center">
                  <FileJson className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold">结构化工程数据 (.json)</div>
                  <p className="text-xs text-muted-foreground">
                    用于前后端联调、归档或交由服务端二次渲染
                  </p>
                </div>
              </div>
              <Download className="h-4 w-4 text-muted-foreground" />
            </button>
          </div>

          {doneMessage && (
            <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
              {doneMessage}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => setExportModalOpen(false)}>
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
