import {
  Fragment,
  memo,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import type { Row } from '@/lib/stats';
import { applyFilters, copiesOf, effectiveImage, overall, toProgress, type Progress } from '@/lib/stats';
import { labelOf, seriesTypeLabels, variantLabels } from '@/data/labels';
import { UNKNOWN_SERIES_ID, type SortMode, type ViewMode } from '@/types';
import { useStore } from '@/store/useStore';
import { useRows } from '@/hooks/useRows';
import { useArtImage } from '@/hooks/useArtImage';
import { listSources } from '@/lib/art';
import { badgeStyle } from '@/lib/badge';
import { FilterBar } from '@/components/FilterBar';
import { OperatorAvatar, PassGrid, Stars } from '@/components/PassCard';
import { PassSheet } from '@/components/PassSheet';
import { Chip, EmptyState, ProgressBar, SectionHeader, cx } from '@/components/ui';
import { IconCheck, IconChevronRight } from '@/components/icons';

const VIEWS: { key: ViewMode; label: string }[] = [
  { key: 'series', label: '按系列' },
  { key: 'operator', label: '按干员' },
  { key: 'avatar', label: '按头像平铺' },
  { key: 'variant', label: '按款式平铺' },
];

const SORT_OPTIONS: Record<ViewMode, { key: SortMode; label: string }[]> = {
  series: [
    { key: 'default', label: '默认期数' },
    { key: 'progress-desc', label: '完成度↓' },
    { key: 'progress-asc', label: '完成度↑' },
    { key: 'count-desc', label: '张数↓' },
    { key: 'name-asc', label: '名称 A-Z' },
  ],
  operator: [
    { key: 'default', label: '名称 A-Z' },
    { key: 'rarity-desc', label: '星级↓' },
    { key: 'rarity-asc', label: '星级↑' },
    { key: 'progress-desc', label: '完成度↓' },
    { key: 'progress-asc', label: '完成度↑' },
    { key: 'count-desc', label: '张数↓' },
    { key: 'recent', label: '最近收集' },
  ],
  avatar: [
    { key: 'default', label: '名称 A-Z' },
    { key: 'rarity-desc', label: '星级↓' },
    { key: 'rarity-asc', label: '星级↑' },
    { key: 'progress-desc', label: '完成度↓' },
    { key: 'progress-asc', label: '完成度↑' },
    { key: 'count-desc', label: '张数↓' },
    { key: 'recent', label: '最近收集' },
  ],
  variant: [
    { key: 'default', label: '期数顺序' },
    { key: 'rarity-desc', label: '星级↓' },
    { key: 'rarity-asc', label: '星级↑' },
    { key: 'progress-desc', label: '已收集优先' },
    { key: 'progress-asc', label: '未收集优先' },
    { key: 'count-desc', label: '份数↓' },
    { key: 'recent', label: '最近收集' },
    { key: 'name-asc', label: '干员名 A-Z' },
  ],
};

/** 款式平铺单组初始渲染张数与每次递增步长，避免一次性挂载 300+ 张造成主线程卡顿 */
const VARIANT_INITIAL = 18;
const VARIANT_STEP = 48;
/** 干员 / 头像平铺分批加载步长 */
const OPERATOR_PAGE = 72;

const compareZh = (a: string, b: string) => a.localeCompare(b, 'zh-CN');

/**
 * 分组封面：系列卡与干员卡用缩略图当封面。
 * 这里只是"这一组长什么样"的示意，不代表收集状态（通行证卡片的剪影规则不变）。
 */
const CoverArt = memo(function CoverArt({ row, className }: { row: Row; className?: string }) {
  const src = effectiveImage(row);
  const sources = useMemo(() => listSources(src), [src]);
  const art = useArtImage(sources);
  if (art.src && art.state !== 'error') {
    return (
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
          art.state === 'ok' ? 'opacity-100' : 'opacity-0',
          className,
        )}
      />
    );
  }
  return null;
});

/** 优先用已收集且有图的，其次任意有图的 */
const pickCover = (rows: Row[]): Row =>
  rows.find((r) => copiesOf(r.status) > 0 && effectiveImage(r)) ??
  rows.find((r) => effectiveImage(r)) ??
  rows[0];

