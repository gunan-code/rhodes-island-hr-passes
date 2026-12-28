import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CustomItem, CustomPage } from '@/types';
import { effectiveImage, type Row } from '@/lib/stats';
import { useStore } from '@/store/useStore';
import { badgeStyle } from '@/lib/badge';
import { listSources } from '@/lib/art';
import { useArtImage } from '@/hooks/useArtImage';
import { cx } from './ui';
import { IconClose } from './icons';

const LONG_PRESS_MS = 300;
const MOVE_CANCEL_PX = 8;

/** 小卡：面积约为图鉴卡片的四分之一；同一张卡只出现一次，份数用数字叠加 */
const ShelfCell = memo(function ShelfCell({
  shelfId,
  passId,
  qty,
  row,
  editable,
  showNotes,
  onOpen,
  onOpenCustom,
  onRemove,
}: {
  shelfId: string;
  passId: string;
  qty: number;
  row: Row | null;
  editable: boolean;
  showNotes: boolean;
  onOpen: (row: Row) => void;
  onOpenCustom?: (item: CustomItem) => void;
  onRemove: (passId: string) => void;
}) {
  const bumpShelfQty = useStore((s) => s.bumpShelfQty);
  // 目录里查不到的就是自定义物品（自定义页专属，不进图鉴）
  const custom = useStore((s) => s.customItems[passId] ?? null);
  // 自定义页只管"这一页摆了几张"，立绘不管收集没有都直接显示
  const src = row ? effectiveImage(row) : (custom?.image ?? null);
  const sources = useMemo(() => (src ? listSources(src) : []), [src]);
  const art = useArtImage(sources);
  const variant = badgeStyle(row?.pass.variantType ?? 'other');
  const note = (row ? row.status.note : custom?.note)?.trim();

  return (
    <div className="space-y-[2px]">
      <div className="relative">
        <button
          type="button"
          onClick={() => {
            if (row) onOpen(row);
            else if (custom) onOpenCustom?.(custom);
          }}
          aria-label={
            row
              ? `${row.operator?.name ?? '未知干员'} ${row.pass.variantLabel}`
              : (custom?.name ?? '该通行证已不在目录中')
          }
          className={cx(
            'relative block w-full overflow-hidden rounded-md border border-line bg-surface aspect-[22/45]',
            !row && !custom && 'border-dashed',
          )}
        >
          {art.src && art.state !== 'error' ? (
            <img
              key={art.retryKey}
              src={art.src}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              onLoad={art.onLoad}
              onError={art.onError}
              className="pointer-events-none h-full w-full select-none object-cover"
            />
          ) : (
            // 没有立绘就先拿"系列名 + 干员名"当卡面，不留空白
            <span
              className={cx(
                'flex h-full w-full flex-col items-center justify-center gap-[1px] px-[2px] text-center',
                row && cx('bg-gradient-to-br', variant.gradient),
              )}
            >
              {row ? (
                <>
                  <span className="w-full truncate text-[7px] leading-tight text-white/70">
                    {row.series?.name ?? '期数待核实'}
                  </span>
                  <span className="w-full truncate text-[8px] font-medium leading-tight text-white">
                    {row.operator?.name ?? '未知干员'}
                  </span>
                  <span className="w-full truncate text-[7px] leading-tight text-white/60">
                    {row.pass.variantLabel}
                  </span>
                </>
              ) : custom ? (
                <>
                  <span className="ak-hazard h-[3px] w-4/5 opacity-50" />
                  <span className="w-full truncate text-[8px] font-medium leading-tight text-ink">
                    {custom.name}
                  </span>
                  <span className="w-full truncate text-[7px] leading-tight text-muted">自定义物品</span>
                </>
              ) : (
                <span className="text-[7px] leading-tight text-muted">已下架</span>
              )}
            </span>
          )}
          {art.state === 'ok' && art.src && row?.pass.variantType === 'elite1' && (
            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-neutral-500/35" />
          )}
          {qty > 1 && (
            <span className="absolute bottom-0 right-0 rounded-tl-md bg-black/60 px-1 text-[9px] font-medium leading-[15px] text-white">
              ×{qty}
            </span>
          )}
        </button>
        {editable && (
          <button
            type="button"
            data-shelf-btn
            aria-label="从本页移出这一张"
            onClick={() => onRemove(passId)}
            className="absolute right-0 top-0 flex h-6 w-6 items-center justify-center bg-danger text-onaccent"
          >
            <IconClose width={15} height={15} strokeWidth={2.4} />
          </button>
        )}
      </div>
      <div className="flex items-center justify-between gap-px text-[10px] leading-4">
        <button
          type="button"
          data-shelf-btn
          aria-label="本页少摆一张"
          disabled={qty <= 1}
          onClick={() => bumpShelfQty(shelfId, passId, -1)}
          className="tap w-4 shrink-0 py-0.5 text-muted disabled:opacity-30"
        >
          −
        </button>
        <span className="min-w-0 flex-1 truncate text-center tabular-nums text-muted">{qty}</span>
        <button
          type="button"
          data-shelf-btn
          aria-label="本页多摆一张"
          onClick={() => bumpShelfQty(shelfId, passId, 1)}
          className="tap w-4 shrink-0 py-0.5 text-accent"
        >
          ＋
        </button>
      </div>
      {showNotes && <p className="max-h-[22px] overflow-hidden break-words px-[1px] text-[8px] leading-[11px] text-muted">{note || '—'}</p>}
    </div>
  );
});

