import type {
  CustomItem, CustomPage, Operator, Pass, PassOverride, PassStatus, Series, Settings,
  ShelfCard, Snapshot, ThemeMode, ViewMode,
} from '@/types';
import { DEFAULT_SETTINGS } from '@/types';
import { legacyIdMap } from '@/data/legacyIdMap';
import { isRasterDataUrl, userArtPathOf } from './userImage';

const own = (value: object, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key);

export const isPlainRecord = (value: unknown): value is Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

// 不仅拦 __proto__，也拦 toString 等继承键：这些键还会被普通对象索引、徽标映射使用。
const safeKey = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 &&
  !/[\u0000-\u001f\u007f]/.test(value) && value !== 'prototype' && !own(Object.prototype, value);

const normalizeOperatorId = (id: string): string => id === 'Mechanist' ? '机械师' : id;
const normalizePassAlias = (id: string): string =>
  id === 'wl1:Mechanist:whitelist' ? 'wl1:机械师:whitelist' : id;

export const remapLegacyPassId = (id: string): string => normalizePassAlias(
  !id.startsWith('u') && /^[a-z]+\d*[-\d]*_\d{2}$/.test(id) && own(legacyIdMap, id)
    ? legacyIdMap[id] : id,
);

/** 同一张卡的别名不是新增份数；保留较大计数、收藏与不重复的备注。 */
export function mergeAliasStatuses(older: PassStatus, canonical: PassStatus): PassStatus {
  const count = Math.max(older.count, canonical.count);
  const dates = [older.unlockedAt, canonical.unlockedAt].filter((v): v is string => Boolean(v));
  return {
    ...older, ...canonical, count, unlocked: count > 0,
    favorite: older.favorite || canonical.favorite,
    note: [...new Set([canonical.note, older.note].flatMap((note) => note.split('\n')).filter(Boolean))].join('\n'),
    unlockedAt: count > 0 ? dates.sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null : null,
    ...((canonical.image ?? older.image) === undefined ? {} : { image: canonical.image ?? older.image }),
  };
}