const SeriesGroupCard = memo(function SeriesGroupCard({
  id,
  code,
  name,
  typeKey,
  progress,
  cover,
  nested,
  onSelect,
  boxed,
  onBox,
}: {
  id: string | null;
  code: string;
  name: string;
  typeKey?: string;
  progress: Progress;
  cover: Row;
  /** 挂在年度汇总系列下面，缩进一格表示层级 */
  nested?: boolean;
  onSelect?: () => void;
  /** 整系列是否已全部收集 */
  boxed?: boolean;
  /** 一键抱盒；不传则不显示按钮 */
  onBox?: (id: string) => void;
}) {
  const tone = badgeStyle(typeKey ?? 'other');
  const handleBox = useCallback(() => {
    if (id) onBox?.(id);
  }, [id, onBox]);
  // 曲目组这类子系列直接显示子标题，「21-1」这种编码只在年度分组行上出现一次
  const body = (
    <>
      <div className={cx('relative w-9 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br aspect-[22/45]', tone.gradient)}>
        <CoverArt row={cover} />
        {!nested && (
          <span className="absolute inset-x-0 bottom-0 bg-black/45 py-[1px] text-center text-[8px] font-medium text-white/90">
            {code.slice(0, 5)}
          </span>
        )}
      </div>
      <div className={cx('min-w-0 flex-1', onBox && 'pr-16')}>
        <div className="flex items-baseline gap-1.5">
          <span className="truncate text-sm font-semibold">{nested ? name : code}</span>
          {!nested && <span className="truncate text-[11px] text-muted">{name}</span>}
        </div>
        <div className="mt-1 flex items-center gap-1.5">
          {typeKey && (
            <span className={cx('chip !px-1.5 !py-0 !text-[10px] !leading-[16px]', tone.soft)}>
              {labelOf(seriesTypeLabels, typeKey)}
            </span>
          )}
          <span className="text-[11px] tabular-nums text-muted">
            {progress.owned}/{progress.total}
          </span>
        </div>
        <ProgressBar value={progress.percent} className="mt-1.5" tone={tone.dot} />
      </div>
      <IconChevronRight className="shrink-0 text-muted" width={16} height={16} />
    </>
  );
  const cls = 'panel flex w-full items-center gap-3 p-2.5 text-left transition active:scale-[.99]';

  return (
    <div className={cx('row-cv relative min-w-0', nested && 'ml-3 sm:ml-4')}>
      {onSelect ? (
        <button type="button" className={cls} onClick={onSelect}>
          {body}
        </button>
      ) : (
        <Link to={`/series/${id}`} className={cls}>
          {body}
        </Link>
      )}
      {onBox && (
        boxed ? (
          <span className="btn btn-ghost absolute right-9 top-1/2 -translate-y-1/2 !px-2 !py-1 text-[11px] text-muted">
            已抱盒
          </span>
        ) : (
          <button
            type="button"
            onClick={handleBox}
            className="btn-primary absolute right-9 top-1/2 -translate-y-1/2 !px-2 !py-1 text-[11px]"
          >
            抱盒
          </button>
        )
      )}
    </div>
  );
});

/** 年度汇总系列的分组标题：进度是它下面各曲目组的合计 */
function ParentHeader({
  id,
  code,
  name,
  typeKey,
  progress,
}: {
  id: string;
  code: string;
  name: string;
  typeKey: string;
  progress: Progress;
}) {
  const tone = badgeStyle(typeKey);
  return (
    <Link
      to={`/series/${id}`}
      className="panel col-span-full flex items-center gap-2 px-3 py-2 text-left transition active:scale-[.99]"
    >
      <i className={cx('h-2 w-2 shrink-0 rounded-full', tone.dot)} />
      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
        {code} <span className="font-normal text-muted">{name}</span>
      </span>
      <span className="shrink-0 text-[11px] tabular-nums text-muted">
        {progress.owned}/{progress.total} · {progress.percent}%
      </span>
      <IconChevronRight className="shrink-0 text-muted" width={14} height={14} />
    </Link>
  );
}

interface OperatorGroup {
  operatorId: string;
  name: string;
  rarity: number | null;
  className: string | null;
  faction: string | null;
  rows: Row[];
  cover: Row;
  avatarSrc: string | null;
  owned: number;
  total: number;
  percent: number;
  latestUnlockedAt: string;
}

