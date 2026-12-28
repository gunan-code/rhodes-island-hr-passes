import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { DEFAULT_FILTERS, type CollectFilter, type Filters } from '@/types';
import { useStore } from '@/store/useStore';
import { collectFacets, countActiveFilters, type Row } from '@/lib/stats';
import { labelOf, seriesTypeLabels, variantLabels } from '@/data/labels';
import { Chip, cx } from './ui';
import { IconClose, IconFilter, IconSearch } from './icons';

const STATUS_OPTIONS: { value: CollectFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'unlocked', label: '已收集' },
  { value: 'locked', label: '未收集' },
];

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-medium text-muted">{title}</p>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

export function FilterBar({ rows, matched }: { rows: Row[]; matched: number }) {
  const filters = useStore((s) => s.filters);
  const patch = useStore((s) => s.patchFilters);
  const reset = useStore((s) => s.resetFilters);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const [keyword, setKeyword] = useState(() => filters.keyword);
  const keywordTimer = useRef<number | undefined>(undefined);
  const facets = useMemo(() => collectFacets(rows), [rows]);
  const active = countActiveFilters(filters);

  useEffect(() => {
    const unsubscribe = useStore.subscribe((state, previous) => {
      if (state.filters === previous.filters) return;
      if (state.filters.keyword === previous.filters.keyword && state.filters !== DEFAULT_FILTERS) return;
      window.clearTimeout(keywordTimer.current);
      setKeyword(state.filters.keyword);
    });
    return () => {
      unsubscribe();
      window.clearTimeout(keywordTimer.current);
    };
  }, []);

  const editKeyword = (value: string) => {
    setKeyword(value);
    window.clearTimeout(keywordTimer.current);
    keywordTimer.current = window.setTimeout(() => patch({ keyword: value }), 250);
  };

  const clearKeyword = () => {
    window.clearTimeout(keywordTimer.current);
    setKeyword('');
    patch({ keyword: '' });
  };

  const resetFilters = () => {
    window.clearTimeout(keywordTimer.current);
    setKeyword('');
    reset();
  };

  const toggle = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    patch({ [key]: filters[key] === value ? null : value } as Partial<Filters>);

  return (
    <div className="panel sticky top-[calc(var(--header-h,0px)+.5rem)] z-20 p-2.5">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <IconSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" width={16} height={16} />
          <input
            className="field !pl-8 !pr-8"
            placeholder="搜索干员 / 系列名"
            value={keyword}
            onChange={(e) => editKeyword(e.target.value)}
            inputMode="search"
          />
          {keyword && (
            <button
              type="button"
              aria-label="清空搜索"
              className="tap !absolute right-2 top-1/2 -translate-y-1/2 text-muted"
              onClick={clearKeyword}
            >
              <IconClose width={15} height={15} />
            </button>
          )}
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
          className={cx('shrink-0', active ? 'btn-primary' : 'btn-ghost')}
        >
          <IconFilter width={16} height={16} />
          筛选
          {active > 0 && (
            <span className="ak-num bg-black/25 px-1.5 text-[10px]">{active}</span>
          )}
        </button>
      </div>

      {open && (
        <div
          id={panelId}
          className="mt-3 max-h-[calc(100dvh-var(--header-h,0px)-11rem)] space-y-3 overflow-y-auto overscroll-contain border-t border-line pt-3 pr-1"
        >
          <Group title="收集状态">
            {STATUS_OPTIONS.map((o) => (
              <Chip key={o.value} active={filters.status === o.value} onClick={() => patch({ status: o.value })}>
                {o.label}
              </Chip>
            ))}
            <Chip active={filters.favoriteOnly} onClick={() => patch({ favoriteOnly: !filters.favoriteOnly })}>
              只看收藏
            </Chip>
          </Group>

          <Group title="系列类型">
            {facets.seriesTypes.map((t) => (
              <Chip key={t} active={filters.seriesType === t} onClick={() => toggle('seriesType', t)}>
                {labelOf(seriesTypeLabels, t)}
              </Chip>
            ))}
          </Group>

          <Group title="系列">
            <div className="flex flex-wrap gap-1.5">
              {facets.series.map((s) => (
                <Chip key={s.id} active={filters.seriesId === s.id} onClick={() => toggle('seriesId', s.id)}>
                  {s.code}
                </Chip>
              ))}
            </div>
          </Group>

          <Group title="款式类型">
            {facets.variantTypes.map((v) => (
              <Chip key={v} active={filters.variantType === v} onClick={() => toggle('variantType', v)}>
                {labelOf(variantLabels, v)}
              </Chip>
            ))}
          </Group>

          <Group title="星级">
            {facets.rarities.map((r) => (
              <Chip key={r} active={filters.rarity === r} onClick={() => toggle('rarity', r)}>
                {r} 星
              </Chip>
            ))}
          </Group>

          <Group title="职业">
            {facets.classNames.map((c) => (
              <Chip key={c} active={filters.className === c} onClick={() => toggle('className', c)}>
                {c}
              </Chip>
            ))}
          </Group>

          <Group title="阵营">
            {facets.factions.map((c) => (
              <Chip key={c} active={filters.faction === c} onClick={() => toggle('faction', c)}>
                {c}
              </Chip>
            ))}
          </Group>

          <div className="flex items-center justify-between pt-1">
            <p className="text-[11px] text-muted">
              匹配 {matched} / {rows.length} 张通行证
            </p>
            <button type="button" className="btn-ghost" onClick={resetFilters} disabled={!active && !keyword}>
              重置筛选
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
