import { useEffect, useId, useRef, useState } from 'react';
import { useArtImage } from '@/hooks/useArtImage';
import { detailSources } from '@/lib/art';
import { useBackClose } from '@/lib/backStack';
import { cx } from './ui';
import { IconClose } from './icons';

export function ArtViewer({
  src,
  title,
  onClose,
}: {
  src: string | null;
  title: string;
  onClose: () => void;
}) {
  const art = useArtImage(detailSources(src));
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [zoomed, setZoomed] = useState(false);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null);
  useBackClose(true, onClose);

  useEffect(() => {
    const previousFocus = document.activeElement;
    panelRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [onClose]);

  const toggleZoom = () => {
    setZoomed((z) => {
      if (z) setOffset({ x: 0, y: 0 });
      return !z;
    });
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      className="fixed inset-0 z-[60] bg-black/92"
    >
      <button type="button" aria-label="关闭大图" className="absolute inset-0" onClick={onClose} />
      <div className="pointer-events-none relative flex h-full items-center justify-center overflow-hidden px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[calc(5rem+env(safe-area-inset-top))]">
        {art.src && art.state !== 'error' ? (
          <>
            {art.state === 'loading' && (
              <p role="status" className="ak-label absolute text-white/70">
                LOADING ARTWORK…
              </p>
            )}
            <img
              key={art.retryKey}
              src={art.src}
              alt={title}
              decoding="async"
              draggable={false}
              onLoad={art.onLoad}
              onError={art.onError}
              onDoubleClick={toggleZoom}
              onPointerDown={(e) => {
                if (!zoomed) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y, moved: false };
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d || !zoomed) return;
                const dx = e.clientX - d.x;
                const dy = e.clientY - d.y;
                if (Math.hypot(dx, dy) > 4) d.moved = true;
                setOffset({
                  x: Math.max(-240, Math.min(240, d.ox + dx)),
                  y: Math.max(-360, Math.min(360, d.oy + dy)),
                });
              }}
              onPointerUp={() => {
                drag.current = null;
              }}
              onPointerCancel={() => {
                drag.current = null;
              }}
              style={
                zoomed
                  ? { transform: `translate(${offset.x}px, ${offset.y}px) scale(2)` }
                  : undefined
              }
              className={cx(
                'pointer-events-auto max-h-full max-w-full select-none object-contain transition-opacity duration-200',
                art.state === 'loading' ? 'opacity-0' : 'opacity-100',
                zoomed ? 'cursor-grab touch-none active:cursor-grabbing' : 'cursor-zoom-in',
              )}
            />
          </>
        ) : (
          <p className="text-sm text-white/70">{art.state === 'error' ? '素材加载失败' : '暂无立绘 · 待补充'}</p>
        )}
      </div>
      <div className="absolute inset-x-0 top-0 border-t-[3px] border-accent bg-black/75 px-4 pt-[max(.75rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-2">
          <h3 id={titleId} className="min-w-0 flex-1 truncate text-sm font-semibold tracking-wide text-white">{title}</h3>
          {art.state === 'ok' && (
            <button
              type="button"
              onClick={toggleZoom}
              className="btn shrink-0 border border-white/25 !px-2 !py-1 text-xs text-white"
            >
              {zoomed ? '还原' : '放大'}
            </button>
          )}
          <button type="button" aria-label="关闭大图" className="btn shrink-0 border border-white/25 !px-2 text-white" onClick={onClose}>
            <IconClose />
          </button>
        </div>
        <span className="ak-hazard mt-2 block h-[3px] opacity-50" />
      </div>
    </div>
  );
}
