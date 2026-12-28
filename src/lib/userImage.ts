/**
 * 用户自备图片的统一处理：选文件 -> 压到卡片够用的尺寸 -> 存储。
 * 网页/开发端直接存 data URL（图鉴路径字段本身就是字符串，零迁移成本）；
 * 原生端写成应用私有目录里的文件，存可访问的 URL——data URL 塞进 localStorage
 * 几百张就会撞上 WebView 的存储配额，文件则没有这个上限。
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';

/** 卡片实际显示宽度约 220px，详情 660px，留一倍余量压到 720 */
const MAX_WIDTH = 720;
const QUALITY = 0.85;

/** 选的图压成 webp data URL；读不动（HEIC 等）时原样返回 null 让调用方提示 */
export async function fileToDataUrl(file: File, maxWidth = MAX_WIDTH): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, maxWidth / bitmap.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/webp', QUALITY);
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}

const USER_ART_DIR = 'userart';
const RASTER_DATA = /^data:image\/(png|jpe?g|webp|gif|avif|bmp);base64,((?:[a-z\d+/]{4})*(?:[a-z\d+/]{2}==|[a-z\d+/]{3}=)?)$/i;
let sequence = 0;

export const isRasterDataUrl = (src: string): boolean => RASTER_DATA.test(src) && !src.endsWith(',');

/** 只提取本机 WebView 的 userart 文件名，绝不把外部路径直接交给 Filesystem。 */
export function userArtPathOf(src: string): string | null {
  let path: string;
  try { path = decodeURIComponent(src); } catch { return null; }
  if (/[\\\u0000-\u001f\u007f%?#]/.test(path)) return null;
  if (/^(?:https?|capacitor):\/\/localhost\//.test(path)) {
    if (typeof window === 'undefined') return null;
    const url = new URL(path);
    if (url.protocol !== window.location.protocol || url.host !== window.location.host) return null;
    path = url.pathname;
  }
  if (!path.startsWith('/_capacitor_file_/') ||
    path.split('/').slice(1).some((part) => !part || part === '.' || part === '..')) return null;
  const match = /^\/_capacitor_file_\/(?:[^/]+\/)+userart\/([^/]+\.(?:png|jpe?g|webp|gif|avif|bmp))$/i.exec(path);
  return match ? `${USER_ART_DIR}/${match[1]}` : null;
}

export async function readUserArt(src: string): Promise<string> {
  const path = userArtPathOf(src);
  if (!path) throw new Error('图片不在合法的私有 userart 路径中，无法备份。');
  if (!Capacitor.isNativePlatform()) throw new Error('旧备份仅含本机图片路径，请在原设备重新导出含图片的备份。');
  try {
    const { data } = await Filesystem.readFile({ path, directory: Directory.Data });
    const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
    const dataUrl = `data:image/${extension === 'jpg' ? 'jpeg' : extension};base64,${data}`;
    if (typeof data !== 'string' || !isRasterDataUrl(dataUrl)) throw new Error('invalid raster data');
    return dataUrl;
  } catch {
    throw new Error(`无法读取用户图片 ${path}；旧路径备份不能换机恢复，请在仍有原图的设备重新导出。`);
  }
}

/** 新文件名不使用外部 key，避免越界与同毫秒覆盖；已提交文件由 store 按引用回收。 */
export async function saveUserArt(key: string, dataUrl: string): Promise<string> {
  const match = RASTER_DATA.exec(dataUrl);
  if (!match || !match[2]) throw new Error('只允许 base64 栅格图片。');
  const nonce = globalThis.crypto?.randomUUID?.() ?? `${Math.random().toString(36).slice(2)}-${++sequence}`;
  const safeKey = key.replace(/[^a-z\d_-]/gi, '').slice(0, 40) || 'art';
  const path = `${USER_ART_DIR}/${safeKey}-${Date.now().toString(36)}-${nonce}.${match[1].toLowerCase()}`;
  try {
    const result = await Filesystem.writeFile({
      path, data: match[2], directory: Directory.Data, recursive: true,
    });
    return Capacitor.convertFileSrc(result.uri);
  } catch {
    // 插件可能先创建文件再报错，也须回收本次未提交的文件。
    try { await Filesystem.deleteFile({ path, directory: Directory.Data }); } catch { /* 无残留 */ }
    throw new Error('用户图片写入失败，请检查设备存储空间后重试。');
  }
}

/** 仅用于孤儿文件或未提交草稿；失败不影响已经提交的数据。 */
export async function deleteUserArt(src: string | null | undefined): Promise<void> {
  if (!src || !Capacitor.isNativePlatform()) return;
  const path = userArtPathOf(src);
  if (!path) return;
  try {
    await Filesystem.deleteFile({ path, directory: Directory.Data });
  } catch {
    /* 文件本来就不在就算了 */
  }
}

/**
 * 选图入库的统一出口：原生写文件返回文件地址，网页返回 data URL。
 * 返回 null 表示图片读不出来。
 */
export async function pickAndStoreImage(key: string, file: File): Promise<string | null> {
  const dataUrl = await fileToDataUrl(file);
  if (!dataUrl) return null;
  if (!Capacitor.isNativePlatform()) return dataUrl;
  return saveUserArt(key, dataUrl);
}
