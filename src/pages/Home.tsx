import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from '@/store/useStore';
import { useRows } from '@/hooks/useRows';
import {
  bySeriesId,
  bySeriesType,
  byVariant,
  overall,
  pickLocked,
  recentUnlocked,
  totalCopies,
  type Row,
} from '@/lib/stats';
import { labelOf, seriesTypeLabels, variantLabels } from '@/data/labels';
import { ProgressList, type ProgressItem } from '@/components/ProgressList';
import { PassCard } from '@/components/PassCard';
import { PassSheet } from '@/components/PassSheet';
import { ProgressBar, SectionHeader } from '@/components/ui';
import { IconChevronRight, IconGrid, IconLock } from '@/components/icons';

export default function Home() {
  const rows = useRows();
  const navigate = useNavigate();
  const patchFilters = useStore((s) => s.patchFilters);
  const [picked, setPicked] = useState<Row | null>(null);
  const progress = overall(rows);

  const typeItems: ProgressItem[] = useMemo(
    () =>
      bySeriesType(rows)
        .map((i) => ({
          key: i.key,
          label: labelOf(seriesTypeLabels, i.key),
          colorKey: i.key,
          progress: i.progress,
          onClick: () => {
            patchFilters({ seriesType: i.key, seriesId: null });
            navigate('/collection');
          },
        }))
        .sort((a, b) => b.progress.total - a.progress.total),
    [rows, navigate, patchFilters],
  );

  const variantItems: ProgressItem[] = useMemo(
    () =>
      byVariant(rows)
        .map((i) => ({
          key: i.key,
          label: labelOf(variantLabels, i.key),
          colorKey: i.key,
          progress: i.progress,
          onClick: () => {
            patchFilters({ variantType: i.key });
            navigate('/collection');
          },
        }))
        .sort((a, b) => b.progress.total - a.progress.total),
    [rows, navigate, patchFilters],
  );

  const seriesItems: ProgressItem[] = useMemo(() => {
    const index = new Map(rows.flatMap((r) => (r.series ? [[r.series.id, r.series] as const] : [])));
    return bySeriesId(rows)
      .map((i) => ({
        key: i.key,
        label: index.get(i.key)?.code ?? i.key,
        sublabel: index.get(i.key)?.name,
        colorKey: index.get(i.key)?.type,
        progress: i.progress,
        to: `/series/${i.key}`,
      }))
      .sort((a, b) => a.progress.percent - b.progress.percent)
      .slice(0, 6);
  }, [rows]);

  const recent = useMemo(() => recentUnlocked(rows, 6), [rows]);
  const [roll, setRoll] = useState(Math.random);
  const suggestion = useMemo(() => pickLocked(rows, () => roll), [rows, roll]);
  const changeSuggestion = useCallback(() => setRoll(Math.random()), []);
  const closePicked = useCallback(() => setPicked(null), []);

  // 主视觉下面那排 HUD 读数，原来是一串胶囊，改成仪表块
  const heroStats = useMemo(
    () => [
      { en: 'SERIES', zh: '系列', v: new Set(rows.map((r) => r.pass.seriesId).filter(Boolean)).size },
      { en: 'OPERATOR', zh: '干员', v: new Set(rows.map((r) => r.pass.operatorId)).size },
      { en: 'FAVORITE', zh: '收藏', v: rows.filter((r) => r.status.favorite).length },
      { en: 'COPIES', zh: '总份数', v: totalCopies(rows) },
      { en: 'UNVERIFIED', zh: '期数待核实', v: rows.filter((r) => !r.pass.seriesId).length },
    ],
    [rows],
  );

  return (
    <div className="space-y-4">
      <section className="panel ak-frame relative">
        <div className="relative overflow-hidden">
          <span aria-hidden className="ak-hazard absolute right-0 top-0 h-12 w-24 opacity-25" />
          <span aria-hidden className="ak-scan pointer-events-none absolute inset-0 opacity-25" />
          <div className="relative px-4 pb-4 pt-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="ak-label">TOTAL COLLECTION</p>
                <p className="mt-1 text-[13px] text-muted">总收集进度</p>
              </div>
              <p className="ak-num shrink-0 text-3xl font-bold leading-none text-accent">
                {progress.percent}
                <span className="text-base font-medium">%</span>
              </p>
            </div>

            <div className="mt-2.5 flex items-end gap-2">
              <span className="ak-num text-4xl font-bold leading-none">{progress.owned}</span>
              <span className="ak-num pb-1 text-sm text-muted">/ {progress.total} 张通行证</span>
            </div>
            <ProgressBar value={progress.percent} className="mt-3 h-2" />

            <div className="mt-3.5 grid grid-cols-3 gap-x-2.5 gap-y-3 sm:grid-cols-5">
              {heroStats.map((s) => (
                <div key={s.en} className="min-w-0 border-l border-line pl-2">
                  <p className="ak-label truncate">{s.en}</p>
                  <p className="ak-num mt-0.5 truncate text-[15px] font-semibold">
                    {s.v}
                    <span className="ml-1 font-sans text-[10px] font-normal text-muted">
                      {s.zh}
                    </span>
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="panel p-3">
        <SectionHeader
          title="按系列类型"
          en="BY SERIES TYPE"
          hint="数字盒 / SP / 音律联觉 / 联动 / 嘉年华 / 集成映射…"
        />
        <ProgressList items={typeItems} />
      </section>

      <section className="panel p-3">
        <SectionHeader title="按款式类型" en="BY VARIANT" hint="款式类型由数据决定，可扩展" />
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          <ProgressList items={variantItems} dense />
        </div>
      </section>

      <section className="panel p-3">
        <SectionHeader
          title="系列进度"
          en="SERIES PROGRESS"
          hint="完成度最低的 6 个系列"
          action={
            <Link
              to="/collection"
              className="chip border border-accent/45 bg-accent/10 text-accent"
            >
              <IconGrid width={13} height={13} />
              图鉴
              <IconChevronRight width={13} height={13} />
            </Link>
          }
        />
        <ProgressList items={seriesItems} dense />
      </section>

      <section>
        <SectionHeader
          title="最近收集"
          en="RECENTLY ACQUIRED"
          hint={recent.length ? undefined : '还没有已收集的通行证'}
        />
        {recent.length ? (
          <div className="-mx-3 flex gap-2.5 overflow-x-auto px-3 pb-1 no-scrollbar sm:mx-0 sm:px-0">
            {recent.map((row) => (
              <div key={row.pass.id} className="w-[42%] max-w-[160px] shrink-0 sm:w-40">
                <PassCard row={row} onOpen={setPicked} />
              </div>
            ))}
          </div>
        ) : (
          <div className="panel flex items-center gap-2 px-3 py-4 text-xs text-muted">
            <IconLock width={16} height={16} className="shrink-0 text-accent" />
            去图鉴里点开一张通行证，标记「已收集」后会出现在这里。
          </div>
        )}
      </section>

      <section>
        <SectionHeader title="随机推荐" en="RANDOM TARGET" hint="还没有的一张通行证" />
        {suggestion ? (
          <div className="panel flex items-center gap-3 p-3">
            <div className="w-24 shrink-0">
              <PassCard row={suggestion} onOpen={setPicked} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {suggestion.operator?.name ?? '未知干员'}
              </p>
              <p className="mt-0.5 truncate text-xs text-muted">
                {suggestion.series
                  ? `${suggestion.series.code} · ${suggestion.series.name}`
                  : '期数待核实'}
              </p>
              <p className="mt-0.5 truncate text-xs text-muted">{suggestion.pass.variantLabel}</p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  className="btn-ghost !px-2 !py-1 text-xs"
                  onClick={changeSuggestion}
                >
                  换一张
                </button>
                {suggestion.series && (
                  <Link
                    to={`/series/${suggestion.series.id}`}
                    className="btn-primary !px-2 !py-1 text-xs"
                  >
                    查看系列
                  </Link>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="panel px-3 py-4 text-xs text-muted">恭喜，全部通行证都已收集。</div>
        )}
      </section>

      <PassSheet row={picked} onClose={closePicked} />
    </div>
  );
}
