import type { Operator } from '@/types';
import { findOperatorMeta } from './operatorIndex.ts';
import { seriesSource } from './passSource.ts';

const usedNames: string[] = [];
for (const s of seriesSource) {
  for (const raw of s.operators) {
    const resolved = findOperatorMeta(raw)?.name ?? raw;
    if (!usedNames.includes(resolved)) usedNames.push(resolved);
  }
}

/**
 * 干员目录：出现在通行证名单里的干员集合。
 * 星级/职业/阵营来自 operatorIndex（BWIKI 干员数据表）；
 * 查不到的记为 null，界面显示「资料待核实」，不做猜测填充。
 */
export const operators: Operator[] = usedNames.map((name) => {
  const meta = findOperatorMeta(name);
  return {
    id: name,
    name,
    rarity: meta?.rarity ?? null,
    className: meta?.className ?? null,
    faction: meta?.faction ?? null,
    avatar: null,
  };
});

export const operatorIds = new Set(operators.map((o) => o.id));
