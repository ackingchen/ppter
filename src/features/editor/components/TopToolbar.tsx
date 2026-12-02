import React, { useRef, useState } from 'react';
import {
  AlignCenter,
  BarChart3,
  ChevronDown,
  Image as ImageIcon,
  Layers,
  Loader2,
  Shapes,
  Sparkles,
  Table2,
  Type,
  Upload,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import { computeAlignedPositions, computeDistributedPositions } from '@/engine/alignment';
import { computeAspectRatioLabel } from '@/engine/geometry';
import { plainTextToTipTapDoc } from '@/engine/tiptap-static-renderer';
import { enterVisualGenStage } from '@/features/agent/workflow-actions';
import { relayoutSlide } from '@/services/agent-service';
import { useDeckStore } from '@/stores/deck.store';
import { useEditorUIStore } from '@/stores/editor-ui.store';
import { useProjectStore } from '@/stores/project.store';
import type {
  ChartElement,
  ImageElement,
  PlaceholderRole,
  ShapeElement,
  Slide,
  TableElement,
  TextElement,
} from '@/types/deck';

export function countPendingVisualSlots(slides: Slide[]): number {
  let count = 0;
  for (const s of slides) {
    if (s.background.type === 'image_placeholder') count++;
    for (const el of s.elements) {
      if (el.type === 'image' && el.sourceMode === 'placeholder') count++;
    }
  }
  return count;
}

export function TopToolbar() {
  const stage = useProjectStore((s) => s.stage);

  const deck = useDeckStore((s) => s.deck);
  const addElement = useDeckStore((s) => s.addElement);
  const batchUpdateElements = useDeckStore((s) => s.batchUpdateElements);
  const reorderElementZIndex = useDeckStore((s) => s.reorderElementZIndex);
  const groupElements = useDeckStore((s) => s.groupElements);
  const ungroupElements = useDeckStore((s) => s.ungroupElements);
  const replaceSlide = useDeckStore((s) => s.replaceSlide);

  const activeSlideId = useEditorUIStore((s) => s.activeSlideId);
  const selectedElementIds = useEditorUIStore((s) => s.selectedElementIds);
  const setSelectedElementIds = useEditorUIStore((s) => s.setSelectedElementIds);
  const visualPanelOpen = useEditorUIStore((s) => s.visualPanelOpen);
  const setVisualPanelOpen = useEditorUIStore((s) => s.setVisualPanelOpen);

  const uploadImgRef = useRef<HTMLInputElement>(null);
  const [relayouting, setRelayouting] = useState(false);

  const activeSlide = deck?.slides.find((s) => s.id === activeSlideId) ?? null;
  const selectedElements = activeSlide
    ? activeSlide.elements.filter((e) => selectedElementIds.includes(e.id))
    : [];

  const pendingSlots = deck ? countPendingVisualSlots(deck.slides) : 0;

  const insertText = () => {
    if (!activeSlide || !deck) return;
    const id = `el_txt_${Date.now()}`;
    const el: TextElement = {
      id,
      type: 'text',
      name: '文本框',
      x: 120,
      y: 180,
      width: 440,
      height: 120,
      rotation: 0,
      zIndex: 20,
      opacity: 1,
      locked: false,
      hidden: false,
      content: plainTextToTipTapDoc('双击此处编辑文本内容'),
      plainTextFallback: '双击此处编辑文本内容',
      textStyle: {
        fontFamily: deck.theme.typography.bodyFont,
        fontSize: 20,
        color: deck.theme.colors.textPrimary,
        lineHeight: 1.45,
        textAlign: 'left',
        verticalAlign: 'top',
        padding: { top: 8, right: 12, bottom: 8, left: 12 },
        autoFit: 'shrink_text',
      },
    };
    addElement(activeSlide.id, el);
    setSelectedElementIds([id]);
  };

  const insertShape = (shapeKind: ShapeElement['shapeKind']) => {
    if (!activeSlide || !deck) return;
    const id = `el_shp_${Date.now()}`;
    const el: ShapeElement = {
      id,
      type: 'shape',
      name: shapeKind === 'ellipse' ? '圆形' : shapeKind === 'line' ? '线条' : '矩形卡片',
      x: 240,
      y: 220,
      width: shapeKind === 'line' ? 320 : 240,
      height: shapeKind === 'line' ? 6 : 160,
      rotation: 0,
      zIndex: 15,
      opacity: 1,
      locked: false,
      hidden: false,
      shapeKind,
      fillColor: shapeKind === 'line' ? deck.theme.colors.primary : deck.theme.colors.surface,
      strokeColor: deck.theme.colors.border,
      strokeWidth: shapeKind === 'line' ? 3 : 1,
      cornerRadius: shapeKind === 'rounded_rect' ? 12 : 0,
    };
    addElement(activeSlide.id, el);
    setSelectedElementIds([id]);
  };

  const insertPlaceholder = (role: PlaceholderRole) => {
    if (!activeSlide || !deck) return;
    const id = `el_img_${Date.now()}`;
    const w = role === 'diagram' ? 640 : 460;
    const h = role === 'diagram' ? 320 : 340;
    const el: ImageElement = {
      id,
      type: 'image',
      name: `AI ${role} 占位`,
      x: 680,
      y: 180,
      width: w,
      height: h,
      rotation: 0,
      zIndex: 14,
      opacity: 1,
      locked: false,
      hidden: false,
      sourceMode: 'placeholder',
      placeholderMeta: {
        role,
        prompt: `${activeSlide.title} 主题相关视觉图，结构清晰、契合演示风格`,
        styleHint: deck.theme.visualStyle.stylePromptSuffix,
        boundDataContext: [],
        boundChunkIds: [],
        aspectRatioLabel: computeAspectRatioLabel(w, h),
      },
      generationStatus: 'idle',
      candidates: [],
      crop: { objectFit: 'cover', focalPointX: 0.5, focalPointY: 0.5, scale: 1 },
      cornerRadius: 10,
      overlay: { enabled: false, color: '#09090b', opacity: 0.35 },
    };
    addElement(activeSlide.id, el);
    setSelectedElementIds([id]);
  };

  const insertTable = () => {
    if (!activeSlide || !deck) return;
    const id = `el_tbl_${Date.now()}`;
    const el: TableElement = {
      id,
      type: 'table',
      name: '数据表格',
      x: 120,
      y: 220,
      width: 520,
      height: 180,
      rotation: 0,
      zIndex: 16,
      opacity: 1,
      locked: false,
      hidden: false,
      borderColor: deck.theme.colors.border,
      headerFillColor: deck.theme.colors.primary,
      rows: [
        {
          cells: [
            { text: '项目', isHeader: true },
            { text: '当前值', isHeader: true, align: 'right' },
            { text: '目标值', isHeader: true, align: 'right' },
          ],
        },
        {
          cells: [
            { text: '核心营收' },
            { text: '1.80 亿', align: 'right' },
            { text: '2.20 亿', align: 'right' },
          ],
        },
        {
          cells: [
            { text: '净留存率' },
            { text: '118%', align: 'right' },
            { text: '125%', align: 'right' },
          ],
        },
      ],
    };
    addElement(activeSlide.id, el);
    setSelectedElementIds([id]);
  };

  const insertChart = () => {
    if (!activeSlide || !deck) return;
    const id = `el_chr_${Date.now()}`;
    const el: ChartElement = {
      id,
      type: 'chart',
      name: '柱状图表',
      x: 160,
      y: 200,
      width: 520,
      height: 340,
      rotation: 0,
      zIndex: 16,
      opacity: 1,
      locked: false,
      hidden: false,
      chartKind: 'bar',
      title: '季度趋势对比',
      labels: ['Q1', 'Q2', 'Q3', 'Q4'],
      series: [
        { name: '实际完成', data: [42, 68, 94, 118], color: deck.theme.colors.accent },
      ],
      showLegend: true,
    };
    addElement(activeSlide.id, el);
    setSelectedElementIds([id]);
  };

  const handleLocalImageUpload = (files: FileList | null) => {
    const file = files?.[0];
    if (!file || !activeSlide) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === 'string' ? reader.result : '';
      if (!url) return;
      const id = `el_up_${Date.now()}`;
      const el: ImageElement = {
        id,
        type: 'image',
        name: file.name,
        x: 240,
        y: 160,
        width: 480,
        height: 320,
        rotation: 0,
        zIndex: 15,
        opacity: 1,
        locked: false,
        hidden: false,
        sourceMode: 'uploaded',
        placeholderMeta: {
          role: 'photo',
          prompt: file.name,
          styleHint: '本地上传图片',
          boundDataContext: [],
          boundChunkIds: [],
          aspectRatioLabel: '3:2',
        },
        generationStatus: 'completed',
        candidates: [],
        imageUrl: url,
        crop: { objectFit: 'cover', focalPointX: 0.5, focalPointY: 0.5, scale: 1 },
        cornerRadius: 8,
        overlay: { enabled: false, color: '#09090b', opacity: 0.35 },
      };
      addElement(activeSlide.id, el);
      setSelectedElementIds([id]);
    };
    reader.readAsDataURL(file);
  };

  const handleAlign = (mode: 'left' | 'center' | 'right' | 'middle') => {
    if (!activeSlide || selectedElements.length === 0) return;
    const updates = computeAlignedPositions(selectedElements, mode).map((u) => ({
      id: u.id,
      patch: { x: u.x, y: u.y },
    }));
    batchUpdateElements(activeSlide.id, updates, `align-${mode}`);
  };

  const handleDistribute = () => {
    if (!activeSlide || selectedElements.length < 3) return;
    const updates = computeDistributedPositions(selectedElements, 'horizontal').map((u) => ({
      id: u.id,
      patch: { x: u.x, y: u.y },
    }));
    batchUpdateElements(activeSlide.id, updates, 'distribute-horizontal');
  };

  return (
    <div className="inline-flex items-center gap-0.5 whitespace-nowrap">
      <Button variant="ghost" size="xs" onClick={insertText} disabled={!activeSlide}>
        <Type className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">文本</span>
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="xs" disabled={!activeSlide}>
            <Shapes className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">形状</span>
            <ChevronDown className="h-3 w-3 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onClick={() => insertShape('rounded_rect')}>圆角卡片</DropdownMenuItem>
          <DropdownMenuItem onClick={() => insertShape('rect')}>直角矩形</DropdownMenuItem>
          <DropdownMenuItem onClick={() => insertShape('ellipse')}>圆形 / 椭圆</DropdownMenuItem>
          <DropdownMenuItem onClick={() => insertShape('line')}>分隔线</DropdownMenuItem>
          <DropdownMenuItem onClick={() => insertShape('arrow')}>箭头</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="xs" disabled={!activeSlide}>
            <ImageIcon className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">占位/图</span>
            <ChevronDown className="h-3 w-3 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-48">
          <DropdownMenuLabel>插入 AI 占位区域</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => insertPlaceholder('illustration')}>
            主题插画占位
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => insertPlaceholder('data_visual')}>
            数据信息图占位
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => insertPlaceholder('photo')}>
            写实摄影占位
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => insertPlaceholder('diagram')}>
            结构架构图占位
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => uploadImgRef.current?.click()}>
            <Upload className="h-3.5 w-3.5" />
            上传本地图片...
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={uploadImgRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => handleLocalImageUpload(e.target.files)}
      />

      <Button variant="ghost" size="xs" onClick={insertTable} disabled={!activeSlide}>
        <Table2 className="h-3.5 w-3.5" />
        <span className="hidden md:inline">表格</span>
      </Button>
      <Button variant="ghost" size="xs" onClick={insertChart} disabled={!activeSlide}>
        <BarChart3 className="h-3.5 w-3.5" />
        <span className="hidden md:inline">图表</span>
      </Button>

      <Separator orientation="vertical" className="h-4 mx-1" />

      {/* Compact Alignment & Layer Dropdown */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="xs" disabled={selectedElements.length === 0}>
            <AlignCenter className="h-3.5 w-3.5" />
            <span className="hidden md:inline">排布</span>
            <ChevronDown className="h-3 w-3 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-44">
          <DropdownMenuLabel>对齐与分布</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => handleAlign('left')}>左对齐</DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleAlign('center')}>水平居中</DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleAlign('right')}>右对齐</DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleAlign('middle')}>垂直居中</DropdownMenuItem>
          <DropdownMenuItem
            disabled={selectedElements.length < 3}
            onClick={handleDistribute}
          >
            水平等距分布
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>层级与编组</DropdownMenuLabel>
          <DropdownMenuItem
            disabled={selectedElements.length !== 1}
            onClick={() =>
              activeSlide &&
              selectedElements[0] &&
              reorderElementZIndex(activeSlide.id, selectedElements[0].id, 'front')
            }
          >
            置于顶层
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={selectedElements.length !== 1}
            onClick={() =>
              activeSlide &&
              selectedElements[0] &&
              reorderElementZIndex(activeSlide.id, selectedElements[0].id, 'back')
            }
          >
            置于底层
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={selectedElements.length < 2}
            onClick={() => activeSlide && groupElements(activeSlide.id, selectedElementIds)}
          >
            编组 (Ctrl+G)
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!selectedElements.some((e) => e.groupId)}
            onClick={() => activeSlide && ungroupElements(activeSlide.id, selectedElementIds)}
          >
            取消编组
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        variant="ghost"
        size="xs"
        disabled={!activeSlide || relayouting}
        onClick={async () => {
          if (!activeSlide || !deck) return;
          setRelayouting(true);
          try {
            const next = await relayoutSlide(activeSlide, deck.theme);
            replaceSlide(activeSlide.id, next, 'ai-relayout');
          } finally {
            setRelayouting(false);
          }
        }}
      >
        {relayouting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Layers className="h-3.5 w-3.5" />}
        <span className="hidden sm:inline">换版式</span>
      </Button>

      <Separator orientation="vertical" className="h-4 mx-1" />

      {stage === 'layout_edit' ? (
        <Button size="xs" onClick={() => enterVisualGenStage(false)} className="rounded-lg">
          <Sparkles className="h-3.5 w-3.5" />
          <span>确认布局去生图</span>
          {pendingSlots > 0 && (
            <Badge variant="secondary" className="ml-0.5 px-1 py-0 text-[10px]">
              {pendingSlots}
            </Badge>
          )}
        </Button>
      ) : (
        <Button
          variant={visualPanelOpen ? 'secondary' : 'default'}
          size="xs"
          onClick={() => setVisualPanelOpen(!visualPanelOpen)}
          className="rounded-lg"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{visualPanelOpen ? '属性面板' : '生图控制台'}</span>
        </Button>
      )}
    </div>
  );
}
