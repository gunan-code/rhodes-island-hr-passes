import type { Series } from '@/types';
import { seriesSource } from './passSource.ts';

/**
 * 系列目录：完全由 passSource 推导。
 * 新增系列只要往 passSource 里加一条（或通过设置页导入），核心代码不需要改动。
 */
export const series: Series[] = seriesSource
  .map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    type: s.type,
    order: s.order,
    description: s.description,
    releaseDate: null,
    parentId: s.parentId ?? null,
    variantTypes: s.operatorVariants
      ? [...new Set(Object.values(s.operatorVariants).flat())]
      : s.variant
        ? [s.variant]
        : ['elite1', 'elite2'],
  }))
  .sort((a, b) => a.order - b.order);

export const seriesById = new Map(series.map((s) => [s.id, s]));
