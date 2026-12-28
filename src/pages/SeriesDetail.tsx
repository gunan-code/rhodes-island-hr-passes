import { useCallback, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useStore } from '@/store/useStore';
import { useRows } from '@/hooks/useRows';
import { copiesOf, toProgress, totalCopies, type Row } from '@/lib/stats';
import { labelOf, seriesTypeLabels } from '@/data/labels';
import { badgeStyle } from '@/lib/badge';
import { PassListRow } from '@/components/PassCard';
import { PassSheet } from '@/components/PassSheet';
import { EmptyState, ProgressBar, SectionHeader, cx } from '@/components/ui';
import { IconChevronRight } from '@/components/icons';

export default function SeriesDetail() {
  const { id } = useParams<{ id: string }>();
  const rows = useRows();
  const toggleUnlock = useStore((s) => s.toggleUnlock);
  const collectAll = useStore((s) => s.collectAll);
  const [picked, setPicked] = useState<Row | null>(null);

  const series = useStore((s) => s.catalog.series.find((x) => x.id === id));
  const allSeries = useStore((s) => s.catalog.series);
  // 年度汇总系列自己不出通行证，列表和进度按它下面的子系列合计
  const children = useMemo(
    () => allSeries.filter((x) => x.parentId === id).sort((a, b) => a.order - b.order),
    [allSeries, id],
  );
  const childIds = useMemo(() => new Set(children.map((c) => c.id)), [children]);
  const list = useMemo(
    () =>
      rows
        .filter((r) => r.pass.seriesId === id || (r.pass.seriesId !== null && childIds.has(r.pass.seriesId)))
        .sort((a, b) => a.pass.number.localeCompare(b.pass.number)),
    [rows, id, childIds],
  );
  const childStats = useMemo(() => {
    const map = new Map<string, { total: number; owned: number }>();
    if (!childIds.size) return map;
    for (const r of rows) {
      const sid = r.pass.seriesId;
      if (!sid || !childIds.has(sid)) continue;
      const cur = map.get(sid) ?? { total: 0, owned: 0 };
      cur.total += 1;
      if (copiesOf(r.status) > 0) cur.owned += 1;
      map.set(sid, cur);
    }
    return map;
  }, [rows, childIds]);
  const variantMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of list) {
      if (!map.has(r.pass.variantType)) map.set(r.pass.variantType, r.pass.variantLabel);
    }
    return map;
  }, [list]);
  const handleToggle = useCallback((row: Row) => toggleUnlock(row.pass.id), [toggleUnlock]);
  const handleCollectAll = useCallback(
    () => collectAll(list.map((row) => row.pass.id)),
    [collectAll, list],
  );
  const closePicked = useCallback(() => setPicked(null), []);

  if (!series) {
    return (
      <EmptyState
        title="系列不存在"
        hint="该系列可能已被删除，或数据尚未导入。"
        action={
          <Link to="/collection" className="btn-ghost mt-2">
            返回图鉴
          </Link>
        }
      />
    );
  }

  const tone = badgeStyle(series.type);
  const progress = toProgress(list.length, list.filter((r) => copiesOf(r.status) > 0).length);
  const boxed = list.length > 0 && list.every((r) => copiesOf(r.status) > 0);
  const copiesTotal = totalCopies(list);
  const variants = [...variantMap.entries()];

  return (
    <div className="space-y-4">
      <section className="panel p-4">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={cx('chip', tone.soft)}>
                <i className={cx('h-1.5 w-1.5 rounded-full', tone.dot)} />
                {labelOf(seriesTypeLabels, series.type)}
              </span>
              {!series.releaseDate && <span className="chip border border-line text-muted">发售日期未知</span>}
            </div>
            <h1 className="mt-2 truncate text-xl font-semibold">
              {series.parentId ? series.name : series.code}
              {!series.parentId && (
                <span className="text-sm font-normal text-muted"> {series.name}</span>
              )}
            </h1>
            {series.releaseDate && (
              <p className="mt-1 text-[11px] text-muted">发售：{series.releaseDate}</p>
            )}
          </div>
        </div>

        <div className="mt-3 rounded-xl bg-surface p-3">
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-muted">本系列进度</span>
            <span className="text-sm font-semibold tabular-nums">
              {progress.owned}
              <span className="text-xs font-normal text-muted"> / {progress.total}</span>
            </span>
          </div>
          <ProgressBar value={progress.percent} className="mt-2 h-2" tone={tone.dot} />
          <p className="mt-1.5 text-[11px] text-muted">
            {progress.percent}% 完成
            {copiesTotal > 0 && ` · 持有 ${copiesTotal} 份（含复数）`}
          </p>
          {list.length > 0 && (
            <button
              type="button"
              disabled={boxed}
              onClick={handleCollectAll}
              className={cx(
                'btn mt-2 w-full !py-1.5 text-xs',
                boxed ? 'btn-ghost text-muted' : 'btn-primary',
              )}
            >
              {boxed ? '本系列已抱盒' : '一键抱盒（收齐本系列）'}
            </button>
          )}
        </div>

        {variants.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {variants.map(([v, label]) => (
              <span key={v} className={cx('chip', badgeStyle(v).soft)}>
                {label}
              </span>
            ))}
          </div>
        )}
      </section>

      {children.length > 0 && (
        <section>
          <SectionHeader title="曲目分组" en="TRACK GROUPS" hint={`${children.length} 组，点进去按组收集`} />
          <ul className="space-y-2">
            {children.map((c) => {
              const stat = childStats.get(c.id) ?? { total: 0, owned: 0 };
              return (
                <li key={c.id}>
                  <Link
                    to={`/series/${c.id}`}
                    className="panel flex items-center gap-2 p-2.5 text-left transition active:scale-[.99]"
                  >
                    <i className={cx('h-2 w-2 shrink-0 rounded-full', badgeStyle(c.type).dot)} />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                      {c.name}
                    </span>
                    <span className="shrink-0 text-[11px] tabular-nums text-muted">
                      {stat.owned}/{stat.total}
                    </span>
                    <IconChevronRight className="shrink-0 text-muted" width={14} height={14} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section>
        <SectionHeader title="通行证列表" en="PASS LIST" hint={`${list.length} 张`} />
        {list.length === 0 ? (
          <EmptyState
            title="该系列下暂无通行证"
            hint="这一系列暂时没有名单。确认名单后可在通行证详情里改「所属系列」，或在设置页导入数据。"
          />
        ) : (
          <ul className="space-y-2">
            {list.map((row) => (
              <PassListRow
                key={row.pass.id}
                row={row}
                onOpen={setPicked}
                onToggle={handleToggle}
              />
            ))}
          </ul>
        )}
      </section>

      <PassSheet row={picked} onClose={closePicked} />
    </div>
  );
}
