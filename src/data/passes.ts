import type { Pass } from '@/types';
import { findOperatorMeta } from './operatorIndex.ts';
import { seriesSource, type SeriesSource } from './passSource.ts';
import { variantLabels } from './labels.ts';
import { artMap } from './artMap.ts';

/** 4-6 星有精一、精二两张卡；1-3 星只有一张，为精一立绘 */
const variantsFor = (s: SeriesSource, operatorName: string, rawName: string): string[] => {
  // 联动里个别角色只出一张（如虎狼丸），由数据逐人指定，不写进通用规则
  const fixed = s.operatorVariants?.[operatorName] ?? s.operatorVariants?.[rawName];
  if (fixed) return fixed;
  if (s.variant) return [s.variant];
  const rarity = findOperatorMeta(operatorName)?.rarity;
  if (rarity !== undefined && rarity <= 3) return ['elite1'];
  return ['elite1', 'elite2'];
};

function buildSeriesPasses(s: SeriesSource): Pass[] {
  const seen = new Set<string>();
  const out: Pass[] = [];
  for (const raw of s.operators) {
    const operatorId = findOperatorMeta(raw)?.name ?? raw;
    if (seen.has(operatorId)) continue;
    seen.add(operatorId);
    for (const variantType of variantsFor(s, operatorId, raw)) {
      const index = out.length + 1;
      const id = `${s.id}:${operatorId}:${variantType}`;
      const art = artMap[id] ?? null;
      out.push({
        id,
        seriesId: s.id,
        operatorId,
        variantType,
        variantLabel: variantLabels[variantType] ?? variantType,
        number: String(index).padStart(3, '0'),
        // 路径来自 scripts/gen-art-map.mjs：按 PRTS 文件名核对，匹配不到就是 null
        image: art,
        imageSource: art ? 'official' : 'none',
        imageVerified: Boolean(art),
      });
    }
  }
  return out;
}

export const passes: Pass[] = seriesSource.flatMap(buildSeriesPasses);

if (import.meta.env?.DEV) {
  const ids = new Set<string>();
  for (const pass of passes) {
    if (ids.has(pass.id)) throw new Error(`通行证 ID 重复：${pass.id}`);
    ids.add(pass.id);
  }
}
