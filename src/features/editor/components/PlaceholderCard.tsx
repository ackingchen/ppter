import React from 'react';
import {
  AlertTriangle,
  BarChart3,
  Camera,
  Database,
  GitFork,
  Image as ImageIcon,
  Loader2,
  Palette,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { ImageElement, PlaceholderRole } from '@/types/deck';

const ROLE_CONFIG: Record<
  PlaceholderRole,
  { label: string; icon: React.ComponentType<{ className?: string }>; accentClass: string }
> = {
  background: {
    label: '背景视觉占位',
    icon: Palette,
    accentClass: 'border-zinc-400/70 bg-zinc-950/60 text-zinc-100',
  },
  illustration: {
    label: '主题插画占位',
    icon: Sparkles,
    accentClass: 'border-zinc-400 bg-zinc-100/80 text-zinc-800',
  },
  data_visual: {
    label: '数据信息图占位',
    icon: BarChart3,
    accentClass: 'border-emerald-500/70 bg-emerald-50/80 text-emerald-950',
  },
  photo: {
    label: '写实摄影占位',
    icon: Camera,
    accentClass: 'border-sky-500/60 bg-sky-50/75 text-sky-950',
  },
  diagram: {
    label: '结构架构图占位',
    icon: GitFork,
    accentClass: 'border-violet-500/60 bg-violet-50/75 text-violet-950',
  },
  art_title: {
    label: '封面艺术字透明层',
    icon: Sparkles,
    accentClass: 'border-amber-500/70 bg-amber-50/75 text-amber-950',
  },
  ui_asset: {
    label: 'UI 透明装饰边框',
    icon: ImageIcon,
    accentClass: 'border-amber-500/50 bg-amber-50/50 text-amber-950',
  },
};

export function PlaceholderCard({
  element,
  showBeforeAfter,
  interactive = true,
  onRetry,
}: {
  element: ImageElement;
  showBeforeAfter?: boolean;
  interactive?: boolean;
  onRetry?: () => void;
}) {
  const { placeholderMeta, generationStatus, sourceMode, imageUrl, crop, overlay, cornerRadius } =
    element;
  const cfg = ROLE_CONFIG[placeholderMeta.role] || ROLE_CONFIG.illustration;
  const Icon = cfg.icon;

  const isShowingImage =
    !showBeforeAfter && sourceMode !== 'placeholder' && Boolean(imageUrl);

  if (isShowingImage && imageUrl) {
    return (
      <div
        className="w-full h-full relative overflow-hidden select-none"
        style={{ borderRadius: `${cornerRadius}px` }}
      >
        <img
          src={imageUrl}
          alt={element.name}
          draggable={false}
          className="w-full h-full transition-opacity duration-300"
          style={{
            objectFit: crop.objectFit,
            objectPosition: `${crop.focalPointX * 100}% ${crop.focalPointY * 100}%`,
            transform: crop.scale !== 1 ? `scale(${crop.scale})` : undefined,
          }}
        />
        {overlay.enabled && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              backgroundColor: overlay.color,
              opacity: overlay.opacity,
              backdropFilter: overlay.blurPx ? `blur(${overlay.blurPx}px)` : undefined,
            }}
          />
        )}

        {interactive && placeholderMeta.isStale && (
          <div className="absolute top-2 right-2 bg-amber-500/95 text-white text-[11px] font-medium px-2 py-0.5 rounded flex items-center gap-1 shadow">
            <AlertTriangle className="h-3 w-3" />
            尺寸已变，建议重绘
          </div>
        )}

        {interactive && generationStatus === 'generating' && (
          <div className="absolute inset-0 bg-black/45 backdrop-blur-[1px] flex flex-col items-center justify-center text-white gap-2">
            <Loader2 className="h-7 w-7 animate-spin" />
            <span className="text-xs font-medium">正在重新生成视觉图...</span>
          </div>
        )}
      </div>
    );
  }

  const isCompact = element.width < 220 || element.height < 160;

  if (isCompact) {
    return (
      <div
        className={cn(
          'w-full h-full relative overflow-hidden border-2 border-dashed flex flex-col items-center justify-center p-2 text-center select-none transition-colors',
          cfg.accentClass,
          generationStatus === 'generating' && 'animate-shimmer'
        )}
        style={{ borderRadius: `${cornerRadius}px` }}
        title={placeholderMeta.prompt}
      >
        {generationStatus === 'generating' ? (
          <Loader2 className="h-5 w-5 animate-spin opacity-80" />
        ) : (
          <Icon className="h-5 w-5 opacity-75 mb-1 shrink-0" />
        )}
        <span className="text-[10px] font-medium leading-tight truncate max-w-full px-1">
          {cfg.label.replace('占位', '')}
        </span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'w-full h-full relative overflow-hidden border-2 border-dashed flex flex-col justify-between p-4 select-none transition-colors',
        cfg.accentClass,
        generationStatus === 'generating' && 'animate-shimmer'
      )}
      style={{ borderRadius: `${cornerRadius}px` }}
    >
      {/* Top Row: Role Badge + Aspect Ratio */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-background/90 text-foreground border text-xs font-semibold shadow-xs whitespace-nowrap shrink-0">
          <Icon className="h-3.5 w-3.5 shrink-0" />
          <span>{cfg.label}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {generationStatus === 'queued' && (
            <Badge variant="secondary" className="text-[11px]">
              排队中
            </Badge>
          )}
          {generationStatus === 'generating' && (
            <Badge className="text-[11px] gap-1">
              <Loader2 className="h-3 w-3 animate-spin" />
              生图中 {element.progress ?? 50}%
            </Badge>
          )}
          {generationStatus === 'failed' && (
            <Badge variant="destructive" className="text-[11px] gap-1">
              生成失败
            </Badge>
          )}
          <Badge variant="outline" className="bg-background/85 text-foreground font-mono text-[11px]">
            {placeholderMeta.aspectRatioLabel}
          </Badge>
        </div>
      </div>

      {/* Center: Icon + Prompt Preview */}
      <div className="my-auto flex flex-col items-center text-center px-3 py-2 max-w-[92%] mx-auto">
        {generationStatus === 'generating' ? (
          <Loader2 className="h-8 w-8 animate-spin opacity-80 mb-2" />
        ) : (
          <ImageIcon className="h-7 w-7 opacity-45 mb-2" />
        )}
        <p className="text-xs font-medium leading-relaxed line-clamp-3 opacity-90">
          {placeholderMeta.prompt || '点击右侧检查器编辑生图提示词'}
        </p>

        {generationStatus === 'failed' && interactive && onRetry && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRetry();
            }}
            className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded bg-destructive text-destructive-foreground text-xs font-medium cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            点击重试
          </button>
        )}
      </div>

      {/* Bottom: Bound Data Chips */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        {placeholderMeta.boundDataContext.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {placeholderMeta.boundDataContext.slice(0, 3).map((d, idx) => (
              <span
                key={`${element.id}-bd-${idx}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600/15 text-emerald-900 border border-emerald-600/30 text-[11px] font-medium"
              >
                <Database className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate max-w-[160px]">{d}</span>
              </span>
            ))}
          </div>
        ) : (
          <span className="text-[11px] opacity-60 truncate">
            风格：{placeholderMeta.styleHint}
          </span>
        )}
      </div>
    </div>
  );
}
