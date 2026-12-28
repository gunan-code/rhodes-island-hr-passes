#!/usr/bin/env node
/**
 * 由 assets-src/passes/resolved.json 生成 src/data/artMap.ts，
 * 把「已按 PRTS 文件名规则核对过」的立绘路径固化进目录数据。
 * 这样 APK 首次安装即可显示图片，不必在手机上再导入一次 JSON。
 *
 *   node scripts/gen-art-map.mjs
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyIdMap } from '../src/data/legacyIdMap.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const resolvedPath = join(ROOT, 'assets-src', 'passes', 'resolved.json');

const { tasks, unmatched = [] } = JSON.parse(await readFile(resolvedPath, 'utf8'));

const lines = tasks.map((t) => `  ${JSON.stringify(legacyIdMap[t.passId] ?? t.passId)}: ${JSON.stringify(`/assets/passes/${t.file ?? `${t.passId}.png`}`)},`);

const file = `/**
 * 通行证 → 本地素材路径。由 scripts/gen-art-map.mjs 依据
 * assets-src/passes/resolved.json 生成，对应关系来自
 * PRTS 文件命名（立绘_干员名_1.png = 精一，_2.png = 精二），
 * 未匹配到的条目不会出现在这里，image 保持 null。
 * 生成时间：${new Date().toISOString().slice(0, 10)}，共 ${tasks.length} 条。
 */
export const artMap: Record<string, string> = {
${lines.join('\n')}
};

/** 名单里查不到对应立绘文件的干员/款式，界面按「暂无立绘」处理 */
export const artUnmatched: string[] = ${JSON.stringify(unmatched)};
`;

await writeFile(join(ROOT, 'src', 'data', 'artMap.ts'), file, 'utf8');
console.log(`已生成 src/data/artMap.ts：${tasks.length} 条映射，${unmatched.length} 条未匹配。`);