/** 只允许打包素材、栅格 data URL，以及当前本机 WebView 的私有文件；不探测/请求任何 URL。 */
export function sanitizeImage(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  // SVG 可携带外部资源，不接受 SVG data URL；不接受 blob、远程 URL 或任意协议。
  if (isRasterDataUrl(value)) return value;
  let path: string;
  try {
    path = decodeURIComponent(value);
  } catch {
    return null;
  }
  if (/[\\\u0000-\u001f\u007f%?#]/.test(path)) return null;
  if (/^(?:https?|capacitor):\/\/localhost\//.test(path)) {
    if (typeof window === 'undefined') return null;
    const url = new URL(path);
    // 同名 localhost 在普通网页上不能被当作本机图片服务；仅使用当前容器的同源地址。
    if (url.protocol !== window.location.protocol || url.host !== window.location.host) return null;
    path = url.pathname;
  }
  if (!path.startsWith('/') || path.split('/').slice(1).some((p) => !p || p === '.' || p === '..')) {
    return null;
  }
  if (path.startsWith('/assets/') && /\.(?:png|jpe?g|webp|gif|avif|bmp|ico)$/i.test(path)) {
    return path;
  }
  if (
    typeof window !== 'undefined' && window.location.hostname === 'localhost' &&
    /^(?:https?|capacitor):$/.test(window.location.protocol) &&
    userArtPathOf(path) !== null
  ) {
    return path;
  }
  return null;
}

export type SnapshotGuardResult =
  | { ok: true; snapshot: Snapshot; dropped: number }
  | { ok: false; message: string; dropped: number };

// 缺省值和旧结构转换不计入丢弃数，显式非法字段或重复条目才计数。
export function sanitizeSnapshot(
  raw: unknown,
  { remapLegacyIds = true }: { remapLegacyIds?: boolean } = {},
): SnapshotGuardResult {
  let dropped = 0;
  const drop = <T>(fallback: T): T => { dropped += 1; return fallback; };
  if (!isPlainRecord(raw)) {
    return { ok: false, message: 'JSON 顶层必须是对象', dropped: 1 };
  }
  const remap = remapLegacyIds ? remapLegacyPassId : normalizePassAlias;
  const fields = (value: Record<string, unknown>, allowed: string[]) => {
    for (const key of Object.keys(value)) if (!allowed.includes(key)) dropped += 1;
  };
  const read = <T>(value: unknown, test: (v: unknown) => v is T, fallback: T): T =>
    value === undefined ? fallback : test(value) ? value : drop(fallback);
  const text = (value: unknown, fallback = ''): string =>
    read(value, (v): v is string => typeof v === 'string', fallback);
  const token = (value: unknown, fallback: string): string => read(value, safeKey, fallback);
  const boolean = (value: unknown, fallback = false): boolean =>
    read(value, (v): v is boolean => typeof v === 'boolean', fallback);
  const nullableText = (value: unknown): string | null =>
    value === null || value === undefined ? null : text(value, '');
  const reference = (value: unknown): string | null =>
    value === null || value === undefined ? null : read<string | null>(value, safeKey, null);
  const finite = (value: unknown, fallback = 0): number =>
    read(value, (v): v is number => typeof v === 'number' && Number.isFinite(v), fallback);
  const integer = (value: unknown, min: number, max: number, fallback: number): number => {
    const n = finite(value, fallback);
    const normalized = Math.max(min, Math.min(max, Math.round(n)));
    return normalized === n ? n : drop(normalized);
  };
  const timestamp = (value: unknown): number => integer(value, 0, 8.64e15, 0);
  const image = (value: unknown): string | null => {
    if (value === undefined || value === null) return null;
    return sanitizeImage(value) ?? drop(null);
  };
  const date = (value: unknown): string | null => {
    if (value === undefined || value === null) return null;
    return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : drop(null);
  };
  const record = (value: unknown): Record<string, unknown> | null =>
    isPlainRecord(value) ? value : drop(null);
  const identified = (value: unknown): (Record<string, unknown> & { id: string }) | null => {
    const r = record(value);
    if (!r) return null;
    return safeKey(r.id) ? { ...r, id: r.id } : drop(null);
  };
  const array = <T>(value: unknown, parse: (v: unknown) => T | null): T[] => {
    if (!Array.isArray(value)) return drop([]);
    const out: T[] = [];
    for (const entry of value) {
      const clean = parse(entry);
      if (clean !== null) out.push(clean);
    }
    return out;
  };
  const byId = <T extends { id: string }>(items: T[], remapId = (id: string) => id): T[] => {
    const out = new Map<string, T>();
    // 冲突时规范 ID 优先；旧 ID 和新 ID 同时出现也不受 JSON 顺序影响。
    const ordered = [...items].sort((a, b) => Number(remapId(a.id) === a.id) - Number(remapId(b.id) === b.id));
    for (const item of ordered) {
      const id = remapId(item.id);
      if (out.has(id)) dropped += 1;
      out.set(id, { ...item, id });
    }
    return [...out.values()];
  };
  const map = <T>(value: unknown, parse: (v: unknown, id: string) => T | null, mapIds = false,
    merge?: (older: T, canonical: T) => T): Record<string, T> => {
    const out: Record<string, T> = {};
    const r = record(value);
    if (!r) return out;
    const entries = Object.entries(r);
    if (mapIds) entries.sort(([a], [b]) => Number(remap(a) === a) - Number(remap(b) === b));
    for (const [key, v] of entries) {
      if (!safeKey(key)) { dropped += 1; continue; }
      const clean = parse(v, key);
      if (clean === null) continue;
      const id = mapIds ? remap(key) : key;
      if (own(out, id)) dropped += 1;
      out[id] = own(out, id) && merge ? merge(out[id], clean) : clean;
    }
    return out;
  };

  const series = (value: unknown): Series | null => {
    const r = identified(value);
    if (!r) return null;
    fields(r, ['id', 'code', 'name', 'type', 'order', 'description', 'releaseDate', 'parentId', 'variantTypes']);
    const result: Series = {
      id: r.id, code: text(r.code, r.id), name: text(r.name, r.id),
      type: token(r.type, 'other'), order: finite(r.order),
    };
    if (r.description !== undefined) result.description = text(r.description);
    if (r.releaseDate !== undefined) result.releaseDate = nullableText(r.releaseDate);
    if (r.parentId !== undefined) result.parentId = reference(r.parentId);
    if (r.variantTypes !== undefined) {
      result.variantTypes = [...new Set(array(r.variantTypes, (v) => safeKey(v) ? v : drop(null)))];
    }
    return result;
  };
  const operator = (value: unknown): Operator | null => {
    const r = identified(value);
    if (!r) return null;
    fields(r, ['id', 'name', 'rarity', 'className', 'faction', 'avatar']);
    const rarity = r.rarity === undefined || r.rarity === null ? null
      : typeof r.rarity === 'number' && Number.isInteger(r.rarity) && r.rarity >= 1 && r.rarity <= 6
        ? r.rarity : drop(null);
    return {
      id: r.id, name: normalizeOperatorId(text(r.name, r.id)), rarity,
      className: nullableText(r.className), faction: nullableText(r.faction),
      ...(r.avatar === undefined ? {} : { avatar: image(r.avatar) }),
    };
  };
  const pass = (value: unknown): Pass | null => {
    const r = identified(value);
    if (!r) return null;
    fields(r, ['id', 'seriesId', 'operatorId', 'variantType', 'variantLabel', 'number', 'image', 'imageSource', 'imageVerified']);
    const src = image(r.image);
    const source = read(r.imageSource, (v): v is Pass['imageSource'] =>
      v === 'official' || v === 'user' || v === 'none', 'none');
    const verified = boolean(r.imageVerified);
    return {
      id: r.id, seriesId: reference(r.seriesId), operatorId: normalizeOperatorId(token(r.operatorId, '')),
      variantType: token(r.variantType, 'other'), variantLabel: text(r.variantLabel, '其他'),
      number: text(r.number), image: src, imageSource: src ? source : 'none',
      imageVerified: Boolean(src) && verified,
    };
  };
  const status = (value: unknown): PassStatus | null => {
    const r = record(value);
    if (!r) return null;
    fields(r, ['unlocked', 'count', 'favorite', 'unlockedAt', 'note', 'image']);
    const unlocked = boolean(r.unlocked);
    const count = r.count === undefined ? (unlocked ? 1 : 0) : integer(r.count, 0, 99, 0);
    if (typeof r.unlocked === 'boolean' && unlocked !== (count > 0)) dropped += 1;
    const unlockedAt = date(r.unlockedAt);
    return {
      count, unlocked: count > 0, favorite: boolean(r.favorite),
      unlockedAt: count > 0 ? unlockedAt : null, note: text(r.note),
      ...(r.image === undefined ? {} : { image: image(r.image) }),
    };
  };
  const override = (value: unknown): PassOverride | null => {
    const r = record(value);
    if (!r) return null;
    fields(r, ['seriesId', 'variantType', 'variantLabel']);
    const out: PassOverride = {};
    if (r.seriesId !== undefined) {
      if (r.seriesId === null || safeKey(r.seriesId)) out.seriesId = r.seriesId;
      else dropped += 1;
    }
    if (r.variantType !== undefined) {
      if (safeKey(r.variantType)) out.variantType = r.variantType;
      else dropped += 1;
    }
    if (r.variantLabel !== undefined) {
      if (typeof r.variantLabel === 'string') out.variantLabel = r.variantLabel;
      else dropped += 1;
    }
    return out;
  };
  const card = (value: unknown): ShelfCard | null => {
    const r = record(value);
    if (!r) return null;
    fields(r, ['passId', 'qty']);
    if (!safeKey(r.passId)) return drop(null);
    return { passId: r.passId, qty: integer(r.qty, 1, 99, 1) };
  };
  const shelf = (value: unknown): CustomPage | null => {
    const r = identified(value);
    if (!r) return null;
    fields(r, ['id', 'title', 'cards', 'passIds', 'createdAt', 'expanded', 'notesOpen']);
    // v6 的 passIds 转成 v7 cards，重复卡按页内数量聚合；旧备份也走同一条路径。
    const cards = r.cards !== undefined ? array(r.cards, card)
      : r.passIds !== undefined ? array(r.passIds, (v) =>
        safeKey(v) ? { passId: v, qty: 1 } : drop(null)) : [];
    const combined = new Map<string, ShelfCard>();
    for (const c of cards) {
      const qty = (combined.get(c.passId)?.qty ?? 0) + c.qty;
      combined.set(c.passId, { passId: c.passId, qty: qty > 99 ? drop(99) : qty });
    }
    const canonical = new Map<string, ShelfCard>();
    for (const c of combined.values()) {
      const passId = remap(c.passId);
      // 相同原 ID 的重复选卡累加，别名之间取最大值，避免迁移后重复计数。
      canonical.set(passId, { passId, qty: Math.max(canonical.get(passId)?.qty ?? 0, c.qty) });
    }
    return {
      id: r.id, title: text(r.title, '未命名') || '未命名', cards: [...canonical.values()],
      createdAt: timestamp(r.createdAt),
      ...(r.expanded === undefined ? {} : { expanded: boolean(r.expanded, true) }),
      ...(r.notesOpen === undefined ? {} : { notesOpen: boolean(r.notesOpen) }),
    };
  };
  const customItem = (value: unknown, key: string): CustomItem | null => {
    const r = identified(value);
    if (!r) return null;
    if (r.id !== key || !key.startsWith('u')) return drop(null);
    fields(r, ['id', 'name', 'image', 'note', 'createdAt']);
    return {
      id: r.id, name: text(r.name, '自定义物品') || '自定义物品', image: image(r.image),
      note: text(r.note), createdAt: timestamp(r.createdAt),
    };
  };
  const settings = (value: unknown): Settings => {
    const r = record(value);
    if (!r) return { ...DEFAULT_SETTINGS };
    fields(r, ['theme', 'defaultView', 'hideMeta']);
    return {
      theme: read(r.theme, (v): v is ThemeMode =>
        typeof v === 'string' && ['light', 'dark', 'jieyuan', 'abyss', 'reunion', 'rhine', 'system'].includes(v),
      DEFAULT_SETTINGS.theme),
      defaultView: read(r.defaultView, (v): v is ViewMode =>
        v === 'series' || v === 'operator' || v === 'avatar' || v === 'variant', DEFAULT_SETTINGS.defaultView),
      hideMeta: boolean(r.hideMeta, DEFAULT_SETTINGS.hideMeta),
    };
  };

  const sections = ['series', 'operators', 'passes', 'statuses', 'overrides', 'settings', 'shelves', 'customItems'];
  fields(raw, ['version', 'exportedAt', ...sections]);
  const snapshot: Snapshot = { version: integer(raw.version, 0, Number.MAX_SAFE_INTEGER, 0) };
  if (raw.exportedAt !== undefined) {
    const exportedAt = date(raw.exportedAt);
    if (exportedAt !== null) snapshot.exportedAt = exportedAt;
  }
  if (own(raw, 'series')) snapshot.series = byId(array(raw.series, series));
  if (own(raw, 'operators')) snapshot.operators = byId(array(raw.operators, operator), normalizeOperatorId);
  if (own(raw, 'passes')) snapshot.passes = byId(array(raw.passes, pass), remap);
  if (own(raw, 'statuses')) snapshot.statuses = map(raw.statuses, status, true, mergeAliasStatuses);
  if (own(raw, 'overrides')) snapshot.overrides = map(raw.overrides, override, true, (a, b) => ({ ...a, ...b }));
  if (own(raw, 'settings')) snapshot.settings = settings(raw.settings);
  if (own(raw, 'shelves')) snapshot.shelves = byId(array(raw.shelves, shelf));
  if (own(raw, 'customItems')) snapshot.customItems = map(raw.customItems, customItem);
  const recognized = sections.some((key) => own(raw, key) && (
    ['series', 'operators', 'passes', 'shelves'].includes(key) ? Array.isArray(raw[key]) : isPlainRecord(raw[key])
  ));
  return recognized
    ? { ok: true, snapshot, dropped }
    : { ok: false, message: '未识别到可导入的目录、进度、设置、自定义页或物品。', dropped };
}