const OperatorCard = memo(function OperatorCard({ group }: { group: OperatorGroup }) {
  const hideMeta = useStore((s) => s.settings.hideMeta);
  return (
    <Link
      to={`/operator/${group.operatorId}`}
      className="panel row-cv flex items-center gap-3 p-2.5 transition active:scale-[.99]"
    >
      {/* 卡面是 22:45 竖图，方形容器 object-cover 会居中裁到躯干、把头切掉，所以这里也用竖版比例 */}
      <div className="relative w-11 shrink-0 overflow-hidden rounded-xl bg-surface aspect-[22/45] text-sm font-semibold text-muted">
        <span className="absolute inset-0 flex items-center justify-center">
          {group.name.slice(0, 1) || '?'}
        </span>
        <CoverArt row={group.cover} className="absolute inset-0" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold">{group.name}</span>
          <Stars rarity={group.rarity} />
        </div>
        <p className="mt-0.5 truncate text-[11px] text-muted">
          {!hideMeta &&
            `${group.className ?? '未知职业'} · ${group.faction ?? '未知阵营'} · `}
          {group.total} 张通行证
        </p>
        <ProgressBar value={group.percent} className="mt-1.5" />
      </div>
      <span className="shrink-0 text-[11px] tabular-nums text-muted">
        {group.owned}/{group.total}
      </span>
    </Link>
  );
});

/** 正方形干员大头平铺卡片：一眼浏览全干员头像与收集进度 */
const AvatarTile = memo(function AvatarTile({ group }: { group: OperatorGroup }) {
  const complete = group.total > 0 && group.owned === group.total;
  const partial = group.owned > 0 && !complete;
  return (
    <Link
      to={`/operator/${group.operatorId}`}
      className={cx(
        'avatar-cv group relative flex flex-col overflow-hidden border bg-card transition-colors active:scale-[.98]',
        group.owned > 0 ? 'border-line shadow-soft' : 'border-linesoft bg-card/60',
      )}
    >
      <div className="relative w-full">
        <OperatorAvatar
          src={group.avatarSrc}
          name={group.name}
          dimmed={group.owned === 0}
        />
        {complete && (
          <span className="absolute right-0 top-0 flex items-center bg-jade px-1 py-[2px] text-onaccent">
            <IconCheck width={10} height={10} strokeWidth={3} />
          </span>
        )}
        {group.rarity != null && (
          <span className="ak-num absolute left-0 top-0 bg-black/65 px-1 text-[9px] leading-[15px] text-warn">
            {group.rarity}★
          </span>
        )}
        <span
          className={cx(
            'ak-num absolute bottom-0 right-0 bg-black/70 px-1 text-[9px] leading-[15px]',
            complete ? 'text-jade' : partial ? 'text-accent' : 'text-white/75',
          )}
        >
          {group.owned}/{group.total}
        </span>
        {group.owned > 0 && (
          <span
            aria-hidden
            className={cx(
              'absolute inset-x-0 bottom-0 h-[2px]',
              complete ? 'bg-jade' : 'bg-accent',
            )}
            style={{ width: `${group.percent}%` }}
          />
        )}
      </div>
      <p
        className={cx(
          'truncate border-t border-linesoft px-1 py-1 text-center text-[11px] font-medium leading-4',
          group.owned > 0 ? 'text-ink' : 'text-muted',
        )}
      >
        {group.name}
      </p>
    </Link>
  );
});

const VariantGroupSection = memo(function VariantGroupSection({
  type,
  label,
  list,
  owned,
  limit,
  onMore,
  onAll,
  onCollapse,
  onOpen,
}: {
  type: string;
  label: string;
  list: Row[];
  owned: number;
  limit: number;
  onMore: (type: string) => void;
  onAll: (type: string, total: number) => void;
  onCollapse: (type: string) => void;
  onOpen: (row: Row) => void;
}) {
  const shown = useMemo(() => list.slice(0, limit), [list, limit]);
  const remaining = list.length - shown.length;
  const tone = badgeStyle(type);

  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={cx('chip', tone.soft)}>{label}</span>
          <span className="text-[11px] tabular-nums text-muted">
            {owned}/{list.length}
          </span>
        </div>
        {limit > VARIANT_INITIAL && list.length > VARIANT_INITIAL && (
          <button
            type="button"
            onClick={() => onCollapse(type)}
            className="text-[11px] text-muted underline decoration-line underline-offset-4"
          >
            收起
          </button>
        )}
      </div>
      <PassGrid rows={shown} onOpen={onOpen} />
      {remaining > 0 && (
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            className="btn-ghost flex-1"
            onClick={() => onMore(type)}
          >
            加载更多（+{Math.min(VARIANT_STEP, remaining)}，还剩 {remaining} 张）
          </button>
          {remaining > VARIANT_STEP && (
            <button
              type="button"
              className="btn-ghost shrink-0"
              onClick={() => onAll(type, list.length)}
            >
              展开全部
            </button>
          )}
        </div>
      )}
    </section>
  );
});

