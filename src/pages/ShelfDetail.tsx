import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { CustomItem } from '@/types';
import type { Row } from '@/lib/stats';
import { copiesOf, effectiveImage } from '@/lib/stats';
import { useStore } from '@/store/useStore';
import { useRows } from '@/hooks/useRows';
import { useArtImage } from '@/hooks/useArtImage';
import { useBackClose } from '@/lib/backStack';
import { listSources } from '@/lib/art';
import { badgeStyle } from '@/lib/badge';
import { PassSheet } from '@/components/PassSheet';
import { CustomItemSheet } from '@/components/CustomItemSheet';
import { ShelfGrid } from '@/components/ShelfGrid';
import { Chip, EmptyState, Sheet, cx } from '@/components/ui';
import { IconCheck, IconClose, IconPlus, IconSearch } from '@/components/icons';

/** 添加弹层里的小卡：自定义页独立于收集状态，卡面一律完整显示 */
const PICKER_PAGE = 120;

const PickerCell = memo(function PickerCell({
  row,
  qty,
  onPick,
  onUnpick,
}: {
  row: Row;
  qty: number;
  onPick: (passId: string) => void;
  onUnpick: (passId: string) => void;
}) {
  const src = effectiveImage(row);
  const sources = useMemo(() => (src ? listSources(src) : []), [src]);
  const art = useArtImage(sources);
  const variant = badgeStyle(row.pass.variantType);
  return (
    <div className="space-y-[2px]">
      <div className="relative">
        <button
          type="button"
          onClick={() => onPick(row.pass.id)}
          aria-label={`选择 ${row.operator?.name ?? '未知干员'} ${row.pass.variantLabel}`}
          className="relative block aspect-[22/45] w-full overflow-hidden border border-line bg-surface2"
        >
          {art.src && art.state !== 'error' ? (
            <>
              <img
                key={art.retryKey}
                src={art.src}
                alt=""
                loading="lazy"
                decoding="async"
                onLoad={art.onLoad}
                onError={art.onError}
                className={cx('h-full w-full object-cover', art.state === 'loading' && 'opacity-0')}
              />
              {art.state === 'ok' && row.pass.variantType === 'elite1' && (
                <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-neutral-500/35" />
              )}
            </>
          ) : (
            <span
              className={cx(
                'flex h-full w-full flex-col items-center justify-center gap-[1px] bg-gradient-to-br px-[2px] text-center',
                variant.gradient,
              )}
            >
              <span className="w-full truncate text-[7px] leading-tight text-white/60">
                {row.series?.name ?? '期数待核实'}
              </span>
              <span className="w-full truncate text-[8px] font-medium leading-tight text-white">
                {row.operator?.name ?? '未知干员'}
              </span>
              <span className="w-full truncate text-[7px] leading-tight text-white/70">
                {row.pass.variantLabel}
              </span>
            </span>
          )}
          {qty > 0 && (
            <span className="ak-num absolute left-0 top-0 bg-accent px-1 text-[10px] font-semibold leading-[16px] text-onaccent">
              ×{qty}
            </span>
          )}
        </button>
        {qty > 0 && (
          <button
            type="button"
            aria-label={`减少一张 ${row.operator?.name ?? '未知干员'}`}
            onClick={() => onUnpick(row.pass.id)}
            className="tap absolute right-0 top-0 flex h-5 w-5 items-center justify-center bg-black/75 text-xs font-bold text-white"
          >
            −
          </button>
        )}
      </div>
      <p className="truncate text-center text-[9px] leading-3 text-muted">
        {row.operator?.name ?? '未知干员'}
      </p>
    </div>
  );
});

/**
 * 挑选通行证：点一下进暂存区，可连续点、同一张重复点叠加份数。
 * 点「完成」才真正写进自定义页；直接关且有暂存时会先问一句要不要加。
 */
