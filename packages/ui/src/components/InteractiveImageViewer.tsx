import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  MagnifyingGlassIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
} from '@phosphor-icons/react';
import { cn } from '../lib/cn';

const BASE_ZOOM_STOPS = [0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

export function computeFitScale(
  naturalWidth: number,
  naturalHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  padding = 32
): number {
  if (
    naturalWidth <= 0 ||
    naturalHeight <= 0 ||
    viewportWidth <= padding ||
    viewportHeight <= padding
  ) {
    return 1;
  }
  return Math.max(
    0.05,
    Math.min(
      (viewportWidth - padding) / naturalWidth,
      (viewportHeight - padding) / naturalHeight,
      1
    )
  );
}

export function buildZoomStops(fitScale: number): number[] {
  const combined = [fitScale, ...BASE_ZOOM_STOPS]
    .filter((s) => s >= fitScale - 0.001)
    .sort((a, b) => a - b);

  const deduped: number[] = [];
  for (const s of combined) {
    if (deduped.length === 0 || s - deduped[deduped.length - 1] > 0.035) {
      deduped.push(s);
    }
  }
  return deduped;
}

export function getNextZoomStop(
  currentScale: number,
  fitScale: number,
  direction: 1 | -1
): number {
  const stops = buildZoomStops(fitScale);
  if (direction > 0) {
    return (
      stops.find((s) => s > currentScale + 0.02) ?? stops[stops.length - 1]
    );
  }
  return [...stops].reverse().find((s) => s < currentScale - 0.02) ?? fitScale;
}

export interface InteractiveImageViewerProps {
  src: string;
  alt: string;
  toolbarLayout?: 'top' | 'bottom-floating';
  theme?: 'system' | 'dark';
  leftControls?: ReactNode;
  rightControls?: ReactNode;
  onDimensionsChange?: (dims: { w: number; h: number } | null) => void;
  onError?: () => void;
  errorFallback?: ReactNode;
  className?: string;
}

export function InteractiveImageViewer({
  src,
  alt,
  toolbarLayout = 'top',
  theme = 'system',
  leftControls,
  rightControls,
  onDimensionsChange,
  onError,
  errorFallback,
  className,
}: InteractiveImageViewerProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const panRef = useRef<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const didDragRef = useRef(false);

  const [dimensions, setDimensions] = useState<{ w: number; h: number } | null>(
    null
  );
  const [loadError, setLoadError] = useState(false);
  const [fitScale, setFitScale] = useState(1);
  const [zoomMode, setZoomMode] = useState<'fit' | 'custom'>('fit');
  const [scale, setScale] = useState(1);
  const [isPanning, setIsPanning] = useState(false);

  const [loupeToggle, setLoupeToggle] = useState(false);
  const [altHeld, setAltHeld] = useState(false);
  const [loupeZoom, setLoupeZoom] = useState(2.5);
  const [loupeStyle, setLoupeStyle] = useState<{
    left: number;
    top: number;
    bgW: number;
    bgH: number;
    bgX: number;
    bgY: number;
  } | null>(null);

  const loupeActive = (loupeToggle || altHeld) && !loadError && Boolean(src);
  const effectiveScale = zoomMode === 'fit' ? fitScale : scale;
  const pctLabel = `${Math.round(effectiveScale * 100)}%`;

  // Reset state when src changes
  useEffect(() => {
    setDimensions(null);
    onDimensionsChange?.(null);
    setLoadError(false);
    setZoomMode('fit');
    setScale(1);
    setLoupeToggle(false);
    setLoupeStyle(null);
    setIsPanning(false);
    panRef.current = null;
    didDragRef.current = false;
  }, [src, onDimensionsChange]);

  const recalcFitScale = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp || !dimensions) return;
    const rect = vp.getBoundingClientRect();
    const nextFit = computeFitScale(
      dimensions.w,
      dimensions.h,
      rect.width,
      rect.height
    );
    setFitScale(nextFit);
    if (zoomMode === 'fit') {
      setScale(nextFit);
    }
  }, [dimensions, zoomMode]);

  useLayoutEffect(() => {
    recalcFitScale();
    const vp = viewportRef.current;
    if (!vp || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => recalcFitScale());
    observer.observe(vp);
    return () => observer.disconnect();
  }, [recalcFitScale]);

  const setScaleAroundPoint = useCallback(
    (nextScale: number, clientX?: number, clientY?: number) => {
      const clamped = Math.max(fitScale, Math.min(3, nextScale));
      if (clamped <= fitScale + 0.01) {
        setZoomMode('fit');
        setScale(fitScale);
        setLoupeStyle(null);
        return;
      }

      const vp = viewportRef.current;
      const img = imgRef.current;
      if (!vp || !img) {
        setZoomMode('custom');
        setScale(clamped);
        return;
      }

      const vRect = vp.getBoundingClientRect();
      const iRect = img.getBoundingClientRect();
      const targetX = clientX ?? vRect.left + vRect.width / 2;
      const targetY = clientY ?? vRect.top + vRect.height / 2;
      const u = Math.max(
        0,
        Math.min(1, (targetX - iRect.left) / Math.max(1, iRect.width))
      );
      const v = Math.max(
        0,
        Math.min(1, (targetY - iRect.top) / Math.max(1, iRect.height))
      );

      setZoomMode('custom');
      setScale(clamped);
      setLoupeToggle(false);
      setLoupeStyle(null);

      window.requestAnimationFrame(() => {
        const nextVp = viewportRef.current;
        const nextImg = imgRef.current;
        if (!nextVp || !nextImg) return;
        const nextRect = nextImg.getBoundingClientRect();
        const desiredLeft = targetX - u * nextRect.width;
        const desiredTop = targetY - v * nextRect.height;
        nextVp.scrollLeft += nextRect.left - desiredLeft;
        nextVp.scrollTop += nextRect.top - desiredTop;
      });
    },
    [fitScale]
  );

  const stepZoom = useCallback(
    (direction: 1 | -1) => {
      const next = getNextZoomStop(effectiveScale, fitScale, direction);
      setScaleAroundPoint(next);
    },
    [effectiveScale, fitScale, setScaleAroundPoint]
  );

  const updateLoupeAt = useCallback(
    (clientX: number, clientY: number, zoomFactor = loupeZoom) => {
      const img = imgRef.current;
      if (!img) return;
      const iRect = img.getBoundingClientRect();
      if (iRect.width <= 0 || iRect.height <= 0) return;

      const x = clientX - iRect.left;
      const y = clientY - iRect.top;
      if (x < 0 || y < 0 || x > iRect.width || y > iRect.height) {
        setLoupeStyle(null);
        return;
      }

      const lensSize = 170;
      setLoupeStyle({
        left: x,
        top: y,
        bgW: iRect.width * zoomFactor,
        bgH: iRect.height * zoomFactor,
        bgX: -(x * zoomFactor - lensSize / 2),
        bgY: -(y * zoomFactor - lensSize / 2),
      });
    },
    [loupeZoom]
  );

  // Alt/Option quick loupe + wheel zoom
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        setAltHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        setAltHeld(false);
        setLoupeStyle(null);
      }
    };
    const onBlur = () => {
      setAltHeld(false);
      setLoupeStyle(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      if (loupeActive) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.25 : -0.25;
        const nextZoom = Math.max(
          1.5,
          Math.min(4.5, Number((loupeZoom + delta).toFixed(2)))
        );
        setLoupeZoom(nextZoom);
        updateLoupeAt(e.clientX, e.clientY, nextZoom);
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.15 : 0.87;
        setScaleAroundPoint(effectiveScale * factor, e.clientX, e.clientY);
      }
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [
    loupeActive,
    loupeZoom,
    effectiveScale,
    setScaleAroundPoint,
    updateLoupeAt,
  ]);

  const isDark = theme === 'dark';
  const isOneToOne =
    zoomMode === 'custom' && Math.abs(scale - 1) < 0.02 && !loupeActive;

  const toolbarContent = useMemo(
    () => (
      <div
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'flex flex-wrap items-center gap-1.5 text-xs',
          toolbarLayout === 'bottom-floating'
            ? 'pointer-events-auto rounded-full border border-white/15 bg-zinc-900/95 px-3 py-1.5 shadow-2xl backdrop-blur-md'
            : 'w-full justify-between border-b border-border bg-secondary/30 px-3 py-1.5'
        )}
      >
        {leftControls && (
          <div className="flex items-center gap-1.5">{leftControls}</div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <div
            className={cn(
              'inline-flex items-center rounded-md border p-0.5',
              isDark ? 'border-white/10 bg-white/5' : 'border-border bg-primary'
            )}
          >
            <button
              type="button"
              onClick={() => {
                setLoupeToggle(false);
                setScaleAroundPoint(fitScale);
              }}
              className={cn(
                'rounded px-2 py-0.5 font-medium transition-colors',
                zoomMode === 'fit' && !loupeActive
                  ? 'bg-brand text-white'
                  : isDark
                    ? 'text-zinc-300 hover:text-white'
                    : 'text-low hover:text-normal'
              )}
            >
              Vừa khung
            </button>
            <button
              type="button"
              onClick={() => {
                setLoupeToggle(false);
                setScaleAroundPoint(1);
              }}
              className={cn(
                'rounded px-2 py-0.5 font-medium transition-colors',
                isOneToOne
                  ? 'bg-brand text-white'
                  : isDark
                    ? 'text-zinc-300 hover:text-white'
                    : 'text-low hover:text-normal'
              )}
            >
              1:1
            </button>
            <button
              type="button"
              onClick={() => {
                setLoupeToggle((v) => {
                  const next = !v;
                  if (next) {
                    setZoomMode('fit');
                    setScale(fitScale);
                  } else {
                    setLoupeStyle(null);
                  }
                  return next;
                });
              }}
              title="Bật/tắt kính lúp (hoặc giữ phím Option/Alt + rê chuột, cuộn để chỉnh 1.5×–4.5×)"
              className={cn(
                'inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors',
                loupeActive
                  ? 'bg-brand text-white'
                  : isDark
                    ? 'text-zinc-300 hover:text-white'
                    : 'text-low hover:text-normal'
              )}
            >
              <MagnifyingGlassIcon className="size-3.5" />
              <span>Lúp {loupeZoom.toFixed(1)}×</span>
            </button>
          </div>

          <div
            className={cn(
              'inline-flex items-center gap-0.5 rounded-md border p-0.5',
              isDark ? 'border-white/10 bg-white/5' : 'border-border bg-primary'
            )}
          >
            <button
              type="button"
              onClick={() => stepZoom(-1)}
              aria-label="Thu nhỏ"
              title="Thu nhỏ dần"
              className={cn(
                'rounded p-1 transition-colors',
                isDark
                  ? 'text-zinc-300 hover:bg-white/10 hover:text-white'
                  : 'text-low hover:bg-secondary hover:text-normal'
              )}
            >
              <MagnifyingGlassMinusIcon className="size-3.5" />
            </button>
            <span
              className={cn(
                'min-w-[44px] text-center font-ibm-plex-mono text-[11px] tabular-nums',
                isDark ? 'text-zinc-200' : 'text-normal'
              )}
            >
              {pctLabel}
            </span>
            <button
              type="button"
              onClick={() => stepZoom(1)}
              aria-label="Phóng to"
              title="Phóng to dần"
              className={cn(
                'rounded p-1 transition-colors',
                isDark
                  ? 'text-zinc-300 hover:bg-white/10 hover:text-white'
                  : 'text-low hover:bg-secondary hover:text-normal'
              )}
            >
              <MagnifyingGlassPlusIcon className="size-3.5" />
            </button>
          </div>

          {rightControls}
        </div>
      </div>
    ),
    [
      toolbarLayout,
      leftControls,
      rightControls,
      isDark,
      zoomMode,
      loupeActive,
      isOneToOne,
      loupeZoom,
      pctLabel,
      fitScale,
      setScaleAroundPoint,
      stepZoom,
    ]
  );

  const imgStyle =
    dimensions && dimensions.w > 0 && dimensions.h > 0
      ? {
          width: Math.max(40, Math.round(dimensions.w * effectiveScale)),
          height: Math.max(40, Math.round(dimensions.h * effectiveScale)),
        }
      : undefined;

  return (
    <div
      data-no-drag=""
      className={cn('relative flex min-h-0 min-w-0 flex-1 flex-col', className)}
    >
      {toolbarLayout === 'top' && toolbarContent}

      <div
        ref={viewportRef}
        onPointerDown={(e) => {
          if (
            e.button !== 0 ||
            loupeActive ||
            zoomMode === 'fit' ||
            loadError ||
            !src
          ) {
            return;
          }
          const vp = viewportRef.current;
          if (!vp) return;
          didDragRef.current = false;
          panRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            scrollLeft: vp.scrollLeft,
            scrollTop: vp.scrollTop,
          };
        }}
        onPointerMove={(e) => {
          if (loupeActive) {
            updateLoupeAt(e.clientX, e.clientY);
            return;
          }
          const pan = panRef.current;
          const vp = viewportRef.current;
          if (!pan || !vp) return;
          const dx = e.clientX - pan.startX;
          const dy = e.clientY - pan.startY;
          if (!didDragRef.current && Math.hypot(dx, dy) > 4) {
            didDragRef.current = true;
            setIsPanning(true);
          }
          if (didDragRef.current) {
            vp.scrollLeft = pan.scrollLeft - dx;
            vp.scrollTop = pan.scrollTop - dy;
          }
        }}
        onPointerUp={() => {
          panRef.current = null;
          setIsPanning(false);
        }}
        onPointerLeave={() => {
          panRef.current = null;
          setIsPanning(false);
          setLoupeStyle(null);
        }}
        className={cn(
          'relative flex min-h-0 min-w-0 flex-1 overflow-auto',
          loupeActive
            ? 'cursor-crosshair'
            : zoomMode === 'fit'
              ? 'cursor-zoom-in'
              : isPanning
                ? 'cursor-grabbing select-none'
                : 'cursor-grab'
        )}
      >
        <div className="m-auto flex shrink-0 items-center justify-center p-4">
          {loadError || !src ? (
            (errorFallback ?? (
              <div className="text-xs text-error">
                Không thể tải ảnh xem trước.
              </div>
            ))
          ) : (
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative inline-block"
            >
              <img
                ref={imgRef}
                src={src}
                alt={alt}
                draggable={false}
                onClick={(e) => {
                  e.stopPropagation();
                  if (loupeActive) return;
                  if (didDragRef.current) {
                    didDragRef.current = false;
                    return;
                  }
                  if (zoomMode === 'fit') {
                    const target = Math.min(2, Math.max(1, fitScale * 2.2));
                    setScaleAroundPoint(target, e.clientX, e.clientY);
                  } else {
                    setScaleAroundPoint(fitScale);
                  }
                }}
                onLoad={(e) => {
                  const dims = {
                    w: e.currentTarget.naturalWidth,
                    h: e.currentTarget.naturalHeight,
                  };
                  setDimensions(dims);
                  onDimensionsChange?.(dims);
                }}
                onError={() => {
                  setLoadError(true);
                  onError?.();
                }}
                style={imgStyle}
                className={cn(
                  'block rounded-lg shadow-2xl select-none',
                  !dimensions && 'max-h-full max-w-full object-contain'
                )}
              />

              {loupeActive && loupeStyle && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-brand bg-primary shadow-2xl ring-2 ring-black/40"
                  style={{
                    left: loupeStyle.left,
                    top: loupeStyle.top,
                    width: 170,
                    height: 170,
                    backgroundImage: `url("${src}")`,
                    backgroundRepeat: 'no-repeat',
                    backgroundSize: `${loupeStyle.bgW}px ${loupeStyle.bgH}px`,
                    backgroundPosition: `${loupeStyle.bgX}px ${loupeStyle.bgY}px`,
                  }}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {toolbarLayout === 'bottom-floating' && (
        <div className="pointer-events-none flex shrink-0 justify-center px-3 pb-2.5 pt-1">
          {toolbarContent}
        </div>
      )}
    </div>
  );
}
