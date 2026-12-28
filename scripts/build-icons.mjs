#!/usr/bin/env node
/**
 * 生成启动图标：以仓库根目录的 tantou.jpg 为源稿，用 sharp 铺出全部 mipmap 密度。
 * 用法：node scripts/build-icons.mjs
 * 产出 legacy 方图 / 圆图 / 自适应前景图（前景整幅铺满，由启动器遮罩裁形状）。
 */
import sharp from 'sharp';
import { existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RES = join(ROOT, 'android', 'app', 'src', 'main', 'res');
const SOURCE = join(ROOT, 'tantou.jpg');

if (!existsSync(SOURCE)) {
  console.error(`找不到图标源稿：${SOURCE}`);
  process.exit(1);
}

const circleMask = (size) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`,
  );

const DENSITIES = [
  { dir: 'mdpi', scale: 1 },
  { dir: 'hdpi', scale: 1.5 },
  { dir: 'xhdpi', scale: 2 },
  { dir: 'xxhdpi', scale: 3 },
  { dir: 'xxxhdpi', scale: 4 },
];

// 源稿已是方形；fit: cover 兜住以后换成非方形图的情况
const square = (size) => sharp(SOURCE).resize(size, size, { fit: 'cover', position: 'centre' });

for (const { dir, scale } of DENSITIES) {
  const launcher = Math.round(48 * scale);
  const foreground = Math.round(108 * scale);

  await square(launcher)
    .png()
    .toFile(join(RES, `mipmap-${dir}`, 'ic_launcher.png'));

  await square(launcher)
    .composite([{ input: circleMask(launcher), blend: 'dest-in' }])
    .png()
    .toFile(join(RES, `mipmap-${dir}`, 'ic_launcher_round.png'));

  await square(foreground)
    .png()
    .toFile(join(RES, `mipmap-${dir}`, 'ic_launcher_foreground.png'));

  console.log(`mipmap-${dir}: launcher ${launcher}px, foreground ${foreground}px`);
}

console.log('图标生成完成（源稿 tantou.jpg）。');