export default function Collection() {
  const rows = useRows();
  const filters = useStore((s) => s.filters);
  const view = useStore((s) => s.settings.defaultView);
  const setView = useStore((s) => s.setView);
  const patchFilters = useStore((s) => s.patchFilters);
  const collectAll = useStore((s) => s.collectAll);
  const allSeries = useStore((s) => s.catalog.series);
  const [picked, setPicked] = useState<Row | null>(null);
  const [sort, setSort] = useState<SortMode>('default');
  const [variantLimits, setVariantLimits] = useState<Record<string, number>>({});
  const [opLimit, setOpLimit] = useState(OPERATOR_PAGE);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const sortOptions = SORT_OPTIONS[view] ?? SORT_OPTIONS.series;
  const activeSort: SortMode = sortOptions.some((o) => o.key === sort) ? sort : 'default';

  const closePicked = useCallback(() => setPicked(null), []);
  const selectUnassigned = useCallback(
    () => patchFilters({ seriesId: UNKNOWN_SERIES_ID, seriesType: null }),
    [patchFilters],
  );
  const loadMoreVariant = useCallback((type: string) => {
    startTransition(() => {
      setVariantLimits((prev) => ({
        ...prev,
        [type]: (prev[type] ?? VARIANT_INITIAL) + VARIANT_STEP,
      }));
    });
  }, []);
  const loadAllVariant = useCallback((type: string, total: number) => {
    startTransition(() => {
      setVariantLimits((prev) => ({ ...prev, [type]: total }));
    });
  }, []);
  const collapseVariant = useCallback((type: string) => {
    startTransition(() => {
      setVariantLimits((prev) => ({ ...prev, [type]: VARIANT_INITIAL }));
    });
  }, []);

  const filtered = useMemo(() => applyFilters(rows, filters), [rows, filters]);
  const progress = useMemo(() => overall(filtered), [filtered]);

  // 切换视图、筛选条件或排序时，重置渐进加载步数，保持首帧轻量
  useEffect(() => {
    setOpLimit(OPERATOR_PAGE);
    setVariantLimits({});
  }, [view, activeSort, filters]);

  // 每个干员最适合裁切正方形头像的源图：优先精一立绘（干净无背景特效），用户自传图优先于内置图
  const operatorPortraitSrc = useMemo(() => {
    const map = new Map<string, string | null>();
    if (view !== 'avatar') return map;
    for (const r of rows) {
      const id = r.pass.operatorId;
      const src = effectiveImage(r);
      if (!src) continue;
      const cur = map.get(id);
      if (!cur) {
        map.set(id, src);
      } else if (r.status.image) {
        map.set(id, src);
      } else if (r.pass.variantType === 'elite1' && !cur.startsWith('data:') && !cur.includes('_capacitor_file_')) {
        map.set(id, src);
      }
    }
    return map;
  }, [rows, view]);

  // 每个系列的通行证 id 与「是否已整盒收集」，供系列列表上的一键抱盒按钮使用
  const seriesBox = useMemo(() => {
    const map = new Map<string, { ids: string[]; boxed: boolean }>();
    if (view !== 'series') return map;
    for (const r of rows) {
      const sid = r.pass.seriesId;
      if (!sid) continue;
      const entry = map.get(sid) ?? { ids: [], boxed: true };
      entry.ids.push(r.pass.id);
      if (copiesOf(r.status) === 0) entry.boxed = false;
      map.set(sid, entry);
    }
    return map;
  }, [rows, view]);

  const boxSeries = useCallback(
    (id: string) => collectAll(seriesBox.get(id)?.ids ?? []),
    [collectAll, seriesBox],
  );

  // 单次遍历按 seriesId 聚合（O(N) 替代原先的 O(S*N)）
  const seriesGroups = useMemo(() => {
    if (view !== 'series' || filters.seriesId === UNKNOWN_SERIES_ID) return [];
    const grouped = new Map<string, Row[]>();
    for (const r of filtered) {
      const sid = r.pass.seriesId;
      if (!sid) continue;
      const bucket = grouped.get(sid);
      if (bucket) bucket.push(r);
      else grouped.set(sid, [r]);
    }
    const items = [...grouped.entries()].map(([id, list]) => {
      const meta = list[0].series;
      const owned = list.reduce((n, r) => n + (copiesOf(r.status) > 0 ? 1 : 0), 0);
      return {
        id,
        code: meta?.code ?? id,
        name: meta?.name ?? '',
        typeKey: meta?.type,
        order: meta?.order ?? 9999,
        progress: toProgress(list.length, owned),
        cover: pickCover(list),
      };
    });
    if (activeSort === 'progress-desc') {
      return items.sort(
        (a, b) =>
          b.progress.percent - a.progress.percent ||
          b.progress.owned - a.progress.owned ||
          a.order - b.order,
      );
    }
    if (activeSort === 'progress-asc') {
      return items.sort(
        (a, b) =>
          a.progress.percent - b.progress.percent ||
          a.progress.owned - b.progress.owned ||
          a.order - b.order,
      );
    }
    if (activeSort === 'count-desc') {
      return items.sort((a, b) => b.progress.total - a.progress.total || a.order - b.order);
    }
    if (activeSort === 'name-asc') {
      return items.sort((a, b) => compareZh(a.name || a.code, b.name || b.code));
    }
    return items.sort((a, b) => a.order - b.order);
  }, [filtered, view, filters.seriesId, activeSort]);

  // 默认期数排序下，把年度汇总系列的曲目组聚到父标题下；自定义排序时按指标平铺比较
  const seriesRender = useMemo(() => {
    if (!seriesGroups.length) return [];
    if (activeSort !== 'default') {
      return seriesGroups.map((item) => ({ item, parent: null, nested: false }));
    }
    type Item = (typeof seriesGroups)[number];
    const metaById = new Map(allSeries.map((s) => [s.id, s]));
    const sum = new Map<string, { total: number; owned: number }>();
    for (const g of seriesGroups) {
      const pid = metaById.get(g.id)?.parentId;
      if (!pid) continue;
      const acc = sum.get(pid) ?? { total: 0, owned: 0 };
      acc.total += g.progress.total;
      acc.owned += g.progress.owned;
      sum.set(pid, acc);
    }
    const headed = new Set<string>();
    return seriesGroups.map((item: Item) => {
      const pid = metaById.get(item.id)?.parentId;
      if (!pid) return { item, parent: null, nested: false };
      if (headed.has(pid)) return { item, parent: null, nested: true };
      headed.add(pid);
      const m = metaById.get(pid);
      if (!m) return { item, parent: null, nested: false };
      const acc = sum.get(pid) ?? { total: 0, owned: 0 };
      return {
        item,
        nested: true,
        parent: {
          id: m.id,
          code: m.code,
          name: m.name,
          typeKey: m.type,
          progress: toProgress(acc.total, acc.owned),
        },
      };
    });
  }, [seriesGroups, allSeries, activeSort]);

  const operatorGroups = useMemo<OperatorGroup[]>(() => {
    if (view !== 'operator' && view !== 'avatar') return [];
    const map = new Map<string, Row[]>();
    for (const r of filtered) {
      const list = map.get(r.pass.operatorId);
      if (list) list.push(r);
      else map.set(r.pass.operatorId, [r]);
    }
    const items: OperatorGroup[] = [...map.entries()].map(([operatorId, list]) => {
      const head = list[0];
      let owned = 0;
      let latestUnlockedAt = '';
      for (const r of list) {
        if (copiesOf(r.status) > 0) {
          owned += 1;
          if (r.status.unlockedAt && r.status.unlockedAt > latestUnlockedAt) {
            latestUnlockedAt = r.status.unlockedAt;
          }
        }
      }
      const cover = pickCover(list);
      const progress = toProgress(list.length, owned);
      return {
        operatorId,
        name: head.operator?.name ?? operatorId,
        rarity: head.operator?.rarity ?? null,
        className: head.operator?.className ?? null,
        faction: head.operator?.faction ?? null,
        rows: list,
        cover,
        avatarSrc:
          operatorPortraitSrc.get(operatorId) ??
          effectiveImage(cover) ??
          head.operator?.avatar ??
          null,
        owned,
        total: list.length,
        percent: progress.percent,
        latestUnlockedAt,
      };
    });
    if (activeSort === 'rarity-desc') {
      return items.sort(
        (a, b) => (b.rarity ?? -1) - (a.rarity ?? -1) || compareZh(a.name, b.name),
      );
    }
    if (activeSort === 'rarity-asc') {
      return items.sort(
        (a, b) => (a.rarity ?? 99) - (b.rarity ?? 99) || compareZh(a.name, b.name),
      );
    }
    if (activeSort === 'progress-desc') {
      return items.sort(
        (a, b) => b.percent - a.percent || b.owned - a.owned || compareZh(a.name, b.name),
      );
    }
    if (activeSort === 'progress-asc') {
      return items.sort(
        (a, b) => a.percent - b.percent || a.owned - b.owned || compareZh(a.name, b.name),
      );
    }
    if (activeSort === 'count-desc') {
      return items.sort(
        (a, b) => b.total - a.total || b.owned - a.owned || compareZh(a.name, b.name),
      );
    }
    if (activeSort === 'recent') {
      return items.sort(
        (a, b) =>
          (b.latestUnlockedAt || '').localeCompare(a.latestUnlockedAt || '') ||
          compareZh(a.name, b.name),
      );
    }
    return items.sort((a, b) => compareZh(a.name, b.name));
  }, [filtered, view, activeSort, operatorPortraitSrc]);

  const variantGroups = useMemo(() => {
    const needFlat = view === 'variant' || filters.seriesId === UNKNOWN_SERIES_ID;
    if (!needFlat) return [];
    const map = new Map<string, Row[]>();
    for (const r of filtered) {
      const list = map.get(r.pass.variantType);
      if (list) list.push(r);
      else map.set(r.pass.variantType, [r]);
    }
    const compareRow = (a: Row, b: Row): number => {
      if (activeSort === 'rarity-desc') {
        return (
          (b.operator?.rarity ?? -1) - (a.operator?.rarity ?? -1) ||
          compareZh(a.operator?.name ?? '', b.operator?.name ?? '')
        );
      }
      if (activeSort === 'rarity-asc') {
        return (
          (a.operator?.rarity ?? 99) - (b.operator?.rarity ?? 99) ||
          compareZh(a.operator?.name ?? '', b.operator?.name ?? '')
        );
      }
      if (activeSort === 'progress-desc') {
        const diff = Number(copiesOf(b.status) > 0) - Number(copiesOf(a.status) > 0);
        return diff || (a.series?.order ?? 9999) - (b.series?.order ?? 9999);
      }
      if (activeSort === 'progress-asc') {
        const diff = Number(copiesOf(a.status) > 0) - Number(copiesOf(b.status) > 0);
        return diff || (a.series?.order ?? 9999) - (b.series?.order ?? 9999);
      }
      if (activeSort === 'count-desc') {
        return (
          copiesOf(b.status) - copiesOf(a.status) ||
          (a.series?.order ?? 9999) - (b.series?.order ?? 9999)
        );
      }
      if (activeSort === 'recent') {
        const ta = copiesOf(a.status) > 0 ? (a.status.unlockedAt ?? '') : '';
        const tb = copiesOf(b.status) > 0 ? (b.status.unlockedAt ?? '') : '';
        return tb.localeCompare(ta) || (a.series?.order ?? 9999) - (b.series?.order ?? 9999);
      }
      if (activeSort === 'name-asc') {
        return compareZh(a.operator?.name ?? '', b.operator?.name ?? '');
      }
      return (
        (a.series?.order ?? 9999) - (b.series?.order ?? 9999) ||
        a.pass.number.localeCompare(b.pass.number)
      );
    };

    return [...map.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([type, list]) => {
        const sorted = activeSort === 'default' ? list : [...list].sort(compareRow);
        const owned = sorted.reduce((n, r) => n + (copiesOf(r.status) > 0 ? 1 : 0), 0);
        return {
          type,
          label: sorted[0].pass.variantLabel || labelOf(variantLabels, type),
          list: sorted,
          owned,
        };
      });
  }, [filtered, view, filters.seriesId, activeSort]);

  // 干员列表 / 头像平铺滚到底部自动分批加载，避免首屏挂载 443 张节点
  const shownOperators = useMemo(
    () => operatorGroups.slice(0, opLimit),
    [operatorGroups, opLimit],
  );
  const hasMoreOperators = shownOperators.length < operatorGroups.length;

  useEffect(() => {
    if ((view !== 'operator' && view !== 'avatar') || !hasMoreOperators) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        startTransition(() => {
          setOpLimit((v) => v + OPERATOR_PAGE);
        });
      },
      { rootMargin: '320px' },
    );
    io.observe(node);
    return () => io.disconnect();
  }, [view, hasMoreOperators, opLimit]);

  const unassigned = useMemo(
    () => (view === 'series' ? filtered.filter((r) => !r.pass.seriesId) : []),
    [filtered, view],
  );

  const flatGrid = (
    <div className="space-y-4">
      {variantGroups.map((group) => (
        <VariantGroupSection
          key={group.type}
          type={group.type}
          label={group.label}
          list={group.list}
          owned={group.owned}
          limit={variantLimits[group.type] ?? VARIANT_INITIAL}
          onMore={loadMoreVariant}
          onAll={loadAllVariant}
          onCollapse={collapseVariant}
          onOpen={setPicked}
        />
      ))}
    </div>
  );

  return (
    <div className="space-y-3">
      <SectionHeader
        title="图鉴"
        en="PASS ARCHIVE"
        hint={`当前筛选 ${progress.owned}/${progress.total} 已收集 · 全图鉴共 ${rows.length} 张`}
      />

      <div className="space-y-1.5">
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          {VIEWS.map((v) => (
            <Chip
              key={v.key}
              active={view === v.key}
              onClick={() => startTransition(() => setView(v.key))}
            >
              {v.label}
            </Chip>
          ))}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          <span className="ak-label shrink-0 pr-0.5">SORT</span>
          {sortOptions.map((opt) => (
            <Chip
              key={opt.key}
              active={activeSort === opt.key}
              onClick={() => startTransition(() => setSort(opt.key))}
            >
              {opt.label}
            </Chip>
          ))}
        </div>
      </div>

      <FilterBar rows={rows} matched={filtered.length} />

      {filtered.length === 0 ? (
        <EmptyState
          title="没有匹配的通行证"
          hint="试着放宽筛选条件，或在设置中导入更多数据。"
        />
      ) : view === 'series' ? (
        filters.seriesId === UNKNOWN_SERIES_ID ? flatGrid : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {seriesRender.map(({ item, parent, nested }) => (
              <Fragment key={item.id}>
                {parent && <ParentHeader {...parent} />}
                <SeriesGroupCard
                  {...item}
                  nested={nested}
                  boxed={seriesBox.get(item.id)?.boxed ?? false}
                  onBox={seriesBox.has(item.id) ? boxSeries : undefined}
                />
              </Fragment>
            ))}
            {unassigned.length > 0 && (
              <SeriesGroupCard
                id={null}
                code="期数待核实"
                name={`${unassigned.length} 张未归类通行证`}
                typeKey="other"
                progress={toProgress(
                  unassigned.length,
                  unassigned.filter((r) => copiesOf(r.status) > 0).length,
                )}
                cover={unassigned[0]}
                onSelect={selectUnassigned}
              />
            )}
          </div>
        )
      ) : view === 'operator' ? (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {shownOperators.map((group) => (
              <OperatorCard key={group.operatorId} group={group} />
            ))}
          </div>
          {hasMoreOperators && (
            <div ref={sentinelRef} className="pt-1">
              <button
                type="button"
                className="btn-ghost w-full"
                onClick={() => startTransition(() => setOpLimit((v) => v + OPERATOR_PAGE))}
              >
                加载更多干员（已显示 {shownOperators.length}/{operatorGroups.length}）
              </button>
            </div>
          )}
        </>
      ) : view === 'avatar' ? (
        <>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
            {shownOperators.map((group) => (
              <AvatarTile key={group.operatorId} group={group} />
            ))}
          </div>
          {hasMoreOperators && (
            <div ref={sentinelRef} className="pt-1">
              <button
                type="button"
                className="btn-ghost w-full"
                onClick={() => startTransition(() => setOpLimit((v) => v + OPERATOR_PAGE))}
              >
                加载更多干员头像（已显示 {shownOperators.length}/{operatorGroups.length}）
              </button>
            </div>
          )}
        </>
      ) : flatGrid}

      <PassSheet row={picked} onClose={closePicked} />
    </div>
  );
}
