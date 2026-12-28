#!/usr/bin/env node
/**
 * 读 crop-report.json，按「人物在卡片里的位置」把裁切筛成分档清单，
 * 用来决定哪些条目值得肉眼看，而不是整批硬看。
 *
 *   node scripts/crop-audit.mjs                 审全部
 *   node scripts/crop-audit.mjs n01_06 n07_02   只审指定条目
 */
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'assets-src', 'passes');
const only = process.argv.slice(2);

const report = JSON.parse(await readFile(join(SRC, 'crop-report.json'), 'utf8'));
const { tasks } = JSON.parse(await readFile(join(SRC, 'resolved.json'), 'utf8'));
const meta = new Map(tasks.map((t) => [(t.file ?? `${t.passId}.png`).replace(/\.png$/, ''), t]));

// 精一只框上半身，头应当落在卡片上部约 1/5，顶到边就是切头；
// 精二要全身贴边留白少，头本来就在卡片最上方，所以不设下限、头也允许偏小。
const BAND = {
  elite1: { x: [0.32, 0.68], y: [0.04, 0.3], h: [0.07, 0.28] },
  elite2: { x: [0.32, 0.68], y: [-1, 0.26], h: [0.025, 0.24] },
};

// 只看例外表里的条目（本轮批量调整的范围），自动项暂不纳入
const ids = only.length
  ? only
  : Object.keys(JSON.parse(await readFile(join(ROOT, 'scripts', 'crop-overrides.json'), 'utf8'))).filter((k) => k !== '_说明');
const rows = report.filter((r) => ids.includes(r.passId) && BAND[r.variant]);
const bad = [];
for (const r of rows) {
  const b = BAND[r.variant];
  const tags = [];
  if (r.cardHeadX < b.x[0]) tags.push(`偏左${r.cardHeadX}`);
  if (r.cardHeadX > b.x[1]) tags.push(`偏右${r.cardHeadX}`);
  if (r.cardHeadY < b.y[0]) tags.push(`顶到边${r.cardHeadY}`);
  if (r.cardHeadY > b.y[1]) tags.push(`偏低${r.cardHeadY}`);
  if (r.cardHeadH > b.h[1]) tags.push(`太特写${r.cardHeadH}`);
  if (r.cardHeadH < b.h[0]) tags.push(`太小${r.cardHeadH}`);
  if (r.variant === 'elite2' && r.cardBottom - r.feetRatio > 0.15) tags.push(`底部空${(r.cardBottom - r.feetRatio).toFixed(2)}`);
  if (tags.length) bad.push({ r, tags });
}

const name = (r) => `${r.passId}·${meta.get(r.passId)?.operator ?? '?'}${r.variant === 'elite2' ? '二' : '一'}`;
console.log(`审 ${rows.length} 条，异常 ${bad.length} 条`);
for (const { r, tags } of bad) {
  console.log(`${name(r)}${r.overridden ? ' [例外表]' : ' [自动]'}  ${tags.join(' ')}`);
}
if (bad.length) {
  console.log('\n重生成：' + bad.map((x) => x.r.passId).join(','));
  console.log('看片：node scripts/review-sheet.mjs ' + bad.map((x) => x.r.passId).join(' ') + ' --scale=1.6');
}
