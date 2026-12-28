#!/usr/bin/env node
/**
 * 打包 APK 前清理 dist：
 *   1. 删掉开发工具页 review.html（只给本地审图用，不进 APK）；
 *   2. 兜底删掉 dist/assets/passes 根目录的原始 PNG——原图约定只放 assets-src/，
 *      万一有人把 PNG 放回 public/，这里拦住，避免 APK 膨胀到 2GB；
 *   3. 体积防呆：dist 超过阈值直接失败，逼开发者检查素材目录。
 * --lite：无图版，整个 dist/assets/passes 不进包（素材由用户在应用内自行上传）。
 * 原图完整保留在 assets-src/passes/，压缩图（thumbs/art）才会进有图版的包。
 */
import { readdir, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const PASSES = join(DIST, 'assets', 'passes');
const LITE = process.argv.includes('--lite');
/** dist 体积上限：有图版 thumbs + art + avatars 正常约 130~150MB，留一倍余量；无图版只有代码约 0.5MB */
const DIST_LIMIT = (LITE ? 5 : 320) * 1024 * 1024;

const dirSize = async (dir) => {
  let total = 0;
  try {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      total += entry.isDirectory() ? await dirSize(p) : (await stat(p)).size;
    }
  } catch {
    return 0;
  }
  return total;
};

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;

try {
  await stat(DIST);
  if (!LITE) await stat(PASSES);
} catch {
  console.error(`找不到 ${LITE ? DIST : PASSES}，请先运行 pnpm build:${LITE ? 'lite' : 'full'}`);
  process.exit(1);
}

// 1. 开发工具页不进包
let removedDev = 0;
for (const file of ['review.html']) {
  try {
    await rm(join(DIST, file));
    removedDev += 1;
  } catch {
    /* 本来就不在 */
  }
}

// 2. 兜底清原始 PNG（正常应为 0）；无图版整个素材目录都不进包
let removedPng = 0;
if (LITE) {
  await rm(PASSES, { recursive: true, force: true });
  console.log('无图版：dist/assets/passes 已整体移除，素材由用户在应用内上传。');
} else {
  for (const file of await readdir(PASSES)) {
    if (!file.endsWith('.png')) continue;
    await rm(join(PASSES, file));
    removedPng += 1;
  }
  if (removedPng) {
    console.log(`注意：清掉 ${removedPng} 个原始 PNG。原图请放 assets-src/passes/，不要放回 public/。`);
  }
}

const thumbs = LITE ? 1 : await dirSize(join(PASSES, 'thumbs'));
const art = LITE ? 1 : await dirSize(join(PASSES, 'art'));
const avatars = LITE ? 0 : await dirSize(join(PASSES, 'avatars'));
if (!thumbs && !art) {
  console.error('没有压缩图（thumbs/art 为空），先运行 node scripts/build-thumbs.mjs');
  process.exit(1);
}

// 3. 体积防呆
const total = await dirSize(DIST);
console.log(
  LITE
    ? `dist 清理完成（无图版）：开发页 ${removedDev} 个；dist 共 ${mb(total)}。`
    : `dist 清理完成：开发页 ${removedDev} 个，残留原图 ${removedPng} 个；` +
        `随包素材 thumbs ${mb(thumbs)} + art ${mb(art)} + avatars ${mb(avatars)}，dist 共 ${mb(total)}。`,
);
if (total > DIST_LIMIT) {
  console.error(
    `dist 体积 ${mb(total)} 超过上限 ${mb(DIST_LIMIT)}，请检查是否有大文件误入 public/。`,
  );
  process.exit(1);
}
