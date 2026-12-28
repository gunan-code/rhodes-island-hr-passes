import type {
  Catalog,
  Filters,
  Operator,
  Pass,
  PassOverride,
  PassStatus,
  Series,
} from '@/types';
import { UNKNOWN_SERIES_ID } from '@/types';

export type StatusMap = Record<string, PassStatus>;

export const EMPTY_STATUS: PassStatus = {
  unlocked: false,
  count: 0,
  favorite: false,
  unlockedAt: null,
  note: '',
};

export const statusOf = (map: StatusMap, id: string): PassStatus => map[id] ?? EMPTY_STATUS;

/** 兼容旧缓存：没有 count 字段时按 unlocked 推算 */
export const copiesOf = (status: PassStatus): number =>
  status.count ?? (status.unlocked ? 1 : 0);

/** 用户手动填的路径优先于目录里的路径（null 表示用户明确清空） */
export const effectiveImage = (row: Row): string | null =>
  row.status.image === undefined ? row.pass.image : row.status.image;

export interface Progress {
  total: number;
  owned: number;
  percent: number;
}

export const toProgress = (total: number, owned: number): Progress => ({
  total,
  owned,
  percent: total === 0 ? 0 : Math.round((owned / total) * 1000) / 10,
});

export interface Row {
  pass: Pass;
  operator: Operator | null;
  series: Series | null;
  status: PassStatus;
}

/** 把通行证与干员/系列/用户态拼成一行，供列表与统计共用 */
export function buildRows(
  catalog: Catalog,
  statuses: StatusMap,
  overrides: Record<string, PassOverride> = {},
): Row[] {
  const opIndex = new Map(catalog.operators.map((o) => [o.id, o]));
  const seriesIndex = new Map(catalog.series.map((s) => [s.id, s]));
  return catalog.passes.map((base) => {
    const pass: Pass = { ...base, ...overrides[base.id] };
    return {
      pass,
      operator: opIndex.get(pass.operatorId) ?? null,
      series: pass.seriesId ? (seriesIndex.get(pass.seriesId) ?? null) : null,
      status: statusOf(statuses, pass.id),
    };
  });
}

export const overall = (rows: Row[]): Progress =>
  toProgress(rows.length, rows.filter((r) => copiesOf(r.status) > 0).length);

/** 持有总份数（与"收集了多少种"分开统计） */
export const totalCopies = (rows: Row[]): number =>
  rows.reduce((sum, r) => sum + copiesOf(r.status), 0);

/** 按任意维度聚合进度 */
export function progressBy(
  rows: Row[],
  keyOf: (r: Row) => string | null,
): { key: string; progress: Progress }[] {
  const acc = new Map<string, { total: number; owned: number }>();
  for (const r of rows) {
    const key = keyOf(r);
    if (key === null) continue;
    const cur = acc.get(key) ?? { total: 0, owned: 0 };
    cur.total += 1;
    if (copiesOf(r.status) > 0) cur.owned += 1;
    acc.set(key, cur);
  }
  return [...acc].map(([key, v]) => ({ key, progress: toProgress(v.total, v.owned) }));
}

export const bySeriesId = (rows: Row[]) => progressBy(rows, (r) => r.pass.seriesId);
export const bySeriesType = (rows: Row[]) =>
  progressBy(rows, (r) => r.series?.type ?? null);
export const byVariant = (rows: Row[]) => progressBy(rows, (r) => r.pass.variantType);
export const byOperator = (rows: Row[]) => progressBy(rows, (r) => r.pass.operatorId);

export function recentUnlocked(rows: Row[], limit = 8): Row[] {
  return rows
    .filter((r) => copiesOf(r.status) > 0 && r.status.unlockedAt)
    .sort((a, b) => (a.status.unlockedAt! < b.status.unlockedAt! ? 1 : -1))
    .slice(0, limit);
}

export function pickLocked(rows: Row[], rnd = Math.random): Row | null {
  const pool = rows.filter((r) => !(copiesOf(r.status) > 0));
  if (!pool.length) return null;
  return pool[Math.floor(rnd() * pool.length)] ?? null;
}

/** 筛选项全部从数据推导 */
export interface Facets {
  seriesTypes: string[];
  series: { id: string; code: string; name: string }[];
  rarities: number[];
  classNames: string[];
  factions: string[];
  variantTypes: string[];
}

export function collectFacets(rows: Row[]): Facets {
  const uniq = <T>(arr: T[]) => [...new Set(arr)];
  return {
    seriesTypes: uniq(rows.map((r) => r.series?.type).filter(Boolean) as string[]).sort(),
    series: [
      ...uniq(rows.map((r) => r.series).filter(Boolean) as Series[])
        .sort((a, b) => a.order - b.order)
        .map((s) => ({ id: s.id, code: s.code, name: s.name })),
      ...(rows.some((r) => !r.pass.seriesId)
        ? [{ id: UNKNOWN_SERIES_ID, code: '期数待核实', name: '未归类通行证' }]
        : []),
    ],
    rarities: uniq(rows.map((r) => r.operator?.rarity).filter(Boolean) as number[]).sort(
      (a, b) => a - b,
    ),
    classNames: uniq(rows.map((r) => r.operator?.className).filter(Boolean) as string[]).sort(),
    factions: uniq(rows.map((r) => r.operator?.faction).filter(Boolean) as string[]).sort(),
    variantTypes: uniq(rows.map((r) => r.pass.variantType)).sort(),
  };
}

export function applyFilters(rows: Row[], f: Filters): Row[] {
  const kw = f.keyword.trim().toLowerCase();
  return rows.filter((r) => {
    const collected = copiesOf(r.status) > 0;
    if (f.status === 'unlocked' && !collected) return false;
    if (f.status === 'locked' && collected) return false;
    if (f.favoriteOnly && !r.status.favorite) return false;
    if (f.seriesType && r.series?.type !== f.seriesType) return false;
    if (f.seriesId && (r.pass.seriesId ?? UNKNOWN_SERIES_ID) !== f.seriesId) return false;
    if (f.variantType && r.pass.variantType !== f.variantType) return false;
    if (f.rarity !== null && r.operator?.rarity !== f.rarity) return false;
    if (f.className && r.operator?.className !== f.className) return false;
    if (f.faction && r.operator?.faction !== f.faction) return false;
    if (kw) {
      const hay = [
        r.operator?.name,
        r.operator?.id,
        r.series?.name,
        r.series?.code,
        r.pass.variantLabel,
        r.pass.number,
        r.status.note,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
}

export const countActiveFilters = (f: Filters) =>
  Object.entries(f).filter(([k, v]) => {
    if (k === 'status') return v !== 'all';
    if (k === 'favoriteOnly') return Boolean(v);
    if (k === 'keyword') return String(v).trim().length > 0;
    return v !== null;
  }).length;