/** 一个自定义页的卡片墙；cols-6/8/12 让小卡能密排 */
export function ShelfGrid({
  shelf,
  editable,
  draggable,
  onReorder,
  showNotes,
  rowById,
  onOpen,
  onOpenCustom,
}: {
  shelf: CustomPage;
  editable: boolean;
  /** 长按卡片进入自由拖动，松手结束并保存顺序 */
  draggable?: boolean;
  onReorder?: (from: number, to: number) => void;
  /** 卡片下方是否显示备注，由这一页的开关控制 */
  showNotes?: boolean;
  rowById: Map<string, Row>;
  onOpen: (row: Row) => void;
  /** 点开自定义物品卡片（不传则自定义卡不可点，比如总览页） */
  onOpenCustom?: (item: CustomItem) => void;
}) {
  const removeShelfCard = useStore((s) => s.removeShelfCard);
  const handleRemove = useCallback(
    (passId: string) => removeShelfCard(shelf.id, passId),
    [removeShelfCard, shelf.id],
  );
  const gridRef = useRef<HTMLDivElement | null>(null);
  const cellRefs = useRef<(HTMLDivElement | null)[]>([]);
  // 拖拽状态全部放 ref：pointermove 可能紧跟 pointerdown 到达，
  // 此时 state 还没提交，闭包里的旧值会让第一次移动被丢掉
  const dragRef = useRef<number | null>(null);
  const dragMeta = useRef<{
    passId: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    /** 拖拽开始时卡片的布局位置：重排后用它补偿，卡片才能一直贴在手指下 */
    baseX: number;
    baseY: number;
    raf: number;
    el: HTMLDivElement;
    pointerId: number;
  } | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const press = useRef<{
    timer: number;
    x: number;
    y: number;
    el: HTMLDivElement;
    pointerId: number;
  } | null>(null);
  const suppressClick = useRef(false);
  const cells = useMemo(
    () => shelf.cards.map((card) => ({ ...card, row: rowById.get(card.passId) ?? null })),
    [shelf.cards, rowById],
  );
  const hasCells = cells.length > 0;
  const orderKey = cells.map((cell) => cell.passId).join('|');

  // 只回收本墙发起的手势资源；卸载时也会调用，所以这里不更新 state。
  const clearGesture = useCallback(() => {
    if (press.current) {
      window.clearTimeout(press.current.timer);
      press.current = null;
    }
    dragRef.current = null;
    const meta = dragMeta.current;
    dragMeta.current = null;
    if (!meta) return;
    cancelAnimationFrame(meta.raf);
    try {
      if (meta.el.hasPointerCapture(meta.pointerId)) meta.el.releasePointerCapture(meta.pointerId);
    } catch {
      /* 节点移除或系统取消手势时，capture 可能已经释放 */
    }
    // 清掉内联 transition 后，类上的 duration-150 会把卡片缓回格子，不是瞬移
    meta.el.style.transform = '';
    meta.el.style.transition = '';
    meta.el.style.willChange = '';
  }, []);

  useLayoutEffect(() => {
    // 空墙重新放卡片、StrictMode 重新挂载时，不沿用上次拖动的样式状态。
    setDragIndex(null);
    return () => {
      clearGesture();
      suppressClick.current = false;
    };
  }, [hasCells, clearGesture]);

  // 拦滚动必须在手势开始前就挂好非 passive 监听：WebView 在 touchstart 时就
  // 决定这条手势走合成线程滚动，长按触发后再挂监听拦不住，一滚就 pointercancel。
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const onMove = (e: TouchEvent) => {
      if (dragRef.current !== null) e.preventDefault();
    };
    el.addEventListener('touchmove', onMove, { passive: false });
    return () => el.removeEventListener('touchmove', onMove);
  }, [hasCells]);

  const draggedEl = (): HTMLDivElement | null => {
    const meta = dragMeta.current;
    if (!meta) return null;
    for (const el of cellRefs.current) {
      if (el?.dataset.key === meta.passId) return el;
    }
    return null;
  };

  /**
   * 让被拖的卡片跟住手指：手指位移「减去」重排带来的布局位移。
   * 视觉位置 = offsetLeft + translate；重排后 offsetLeft 变了，
   * 要把多出来的这部分从 translate 里扣掉，卡片才停在手指下。
   *（之前写成了加，互换瞬间卡片会跳 2 倍槽位距离——大跳的根源。）
   * 位移钳制在网格边界内（留 8px 越界手感），拖出界不会再"飞走"。
   */
  const followFinger = () => {
    const meta = dragMeta.current;
    const el = draggedEl();
    const grid = gridRef.current;
    if (!meta || !el || !grid) return;
    let dx = meta.lastX - meta.startX - (el.offsetLeft - meta.baseX);
    let dy = meta.lastY - meta.startY - (el.offsetTop - meta.baseY);
    const slack = 8;
    dx = Math.max(-el.offsetLeft - slack, Math.min(grid.clientWidth - el.offsetLeft - el.offsetWidth + slack, dx));
    dy = Math.max(-el.offsetTop - slack, Math.min(grid.clientHeight - el.offsetTop - el.offsetHeight + slack, dy));
    // 内联 transform 会顶掉类上的 scale-[1.06]，跟手期间把放大一起写进来
    el.style.transform = `translate(${dx}px, ${dy}px) scale(1.06)`;
  };
  const followFingerRef = useRef(followFinger);
  followFingerRef.current = followFinger;

  const dragLoop = (meta: NonNullable<typeof dragMeta.current>) => {
    if (dragMeta.current !== meta) return;
    followFinger();
    meta.raf = requestAnimationFrame(() => dragLoop(meta));
  };

  /**
   * 命中测试只看布局矩形（offset 系），不用 getBoundingClientRect：
   * 后者含 FLIP 过渡中的 transform，动画没播完时矩形是歪的，
   * 手指不动也会在不同格子间来回命中——这就是拖起来"抽搐"的根源。
   * 格子之间的 gap 当作死区，跨过 gap 才算换格，自带迟滞。
   */
  const hitIndex = (clientX: number, clientY: number): number => {
    const grid = gridRef.current;
    if (!grid) return -1;
    const rect = grid.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    for (let i = 0; i < cellRefs.current.length; i += 1) {
      const el = cellRefs.current[i];
      if (!el) continue;
      if (
        x >= el.offsetLeft &&
        x <= el.offsetLeft + el.offsetWidth &&
        y >= el.offsetTop &&
        y <= el.offsetTop + el.offsetHeight
      ) {
        return i;
      }
    }
    return -1;
  };

  /**
   * 重排后让格子滑到新位置，而不是瞬移。
   * 关键：动画起点量的是「当前视觉位置」（getBoundingClientRect 含进行中的
   * transform），而不是上一次的布局位置——连续快速重排时，旧做法会让还在
   * 半路上的卡片瞬移回布局点再重新出发，看起来就是一片抽搐。
   * 被拖的那张不做 FLIP，但要在本次提交后用新的布局位置立刻补偿一次
   *（rAF 循环在后台标签页不跑，不能完全依赖它）。
   */
  useLayoutEffect(() => {
    const frames: number[] = [];
    let active = true;
    const draggingKey = dragMeta.current?.passId ?? null;
    for (const el of cellRefs.current) {
      if (!el?.dataset.key || el.dataset.key === draggingKey) continue;
      const visual = el.getBoundingClientRect();
      const prevTransform = el.style.transform;
      const prevTransition = el.style.transition;
      // 临时清掉 transform 量纯布局位置；期间没有绘制，用户看不到这一帧
      el.style.transition = 'none';
      el.style.transform = '';
      const layout = el.getBoundingClientRect();
      const dx = visual.left - layout.left;
      const dy = visual.top - layout.top;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        el.style.transform = `translate(${dx}px, ${dy}px)`;
        frames.push(requestAnimationFrame(() => {
          if (!active) return;
          el.style.transition = 'transform .18s ease';
          el.style.transform = '';
        }));
      } else {
        el.style.transform = prevTransform;
        el.style.transition = prevTransition;
      }
    }
    if (draggingKey) followFingerRef.current();
    return () => {
      active = false;
      frames.forEach((frame) => cancelAnimationFrame(frame));
    };
  }, [orderKey]);

  const beginPress = (index: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggable || dragRef.current !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // 份数 / 移出按钮上长按不进入拖动，否则松手那下点击还会被吞掉
    if ((e.target as HTMLElement).closest('[data-shelf-btn]')) return;
    // 上一次拖拽的 click 若因故没到，别让它吞掉这次点击
    suppressClick.current = false;
    const el = e.currentTarget;
    const { pointerId } = e;
    const startX = e.clientX;
    const startY = e.clientY;
    if (press.current) window.clearTimeout(press.current.timer);
    const timer = window.setTimeout(() => {
      // 清理后已入队的回调、被下一次按下替换的回调都不能再启动拖动。
      if (press.current?.timer !== timer) return;
      press.current = null;
      dragRef.current = index;
      const meta = dragMeta.current = {
        passId: el.dataset.key ?? '',
        startX,
        startY,
        lastX: startX,
        lastY: startY,
        baseX: el.offsetLeft,
        baseY: el.offsetTop,
        raf: 0,
        el,
        pointerId,
      };
      // 卡片的 transition 类会让 transform 跟不上手指，拖动期间压掉
      el.style.transition = 'none';
      el.style.willChange = 'transform';
      setDragIndex(index);
      try {
        el.setPointerCapture(pointerId);
      } catch {
        /* 没有 capture 也靠 move 事件命中格子 */
      }
      try {
        navigator.vibrate?.(18);
      } catch {
        /* 不支持震动就算了 */
      }
      meta.raf = requestAnimationFrame(() => dragLoop(meta));
    }, LONG_PRESS_MS);
    press.current = { x: startX, y: startY, el, pointerId, timer };
  };

  const movePress = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (p && dragRef.current === null) {
      // 还没按够就先划走了：当作滚动，取消长按
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_CANCEL_PX) {
        window.clearTimeout(p.timer);
        press.current = null;
      }
      return;
    }
    const cur = dragRef.current;
    const meta = dragMeta.current;
    if (cur === null || !meta) return;
    meta.lastX = e.clientX;
    meta.lastY = e.clientY;
    // 立刻跟手一次，不等 rAF（后台标签页 rAF 不跑，真机上也能少一帧延迟）
    followFinger();
    const over = hitIndex(e.clientX, e.clientY);
    if (over >= 0 && over !== cur) {
      onReorder?.(cur, over);
      dragRef.current = over;
      setDragIndex(over);
    }
  };

  const endPress = () => {
    const wasDragging = dragRef.current !== null;
    clearGesture();
    if (!wasDragging) return;
    // 拖完松手会补一个 click，别让它顺带打开详情
    suppressClick.current = true;
    setDragIndex(null);
  };

  const clickCapture = (e: React.MouseEvent) => {
    if (!suppressClick.current) return;
    suppressClick.current = false;
    e.preventDefault();
    e.stopPropagation();
  };

  if (cells.length === 0) {
    return <p className="px-1 text-[11px] text-muted">还没有放卡片。</p>;
  }

  return (
    <div
      ref={gridRef}
      className="relative grid grid-cols-6 gap-1.5 sm:grid-cols-8 lg:grid-cols-12"
    >
      {cells.map((cell, i) => (
        <div
          key={cell.passId}
          data-key={cell.passId}
          ref={(el) => {
            cellRefs.current[i] = el;
          }}
          onPointerDown={(e) => beginPress(i, e)}
          onPointerMove={movePress}
          onPointerUp={endPress}
          onPointerCancel={endPress}
          onClickCapture={clickCapture}
          onContextMenu={(e) => e.preventDefault()}
          className={cx(
            'relative select-none transition-[opacity,transform] duration-150 [-webkit-touch-callout:none]',
            dragIndex === i && 'z-20 scale-[1.06] opacity-90 shadow-lift',
          )}
        >
          <ShelfCell
            shelfId={shelf.id}
            passId={cell.passId}
            qty={cell.qty}
            row={cell.row}
            editable={editable}
            showNotes={showNotes ?? false}
            onOpen={onOpen}
            onOpenCustom={onOpenCustom}
            onRemove={handleRemove}
          />
        </div>
      ))}
    </div>
  );
}
