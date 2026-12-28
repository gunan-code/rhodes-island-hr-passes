import { Children, useEffect, useId, useRef, type ReactNode } from 'react';
import { consumeBack, useBackClose } from '@/lib/backStack';
import { IconAlert, IconClose } from './icons';

export const cx = (...parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(' ');

export function ProgressBar({
  value,
  className,
  tone = 'bg-accent',
}: {
  value: number;
  className?: string;
  tone?: string;
}) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div
      className={cx('relative h-1.5 w-full overflow-hidden bg-linesoft', className)}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={cx('h-full transition-[width] duration-500', tone)}
        style={{ width: `${pct}%` }}
      />
      {/* 分段刻度盖在上面，进度条读起来像方舟的能量槽 */}
      <span className="ak-ticks pointer-events-none absolute inset-0" />
    </div>
  );
}

export function Chip({
  children,
  className,
  active,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  active?: boolean;
  onClick?: () => void;
}) {
  const base = 'chip max-w-full';
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cx(base, 'tap', active ? 'chip-on' : 'chip-off', className)}>
        {Children.map(children, (child) =>
          typeof child === 'string' || typeof child === 'number'
            ? <span className="min-w-0 truncate">{child}</span>
            : child,
        )}
      </button>
    );
  }
  return <span className={cx(base, 'truncate', className)}>{children}</span>;
}

export function SectionHeader({
  title,
  hint,
  en,
  action,
}: {
  title: string;
  hint?: string;
  /** 标题下方那行大写拉丁副标，方舟界面的中英混排 */
  en?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-2 flex items-end justify-between gap-3">
      <div className="flex min-w-0 items-start gap-2">
        <span className="mt-[3px] h-[15px] w-[3px] shrink-0 bg-accent" />
        <div className="min-w-0">
          <h2 className="truncate text-[15px] font-semibold tracking-wide">{title}</h2>
          {en && <p className="ak-label mt-0.5 truncate">{en}</p>}
          {hint && <p className="mt-0.5 truncate text-[11px] text-muted">{hint}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="panel ak-frame flex flex-col items-center gap-2 px-6 py-10 text-center">
      <span className="ak-hazard mb-1 h-1 w-16" />
      <IconAlert className="text-warn" width={26} height={26} />
      <p className="text-sm font-medium">{title}</p>
      {hint && <p className="text-xs leading-5 text-muted">{hint}</p>}
      {action}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse bg-linesoft', className)} />;
}

/**
 * 同时开着的 Sheet 计数：弹层可以叠（比如添加弹层上再开自定义物品），
 * 只有最后一层关掉才恢复 body 滚动，否则底层弹层还在背景就先滚起来了。
 */
let openSheets = 0;
let bodyOverflow = '';
const onSheetKeyDown = (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || event.repeat) return;
  if (consumeBack()) {
    event.preventDefault();
    event.stopPropagation();
  }
};

export function Sheet({
  open,
  title,
  en,
  onClose,
  children,
}: {
  open: boolean;
  /** 不传标题时不渲染内置头，由内容自己带头部（比如添加通行证弹层） */
  title?: string;
  en?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    if (openSheets === 0) {
      bodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      document.addEventListener('keydown', onSheetKeyDown);
    }
    openSheets += 1;
    const previousFocus = document.activeElement;
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      openSheets = Math.max(0, openSheets - 1);
      if (openSheets === 0) {
        document.removeEventListener('keydown', onSheetKeyDown);
        document.body.style.overflow = bodyOverflow;
      }
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [open]);

  // 系统返回键先关弹层，而不是直接回退路由
  useBackClose(open, () => onCloseRef.current());

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label="关闭"
        className="absolute inset-0 bg-black/70"
        onClick={() => onCloseRef.current()}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title !== undefined ? titleId : undefined}
        tabIndex={-1}
        className="relative max-h-[88vh] w-full animate-sheetup overflow-y-auto border border-line bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-lift sm:max-w-md"
      >
        {/* 顶部一道实心黄，弹层从底部升起时的视觉锚点 */}
        <span className="absolute inset-x-0 top-0 h-[3px] bg-accent" />
        {title !== undefined && (
          <>
            <div className="mb-3 flex items-start justify-between gap-3 pt-1">
              <div className="min-w-0">
                <h3 id={titleId} className="truncate text-base font-semibold tracking-wide">{title}</h3>
                {en && <p className="ak-label mt-0.5 truncate">{en}</p>}
              </div>
              <button
                type="button"
                onClick={() => onCloseRef.current()}
                aria-label="关闭"
                className="btn -my-1 shrink-0 border border-line px-2 text-muted"
              >
                <IconClose />
              </button>
            </div>
            <span className="ak-hazard mb-3 block h-[3px] w-full opacity-40" />
          </>
        )}
        {children}
      </div>
    </div>
  );
}
