import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Row } from '@/lib/stats';
import { useStore } from '@/store/useStore';
import { useRows } from '@/hooks/useRows';
import { ShelfGrid } from '@/components/ShelfGrid';
import { PassSheet } from '@/components/PassSheet';
import { EmptyState, SectionHeader, cx } from '@/components/ui';
import { IconChevronRight, IconPlus, IconTrash } from '@/components/icons';

/** 自定义总览：多个主题放一起铺开，点标题进单页整理 */
export default function Shelves() {
  const shelves = useStore((s) => s.shelves);
  const createShelf = useStore((s) => s.createShelf);
  const removeShelf = useStore((s) => s.removeShelf);
  const toggleShelfExpanded = useStore((s) => s.toggleShelfExpanded);
  const toggleShelfNotes = useStore((s) => s.toggleShelfNotes);
  const rows = useRows();
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [picked, setPicked] = useState<Row | null>(null);

  const rowById = useMemo(() => new Map(rows.map((r) => [r.pass.id, r])), [rows]);

  const create = () => {
    const id = createShelf(title);
    setTitle('');
    navigate(`/shelves/${id}`);
  };

  return (
    <div className="space-y-4">
      <SectionHeader title="自定义页" en="CUSTOM SHELF" hint="自己起标题，把想摆的通行证放进去；多个主题会一起铺开显示" />

      <section className="panel p-3">
        <div className="flex gap-2">
          <input
            className="field flex-1"
            placeholder="新页面标题，例如「我推」"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') create();
            }}
          />
          <button type="button" className="btn-primary shrink-0" onClick={create}>
            <IconPlus width={16} height={16} />
            新建
          </button>
        </div>
      </section>

      {shelves.length === 0 && (
        <EmptyState
          title="还没有自定义页"
          hint="上面输入标题点「新建」，进去后可以逐张添加，或一键导入图鉴里已收集的通行证。"
        />
      )}

      {shelves.map((shelf) => {
        const open = shelf.expanded ?? true;
        const notes = shelf.notesOpen ?? false;
        const placed = shelf.cards.reduce((sum, c) => sum + c.qty, 0);
        return (
          <section key={shelf.id} className="panel space-y-2 p-3">
            <div className="flex items-center gap-1.5">
              <Link to={`/shelves/${shelf.id}`} className="flex min-w-0 flex-1 items-center gap-1.5">
                <span aria-hidden className="h-[14px] w-[3px] shrink-0 bg-accent" />
                <span className="truncate text-[15px] font-semibold tracking-wide">
                  {shelf.title}
                </span>
                <span className="ak-num shrink-0 text-[11px] text-muted">
                  {shelf.cards.length}种/{placed}张
                </span>
                <IconChevronRight className="shrink-0 text-muted" width={14} height={14} />
              </Link>
              <button
                type="button"
                onClick={() => toggleShelfExpanded(shelf.id)}
                className="btn btn-ghost shrink-0 !px-2 !py-1 text-[11px] text-muted"
              >
                {open ? '收起' : '铺开'}
              </button>
              <button
                type="button"
                onClick={() => toggleShelfNotes(shelf.id)}
                className={cx(
                  'btn btn-ghost shrink-0 !px-2 !py-1 text-[11px]',
                  notes ? '!border-accent bg-accent/10 text-accent' : 'text-muted',
                )}
              >
                备注
              </button>
              <button
                type="button"
                aria-label={confirmId === shelf.id ? '再点一次确认删除' : '删除该页'}
                onClick={() => {
                  if (confirmId === shelf.id) {
                    removeShelf(shelf.id);
                    setConfirmId(null);
                  } else {
                    setConfirmId(shelf.id);
                  }
                }}
                className={cx(
                  'btn shrink-0 border border-line px-2 text-muted',
                  confirmId === shelf.id && 'border-danger bg-danger text-onaccent',
                )}
              >
                <IconTrash width={15} height={15} />
                {confirmId === shelf.id && <span className="text-[11px]">确认</span>}
              </button>
            </div>
            {open && (
              <ShelfGrid
                shelf={shelf}
                editable={false}
                showNotes={notes}
                rowById={rowById}
                onOpen={setPicked}
              />
            )}
          </section>
        );
      })}

      <PassSheet row={picked} onClose={() => setPicked(null)} />
    </div>
  );
}