function AddPicker({
  open,
  shelfId,
  onClose,
  onCommitted,
  onAddCustom,
}: {
  open: boolean;
  shelfId: string;
  onClose: () => void;
  onCommitted: (count: number) => void;
  /** 打开「添加自定义物品」弹层（自定义物品不进图鉴，只摆进这一页） */
  onAddCustom: () => void;
}) {
  const rows = useRows();
  const addToShelf = useStore((s) => s.addToShelf);
  const [keyword, setKeyword] = useState('');
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [staged, setStaged] = useState<Record<string, number>>({});
  const [confirming, setConfirming] = useState<null | 'pending'>(null);
  const [limit, setLimit] = useState(PICKER_PAGE);

  // 每次打开都清空暂存；关闭时也要清确认框，否则弹层没了框还挂在屏幕上
  useEffect(() => {
    setStaged({});
    setKeyword('');
    setOwnedOnly(false);
    setConfirming(null);
    setLimit(PICKER_PAGE);
  }, [open]);

  // 换关键词或筛选重新从头看
  useEffect(() => {
    setLimit(PICKER_PAGE);
  }, [keyword, ownedOnly]);

  const handlePick = useCallback((passId: string) => {
    setStaged((s) => ({ ...s, [passId]: Math.min(99, (s[passId] ?? 0) + 1) }));
  }, []);
  const handleUnpick = useCallback((passId: string) => {
    setStaged((s) => {
      const next = (s[passId] ?? 0) - 1;
      if (next > 0) return { ...s, [passId]: next };
      const copy = { ...s };
      delete copy[passId];
      return copy;
    });
  }, []);

  // 确认框不是 Sheet，要自己挂返回键：先关确认框，再关添加弹层
  useBackClose(Boolean(confirming), () => setConfirming(null));

  const stagedCount = Object.values(staged).reduce((a, b) => a + b, 0);

  const results = useMemo(() => {
    if (!open) return [];
    const kw = keyword.trim().toLowerCase();
    const hit = (r: Row) => {
      if (ownedOnly && copiesOf(r.status) === 0) return false;
      if (!kw) return true;
      return [r.operator?.name, r.series?.code, r.series?.name, r.pass.number, r.pass.variantLabel]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(kw));
    };
    return rows.filter(hit);
  }, [open, rows, keyword, ownedOnly]);

  // 近千张一次铺开节点太多卡手，分页往上加；「加载更多」点到底就是全集
  const shown = results.slice(0, limit);

  const commit = (thenClose: boolean) => {
    const ids: string[] = [];
    for (const [passId, qty] of Object.entries(staged)) {
      for (let i = 0; i < qty; i += 1) ids.push(passId);
    }
    if (ids.length) addToShelf(shelfId, ids);
    const added = ids.length;
    setStaged({});
    setConfirming(null);
    if (added) onCommitted(added);
    if (thenClose) onClose();
  };

  const requestClose = () => {
    if (stagedCount === 0) onClose();
    else setConfirming('pending');
  };

  return (
    <>
    <Sheet open={open} onClose={requestClose}>
      {/* 标题、叉号、搜索框吸顶：列表往下滚时它们跟着视口留在原地。
          -top-4 是为了把面板 16px 内边距那条缝也盖住 */}
      <div className="sticky -top-4 z-10 -mx-4 mb-3 space-y-2 bg-card/95 px-4 pb-2 pt-4 backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-base font-semibold tracking-wide">添加通行证</h3>
            <p className="ak-label mt-0.5">ADD PASS</p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="关闭"
            className="btn btn-ghost shrink-0 !px-2 text-muted"
          >
            <IconClose />
          </button>
        </div>
        <div className="relative">
          <IconSearch
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
            width={16}
            height={16}
          />
          <input
            className="field !pl-8"
            placeholder="搜干员 / 系列"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            inputMode="search"
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] text-muted">
            点一下选一张，重复点叠加；右上角「−」可减少。
          </p>
          <Chip active={ownedOnly} onClick={() => setOwnedOnly((v) => !v)} className="shrink-0">
            只看已收集
          </Chip>
        </div>
      </div>

      {results.length === 0 ? (
        <EmptyState title="没有匹配的通行证" hint="换个关键词试试。" />
      ) : (
        // 小卡密排：面积约为原来三列大卡的四分之一
        <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8">
          {shown.map((row) => (
            <PickerCell
              key={row.pass.id}
              row={row}
              qty={staged[row.pass.id] ?? 0}
              onPick={handlePick}
              onUnpick={handleUnpick}
            />
          ))}
        </div>
      )}
      {shown.length < results.length && (
        <button
          type="button"
          className="btn-ghost mt-2 w-full"
          onClick={() => setLimit((v) => v + PICKER_PAGE)}
        >
          加载更多（还剩 {results.length - shown.length} 张）
        </button>
      )}

      <div className="sticky bottom-0 -mx-4 mt-3 border-t border-line bg-card/95 px-4 pb-1 pt-2 backdrop-blur">
        <div className="flex gap-2">
          <button type="button" className="btn-ghost shrink-0" onClick={onAddCustom}>
            <IconPlus width={15} height={15} />
            自定义物品
          </button>
          <button
            type="button"
            className="btn-primary flex-1"
            disabled={stagedCount === 0}
            onClick={() => commit(true)}
          >
            保存{stagedCount > 0 ? `（添加 ${stagedCount} 张）` : ''}
          </button>
        </div>
      </div>
    </Sheet>
    {/* 确认框挂在 Sheet 外面：Sheet 面板带 transform，fixed 子元素会被它困住 */}
    {confirming && (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="未保存的添加确认"
        className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-6"
      >
        <div className="panel ak-frame w-full max-w-xs space-y-3 p-4">
          <p className="text-[13px] font-semibold tracking-wide">还没有完成添加</p>
          <p className="text-[12px] leading-5 text-muted">
            当前选择的 {stagedCount} 张是否添加？
          </p>
          <div className="space-y-2">
            <button type="button" className="btn-primary w-full" onClick={() => commit(true)}>
              添加并退出
            </button>
            <button
              type="button"
              className="btn-ghost w-full"
              onClick={() => {
                setStaged({});
                setConfirming(null);
                onClose();
              }}
            >
              不添加
            </button>
            <button
              type="button"
              className="btn-ghost w-full"
              onClick={() => setConfirming(null)}
            >
              继续添加
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}

export default function ShelfDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const rows = useRows();
  const shelf = useStore((s) => s.shelves.find((x) => x.id === id));
  const renameShelf = useStore((s) => s.renameShelf);
  const addToShelf = useStore((s) => s.addToShelf);
  const addCustomItem = useStore((s) => s.addCustomItem);
  const toggleShelfNotes = useStore((s) => s.toggleShelfNotes);
  const reorderShelf = useStore((s) => s.reorderShelf);
  const [picked, setPicked] = useState<Row | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [customFormOpen, setCustomFormOpen] = useState(false);
  const [editingCustom, setEditingCustom] = useState<CustomItem | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const titleDraftRef = useRef(titleDraft);
  titleDraftRef.current = titleDraft;
  const shelfRef = useRef(shelf);
  shelfRef.current = shelf;
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => {
    window.clearTimeout(toastTimer.current);
    const cur = shelfRef.current;
    if (cur && titleDraftRef.current.trim() && titleDraftRef.current !== cur.title) {
      renameShelf(cur.id, titleDraftRef.current);
    }
  }, [renameShelf]);

  const flash = (message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  };

  useEffect(() => {
    setTitleDraft(shelf?.title ?? '');
  }, [id, shelf?.title]);

  const rowById = useMemo(() => new Map(rows.map((r) => [r.pass.id, r])), [rows]);

  if (!shelf) {
    return (
      <EmptyState
        title="页面不存在"
        hint="这一页可能已经被删除。"
        action={
          <Link to="/shelves" className="btn-ghost mt-2">
            返回自定义页
          </Link>
        }
      />
    );
  }

  const owned = rows.filter((r) => copiesOf(r.status) > 0);
  const inShelf = new Set(shelf.cards.map((c) => c.passId));
  const importable = owned.filter((r) => !inShelf.has(r.pass.id));
  const placed = shelf.cards.reduce((sum, c) => sum + c.qty, 0);
  const notes = shelf.notesOpen ?? false;

  return (
    <div className="space-y-4">
      <section className="panel space-y-2 p-3">
        <input
          className="field text-base font-semibold"
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={() => renameShelf(shelf.id, titleDraft)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          aria-label="页面标题"
        />
        <p className="text-[11px] text-muted">
          {shelf.cards.length} 种 · 本页共 {placed} 张（份数只算这一页，和图鉴收集互不影响）
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary"
            onClick={() => setAdding(true)}
          >
            <IconPlus width={16} height={16} />
            添加
          </button>
          <button
            type="button"
            className="btn-ghost"
            disabled={importable.length === 0}
            onClick={() => {
              addToShelf(shelf.id, importable.map((r) => r.pass.id));
              flash(`已导入 ${importable.length} 张已收集通行证`);
            }}
          >
            一键导入已收集{importable.length > 0 && `（${importable.length}）`}
          </button>
          <button
            type="button"
            className={cx('btn-ghost', editing && 'bg-accent !text-onaccent !border-accent')}
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? '完成移出' : '移出通行证'}
          </button>
          <button
            type="button"
            className={cx('btn-ghost', notes && 'bg-accent !text-onaccent !border-accent')}
            onClick={() => toggleShelfNotes(shelf.id)}
          >
            {notes ? '收起备注' : '显示备注'}
          </button>
          <button type="button" className="btn-primary" onClick={() => navigate('/shelves')}>
            <IconCheck width={16} height={16} />
            完成
          </button>
        </div>
        <p className="text-[11px] leading-5 text-muted">长按任意卡片可自由拖动调整顺序，松手即保存。</p>
      </section>

      <ShelfGrid
        shelf={shelf}
        editable={editing}
        draggable
        onReorder={(from, to) => reorderShelf(shelf.id, from, to)}
        showNotes={notes}
        rowById={rowById}
        onOpen={setPicked}
        onOpenCustom={setEditingCustom}
      />

      <AddPicker
        open={adding}
        shelfId={shelf.id}
        onClose={() => setAdding(false)}
        onCommitted={(n) => flash(`已添加 ${n} 张通行证`)}
        onAddCustom={() => setCustomFormOpen(true)}
      />
      <CustomItemSheet
        open={customFormOpen}
        onClose={() => setCustomFormOpen(false)}
        onSubmit={(draft) => {
          addCustomItem(shelf.id, draft);
          flash(`已把「${draft.name}」放进本页`);
        }}
      />
      <CustomItemSheet
        open={editingCustom !== null}
        item={editingCustom ?? undefined}
        onClose={() => setEditingCustom(null)}
      />
      <PassSheet row={picked} onClose={() => setPicked(null)} />

      {toast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.8rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-4">
          <span className="animate-fadeup border border-accent/55 bg-card px-3 py-1.5 text-xs text-accent shadow-lift">
            {toast}
          </span>
        </div>
      )}
    </div>
  );
}
