/** 素材路径约定，与 scripts/build-thumbs.mjs 的输出目录对应 */
import { Capacitor } from '@capacitor/core';
import { IS_LITE } from '@/lib/flavor';

const BASE = '/assets/passes/';

/**
 * 原始 PNG 不进 APK（只在 assets-src/，见 scripts/prepare-mobile-dist.mjs），
 * 原生端把原图放进候选只会吃到一个必然 404：一次瞬时解码失败就会沿着
 * 「压缩图 -> 原图 404」一路降级成加载失败。网页/开发端原图存在，保留兜底。
 */
const INCLUDE_RAW = !Capacitor.isNativePlatform();

/** 打包目录之外的地址（用户上传的 data: / _capacitor_file_ 等）：原样使用，不推导压缩图 */
const isBundled = (src: string): boolean => src.startsWith(BASE);

const stemOf = (src: string): string | null => {
  if (!isBundled(src)) return null;
  const file = src.slice(BASE.length);
  if (file.includes('/') || !/\.(png|jpe?g|webp)$/i.test(file)) return null;
  return file.replace(/\.[^.]+$/, '');
};

export const thumbSrc = (src: string | null): string | null => {
  const stem = src ? stemOf(src) : null;
  return stem ? `${BASE}thumbs/${stem}.webp` : null;
};

export const detailSrc = (src: string | null): string | null => {
  const stem = src ? stemOf(src) : null;
  return stem ? `${BASE}art/${stem}.webp` : null;
};

export const avatarSrc = (src: string | null): string | null => {
  const stem = src ? stemOf(src) : null;
  return stem ? `${BASE}avatars/${stem}.webp` : null;
};

const bundledSources = (src: string, preferred: (string | null)[]): string[] => {
  // 无图版不打包任何素材，打包目录路径必然 404，直接按无素材处理（走文字卡），
  // 省得每张卡都白跑一轮 404 + 重试
  if (IS_LITE) return [];
  return [...preferred, ...(INCLUDE_RAW ? [src] : [])].filter((s): s is string => Boolean(s));
};

/** 列表卡片：先缩略图；网页端缺失时再退回原图 */
export const listSources = (src: string | null): string[] => {
  if (!src) return [];
  if (!isBundled(src)) return [src];
  return bundledSources(src, [thumbSrc(src)]);
};

/** 详情弹窗：先详情尺寸，再缩略图；网页端最后才退原图 */
export const detailSources = (src: string | null): string[] => {
  if (!src) return [];
  if (!isBundled(src)) return [src];
  return bundledSources(src, [detailSrc(src), thumbSrc(src)]);
};

/** 正方形大头头像：先头像裁切图，缺失时退缩略图；网页端最后才退原图 */
export const avatarSources = (src: string | null): string[] => {
  if (!src) return [];
  if (!isBundled(src)) return [src];
  return bundledSources(src, [avatarSrc(src), thumbSrc(src)]);
};
