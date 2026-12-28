import type { Catalog } from '@/types';
import { operators } from './operators.ts';
import { series } from './series.ts';
import { passes } from './passes.ts';

/**
 * 目录数据。系列与出场干员取自 B 站《官谷通行证全收集汇总》（2026-02-12 版），
 * 星级/职业/阵营取自 BWIKI《干员数据表》。
 * 原文未标注每位干员的精一/精二归属，1-3 星款式以「款式待确认」记录，
 * 可在通行证详情里用款式下拉框逐条修正。
 */
export const demoCatalog: Catalog = { series, operators, passes };

/** 目录版本：目录数据结构调整后让旧的本地缓存自动失效 */
export const CATALOG_VERSION = 3;

/** 资料不完整的条目，用于页面提示与自检 */
export const unresolvedOperators = operators.filter((o) => o.rarity === null).map((o) => o.name);
/** 没有名单的系列。年度汇总系列本身不出通行证，不算「无名单」 */
export const emptySeries = series.filter(
  (s) => !passes.some((p) => p.seriesId === s.id) && !series.some((c) => c.parentId === s.id),
);
