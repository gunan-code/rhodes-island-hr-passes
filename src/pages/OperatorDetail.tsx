import { useCallback, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { UNKNOWN_SERIES_ID } from '@/types';
import { useStore } from '@/store/useStore';
import { useRows } from '@/hooks/useRows';
import { copiesOf, effectiveImage, toProgress, type Row } from '@/lib/stats';
import { listSources } from '@/lib/art';
import { useArtImage } from '@/hooks/useArtImage';
import { labelOf, seriesTypeLabels } from '@/data/labels';
import { badgeStyle } from '@/lib/badge';
import { PassSheet } from '@/components/PassSheet';
import { OperatorAvatar, Stars } from '@/components/PassCard';
import { EmptyState, ProgressBar, SectionHeader, cx } from '@/components/ui';
import { IconCheck, IconHeart } from '@/components/icons';

function MiniPassThumb({ row }: { row: Row }) {
  const src = effectiveImage(row);
  const sources = useMemo(() => listSources(src), [src]);
  const art = useArtImage(sources);
  const collected = copiesOf(row.status) > 0;
  const variant = badgeStyle(row.pass.variantType);
  return (
    <span className="relative block aspect-[22/45] w-8 shrink-0 overflow-hidden border border-line bg-surface2">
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
            className={cx(
              'h-full w-full object-cover transition-opacity duration-200',
              art.state === 'loading' ? 'opacity-0' : collected ? 'opacity-100' : 'opacity-45',
            )}
          />
          {collected && art.state === 'ok' && row.pass.variantType === 'elite1' && (
            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-neutral-500/35" />
          )}
        </>
      ) : (
        <span className={cx('block h-full w-full bg-gradient-to-br opacity-75', variant.gradient)} />
      )}
    </span>
  );
}

export default function OperatorDetail() {
  const { id } = useParams<{ id: string }>();
  const rows = useRows();
  const toggleUnlock = useStore((s) => s.toggleUnlock);
  const toggleFavorite = useStore((s) => s.toggleFavorite);
  const operator = useStore((s) => s.catalog.operators.find((o) => o.id === id));
  const [picked, setPicked] = useState<Row | null>(null);
  const closePicked = useCallback(() => setPicked(null), []);

  const mine = useMemo(() => rows.filter((r) => r.pass.operatorId === id), [rows, id]);

  const avatarSrc = useMemo(() => {
    const e1 = mine.find((r) => r.pass.variantType === 'elite1' && effectiveImage(r));
    const any = e1 ?? mine.find((r) => effectiveImage(r));
    return any ? effectiveImage(any) : (operator?.avatar ?? null);
  }, [mine, operator?.avatar]);

  const grouped = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const r of mine) {
      const key = r.pass.seriesId ?? UNKNOWN_SERIES_ID;
      const list = map.get(key) ?? [];
      list.push(r);
      map.set(key, list);
    }
    return [...map.entries()]
      .map(([key, list]) => ({ key, series: list[0].series, list }))
      .sort((a, b) => (a.series?.order ?? 9999) - (b.series?.order ?? 9999));
  }, [mine]);

  if (!operator) {
    return (
      <EmptyState
        title="干员不存在"
        hint="可能已被导入的新目录覆盖。"
        action={
          <Link to="/collection" className="btn-ghost mt-2">
            返回图鉴
          </Link>
        }
      />
    );
  }

  const progress = toProgress(mine.length, mine.filter((r) => copiesOf(r.status) > 0).length);

  return (
    <div className="space-y-4">
      <section className="panel p-4">
        <div className="flex items-center gap-3">
          <div className="h-14 w-14 shrink-0 overflow-hidden border border-line bg-surface">
            <OperatorAvatar src={avatarSrc} name={operator.name} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-lg font-semibold">{operator.name}</h1>
              <Stars rarity={operator.rarity} />
              {operator.rarity == null && (
                <span className="chip bg-warn/15 text-warn">资料待核实</span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-muted">
              {operator.className ?? '未知职业'} · {operator.faction ?? '未知阵营'}
            </p>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          {[
            { label: '通行证', value: `${mine.length}` },
            { label: '已收集', value: `${progress.owned}` },
            { label: '完成度', value: `${progress.percent}%` },
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl bg-surface px-2 py-2">
              <p className="text-base font-semibold tabular-nums">{stat.value}</p>
              <p className="text-[11px] text-muted">{stat.label}</p>
            </div>
          ))}
        </div>
        <ProgressBar value={progress.percent} className="mt-3" />
        <p className="mt-2 text-[11px] text-muted">
          该干员出现在 {grouped.filter((g) => g.series).length} 个系列中。星级与职业仅作展示与筛选。
        </p>
      </section>

      <section>
        <SectionHeader title="出现过的系列与款式" en="APPEARANCES" hint="点击任意通行证可标记收集 / 收藏 / 备注" />
        <div className="space-y-3">
          {grouped.map((group) => {
            const tone = badgeStyle(group.series?.type ?? 'other');
            return (
              <div key={group.key} className="panel p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={cx('chip shrink-0', tone.soft)}>
                      {group.series ? labelOf(seriesTypeLabels, group.series.type) : '期数待核实'}
                    </span>
                    {group.series ? (
                      <Link
                        to={`/series/${group.series.id}`}
                        className="truncate text-[13px] font-medium underline decoration-line underline-offset-4"
                      >
                        {group.series.code} · {group.series.name}
                      </Link>
                    ) : (
                      <Link to="/collection" className="truncate text-[13px] font-medium text-warn">
                        期数待核实
                      </Link>
                    )}
                  </div>
                  <span className="shrink-0 text-[11px] tabular-nums text-muted">
                    {group.list.filter((r) => copiesOf(r.status) > 0).length}/{group.list.length}
                  </span>
                </div>

                <ul className="space-y-1.5">
                  {group.list.map((row) => (
                    <li
                      key={row.pass.id}
                      className={cx(
                        'flex items-center gap-2 rounded-xl border px-2.5 py-2',
                        copiesOf(row.status) > 0 ? 'border-line bg-surface' : 'border-dashed border-line',
                      )}
                    >
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        onClick={() => setPicked(row)}
                      >
                        <MiniPassThumb row={row} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className={cx('truncate text-[13px]', !(copiesOf(row.status) > 0) && 'text-muted')}>
                              {row.pass.variantLabel}
                            </span>
                            {copiesOf(row.status) > 1 && (
                              <span className="ak-num text-[10px] text-jade">×{copiesOf(row.status)}</span>
                            )}
                          </div>
                          {row.status.note && (
                            <p className="truncate text-[10px] text-muted">备注：{row.status.note}</p>
                          )}
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label="收藏"
                        aria-pressed={row.status.favorite}
                        onClick={() => toggleFavorite(row.pass.id)}
                        className={cx('tap p-1', row.status.favorite ? 'text-danger' : 'text-muted/50')}
                      >
                        <IconHeart width={16} height={16} fill={row.status.favorite ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleUnlock(row.pass.id)}
                        className={cx('btn !px-2 !py-1 text-xs shrink-0', copiesOf(row.status) > 0 ? 'btn-ghost' : 'btn-primary')}
                      >
                        <IconCheck width={14} height={14} />
                        {copiesOf(row.status) > 0 ? '已收集' : '收集'}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      <PassSheet row={picked} onClose={closePicked} />
    </div>
  );
}
