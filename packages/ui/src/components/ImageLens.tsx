import { useRef, useState } from 'react';
import { cn } from '../lib/cn';

export interface ImageLensProps {
  src: string;
  alt: string;
  zoom?: number;
  lensSize?: number;
  enabled?: boolean;
  className?: string;
  imgClassName?: string;
}

export function ImageLens({
  src,
  alt,
  zoom = 2.5,
  lensSize = 160,
  enabled = true,
  className,
  imgClassName,
}: ImageLensProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [lens, setLens] = useState<{
    left: number;
    top: number;
    bgW: number;
    bgH: number;
    bgX: number;
    bgY: number;
  } | null>(null);

  return (
    <div
      ref={containerRef}
      onPointerMove={(e) => {
        if (!enabled) return;
        const container = containerRef.current;
        const img = imgRef.current;
        if (!container || !img) return;
        const cRect = container.getBoundingClientRect();
        const iRect = img.getBoundingClientRect();
        if (iRect.width <= 0 || iRect.height <= 0) return;

        const xOnImg = e.clientX - iRect.left;
        const yOnImg = e.clientY - iRect.top;
        if (
          xOnImg < 0 ||
          yOnImg < 0 ||
          xOnImg > iRect.width ||
          yOnImg > iRect.height
        ) {
          setLens(null);
          return;
        }

        const bgW = iRect.width * zoom;
        const bgH = iRect.height * zoom;
        const bgX = -(xOnImg * zoom - lensSize / 2);
        const bgY = -(yOnImg * zoom - lensSize / 2);

        setLens({
          left: e.clientX - cRect.left,
          top: e.clientY - cRect.top,
          bgW,
          bgH,
          bgX,
          bgY,
        });
      }}
      onPointerLeave={() => setLens(null)}
      className={cn(
        'relative flex h-full w-full items-center justify-center overflow-hidden',
        enabled && 'cursor-crosshair',
        className
      )}
    >
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        className={cn(
          'block max-h-full max-w-full rounded-lg object-contain shadow-2xl',
          imgClassName
        )}
      />
      {enabled && lens && (
        <div
          aria-hidden
          className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-brand bg-primary shadow-2xl ring-2 ring-black/40"
          style={{
            left: lens.left,
            top: lens.top,
            width: lensSize,
            height: lensSize,
            backgroundImage: `url("${src}")`,
            backgroundRepeat: 'no-repeat',
            backgroundSize: `${lens.bgW}px ${lens.bgH}px`,
            backgroundPosition: `${lens.bgX}px ${lens.bgY}px`,
          }}
        />
      )}
    </div>
  );
}
