import { useMemo, useRef } from 'react';
import { useStore } from '@/store/useStore';
import { EMPTY_STATUS, type Row } from '@/lib/stats';
import type { Pass, PassOverride } from '@/types';

/**
 * 目录 + 用户修正 + 用户态拼合成行数据。
 * 按 pass.id 复用未变更的 Row 对象引用，单张卡片收藏/解锁时只更新那 1 条，
 * 避免全量 989 条引用变化击穿 PassCard / PickerCell 的 React.memo。
 */
export function useRows(): Row[] {
  const catalog = useStore((s) => s.catalog);
  const statuses = useStore((s) => s.statuses);
  const overrides = useStore((s) => s.overrides);
  const cacheRef = useRef<
    Map<string, { base: Pass; override: PassOverride | undefined; row: Row }>
  >(new Map());

  const indexes = useMemo(
    () => ({
      opIndex: new Map(catalog.operators.map((o) => [o.id, o])),
      seriesIndex: new Map(catalog.series.map((s) => [s.id, s])),
    }),
    [catalog],
  );

  return useMemo(() => {
    const prev = cacheRef.current;
    const nextCache = new Map<string, { base: Pass; override: PassOverride | undefined; row: Row }>();
    const rows: Row[] = new Array(catalog.passes.length);

    for (let i = 0; i < catalog.passes.length; i += 1) {
      const base = catalog.passes[i];
      const override = overrides[base.id];
      const status = statuses[base.id] ?? EMPTY_STATUS;
      const hit = prev.get(base.id);
      if (hit && hit.base === base && hit.override === override) {
        const operator = indexes.opIndex.get(hit.row.pass.operatorId) ?? null;
        const series = hit.row.pass.seriesId
          ? (indexes.seriesIndex.get(hit.row.pass.seriesId) ?? null)
          : null;
        if (
          hit.row.status === status &&
          hit.row.operator === operator &&
          hit.row.series === series
        ) {
          rows[i] = hit.row;
          nextCache.set(base.id, hit);
          continue;
        }
        const row: Row = { pass: hit.row.pass, operator, series, status };
        rows[i] = row;
        nextCache.set(base.id, { base, override, row });
        continue;
      }
      const pass: Pass = override ? { ...base, ...override } : base;
      const row: Row = {
        pass,
        operator: indexes.opIndex.get(pass.operatorId) ?? null,
        series: pass.seriesId ? (indexes.seriesIndex.get(pass.seriesId) ?? null) : null,
        status,
      };
      rows[i] = row;
      nextCache.set(base.id, { base, override, row });
    }

    cacheRef.current = nextCache;
    return rows;
  }, [catalog.passes, indexes, statuses, overrides]);
}
