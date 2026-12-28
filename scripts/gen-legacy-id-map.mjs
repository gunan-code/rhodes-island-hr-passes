import { writeFile, access } from 'node:fs/promises';
import { passes } from '../src/data/passes.ts';

const destination = new URL('../src/data/legacyIdMap.ts', import.meta.url);
try {
  await access(destination);
  throw new Error('旧 ID 映射已冻结，不可用后续目录覆盖。');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const legacyIdMap = {};
const seen = new Map();
for (const pass of passes) {
  if (!/^[a-z]+\d*[-\d]*_\d{2}$/.test(pass.id)) {
    throw new Error(`必须在修改通行证 ID 前生成映射：${pass.id}`);
  }
  const id = `${pass.seriesId}:${pass.operatorId}:${pass.variantType}`;
  if (seen.has(id)) {
    throw new Error(`稳定 ID 冲突：${JSON.stringify([seen.get(id), pass])}`);
  }
  seen.set(id, pass);
  legacyIdMap[pass.id] = id;
}
await writeFile(destination, `// 冻结于序号 ID 退役前，后续目录增补不能重新生成此表。\nexport const legacyIdMap: Record<string, string> = ${JSON.stringify(legacyIdMap, null, 2)};\n`);
console.log(`冻结 ${passes.length} 条旧 ID 映射；其中 ${passes.filter((pass) => pass.image).length} 张已有素材。`);
