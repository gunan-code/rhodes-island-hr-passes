#!/usr/bin/env node
/**
 * 把可疑裁切拼成一张带标注的复核大图，便于逐张人工确认。
 *
 *   node scripts/review-sheet.mjs                 取 crop-report.json 里的可疑项
 *   node scripts/review-sheet.mjs n20_01 n05_02   指定条目
 * 输出：系统临时目录中的 review-sheet.png（或 --out= 指定）
 */
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** 识别报告与解析结果在源码素材目录 */
const SRC = join(ROOT, 'assets-src', 'passes');
/** 缩略图在打包目录 */
const THUMBS = join(ROOT, 'public', 'assets', 'passes', 'thumbs');

const args = process.argv.slice(2);
const outFlag = args.find((a) => a.startsWith('--out='));
const SCALE = Number(args.find((a) => a.startsWith('--scale='))?.split('=')[1] ?? 1);
const OUT = outFlag
  ? outFlag.split('=')[1]
  : join(tmpdir(), 'review-sheet.png');
const ids = args.filter((a) => !a.startsWith('--'));

const report = JSON.parse(await readFile(join(SRC, 'crop-report.json'), 'utf8'));
const { tasks } = JSON.parse(await readFile(join(SRC, 'resolved.json'), 'utf8'));
const meta = new Map(tasks.map((t) => [(t.file ?? `${t.passId}.png`).replace(/\.png$/, ''), t]));

const list = ids.length
  ? report.filter((r) => ids.includes(r.passId))
  : report.filter((r) => !r.overridden && (!r.faceFound || r.axisPrior < 0.5));

if (!list.length) {
  console.log('没有需要复核的条目');
  process.exit(0);
}

const CW = Math.round(120 * SCALE);
const CH = Math.round(245 * SCALE);
const LH = 48;
const COLS = Math.min(7, Math.max(3, Math.ceil(Math.sqrt(list.length * 1.6))));
const rows = Math.ceil(list.length / COLS);
const width = CW * COLS;
const height = (CH + LH) * rows;

const esc = (s) => String(s).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));

const comps = [];
for (const [i, item] of list.entries()) {
  const col = i % COLS;
  const row = Math.floor(i / COLS);
  const x = col * CW;
  const y = row * (CH + LH);
  const info = meta.get(item.passId);
  try {
    comps.push({
      input: await sharp(join(THUMBS, `${item.passId}.webp`)).resize(CW, CH, { fit: 'fill' }).png().toBuffer(),
      left: x,
      top: y,
    });
  } catch {
    continue;
  }
  const label =
    `<text x="4" y="16" fill="#f0f3fa" font-size="14" font-family="sans-serif">${i + 1}. ${esc(item.passId)} ${esc(info?.operator ?? '?')}</text>` +
    `<text x="4" y="32" fill="#9fb0c8" font-size="13" font-family="sans-serif">${esc(item.variant === 'elite1' ? '精一' : '精二')} 脸:${item.faceFound ? 'Y' : 'N'} 轴:${item.axisPrior} 头高:${item.headRatio}</text>`;
  comps.push({
    input: Buffer.from(
      `<svg width="${CW}" height="${LH}"><rect width="100%" height="100%" fill="#151a23"/>${label}</svg>`,
    ),
    left: x,
    top: y + CH,
  });
}

await sharp({ create: { width, height, channels: 3, background: '#0c0f14' } })
  .composite(comps)
  .png()
  .toFile(OUT);

console.log(`复核图：${OUT}`);
console.log(`${list.length} 张，${COLS} 列 × ${rows} 行，${width}x${height}`);
