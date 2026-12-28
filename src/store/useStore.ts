import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { Capacitor } from '@capacitor/core';
import type {
  Catalog,
  CustomItem,
  CustomPage,
  Filters,
  PassOverride,
  Settings,
  Snapshot,
  ViewMode,
} from '@/types';
import { DEFAULT_FILTERS, DEFAULT_SETTINGS } from '@/types';
import { demoCatalog, CATALOG_VERSION } from '@/data/catalog';
import { copiesOf, EMPTY_STATUS, type StatusMap } from '@/lib/stats';
import { isPlainRecord, mergeAliasStatuses, remapLegacyPassId, sanitizeImage, sanitizeSnapshot } from '@/lib/snapshotGuard';
import { deleteUserArt, isRasterDataUrl, readUserArt, saveUserArt, userArtPathOf } from '@/lib/userImage';

type CatalogSource = 'demo' | 'imported';

export type OverrideMap = Record<string, PassOverride>;

interface StoreState {
  catalog: Catalog;
  catalogSource: CatalogSource;
  statuses: StatusMap;
  /** 对目录条目的修正（期数归属 / 款式），单独持久化，不污染目录 */
  overrides: OverrideMap;
  settings: Settings;
  filters: Filters;
  /** 自定义页 */
  shelves: CustomPage[];
  /** 自定义页专属的自定义物品（不进图鉴） */
  customItems: Record<string, CustomItem>;
}

interface StoreActions {
  toggleUnlock: (passId: string) => void;
  /** 设定持有份数（复数收集），0 表示未收集 */
  setCount: (passId: string, count: number) => void;
  bumpCount: (passId: string, delta: number) => void;
  /** 一键抱盒：把整系列里还没收集的通行证各记 1 份，已收集的不动 */
  collectAll: (passIds: string[]) => void;
  toggleFavorite: (passId: string) => void;
  setNote: (passId: string, note: string) => void;
  setImage: (passId: string, image: string | null) => void;
  setSeriesOwner: (passId: string, seriesId: string | null) => void;
  setVariant: (passId: string, variantType: string, variantLabel: string) => void;
  setView: (view: ViewMode) => void;
  patchFilters: (patch: Partial<Filters>) => void;
  resetFilters: () => void;
  patchSettings: (patch: Partial<Settings>) => void;
  /** 新建自定义页，返回新页 id */
  createShelf: (title: string) => string;
  renameShelf: (shelfId: string, title: string) => void;
  /** 总览页铺开 / 收起这一页的卡片墙 */
  toggleShelfExpanded: (shelfId: string) => void;
  /** 显示 / 收起这一页卡片下方的备注 */
  toggleShelfNotes: (shelfId: string) => void;
  removeShelf: (shelfId: string) => void;
  /** 往自定义页放卡片；已存在的只累加数量，不重复铺卡 */
  addToShelf: (shelfId: string, passIds: string[]) => void;
  bumpShelfQty: (shelfId: string, passId: string, delta: number) => void;
  /** 从自定义页整张移除（数量减到 0 也会走这里） */
  removeShelfCard: (shelfId: string, passId: string) => void;
  /** 拖拽排序：把 from 位置的卡移到 to 位置 */
  reorderShelf: (shelfId: string, from: number, to: number) => void;
  /** 新建自定义物品并放进指定页，返回物品 id */
  addCustomItem: (
    shelfId: string,
    draft: { name: string; image: string | null; note: string },
  ) => string;
  updateCustomItem: (id: string, patch: Partial<Omit<CustomItem, 'id' | 'createdAt'>>) => void;
  importSnapshot: (raw: string) => Promise<{ ok: boolean; message: string }>;
  exportSnapshot: () => Promise<string>;
  resetProgress: () => void;
  resetAll: () => void;
}

export type Store = StoreState & StoreActions;

const upsert = <T extends { id: string }>(base: T[], incoming: T[] | undefined): T[] => {
  if (!incoming?.length) return base;
  const map = new Map(base.map((item) => [item.id, item]));
  for (const item of incoming) map.set(item.id, { ...(map.get(item.id) as T), ...item });
  return [...map.values()];
};

const normalizeCatalog = (raw: Partial<Catalog>, base: Catalog): Catalog => {
  const series = upsert(base.series, raw.series);
  const operators = upsert(base.operators, raw.operators);
  const passes = raw.passes?.length ? upsert(base.passes, raw.passes) : base.passes;
  return { series, operators, passes };
};

/** 删掉不再被任何自定义页引用的自定义物品（卡片移除/页面删除后顺手回收） */
const gcCustomItems = (
  shelves: CustomPage[],
  customItems: Record<string, CustomItem>,
): Record<string, CustomItem> => {
  const used = new Set(shelves.flatMap((s) => s.cards.map((c) => c.passId)));
  const orphans = Object.keys(customItems).filter((id) => !used.has(id));
  if (!orphans.length) return customItems;
  const next = { ...customItems };
  for (const id of orphans) delete next[id];
  return next;
};

const imageSlots = (snapshot: Partial<Snapshot>) => [
  ...[...Object.values(snapshot.statuses ?? {}), ...Object.values(snapshot.customItems ?? {}),
    ...snapshot.passes ?? []].map((entry) => ({
    src: entry.image, replace: (src: string) => { entry.image = src; },
  })),
  ...(snapshot.operators ?? []).map((entry) => ({
    src: entry.avatar, replace: (src: string) => { entry.avatar = src; },
  })),
];

const imageReferences = (state: StoreState): Map<string, string> => {
  const refs = new Map<string, string>();
  for (const { src } of imageSlots({ ...state.catalog, statuses: state.statuses, customItems: state.customItems })) {
    const path = src && userArtPathOf(src);
    if (path && src) refs.set(path, src);
  }
  return refs;
};

const hasInvalidPrivateImage = (raw: Record<string, unknown>): boolean => {
  const images = ['statuses', 'customItems', 'passes', 'operators'].flatMap((key) => {
    const section = raw[key];
    const entries = Array.isArray(section) ? section : isPlainRecord(section) ? Object.values(section) : [];
    return entries.filter(isPlainRecord).map((entry) => key === 'operators' ? entry.avatar : entry.image);
  });
  return images.some((src) => typeof src === 'string' &&
    (src.includes('_capacitor_file_') || src.startsWith('file:')) && !sanitizeImage(src));
};

/** 持久化边界也用同一清洗器，不把缓存里的未知字段或动作透传进 store。 */
export function migrate(persisted: unknown, version: number): Partial<StoreState> {
  const raw = isPlainRecord(persisted) ? persisted : {};
  const catalog = isPlainRecord(raw.catalog) ? raw.catalog : {};
  const result = sanitizeSnapshot({
    statuses: raw.statuses ?? {},
    overrides: raw.overrides ?? {},
    settings: raw.settings ?? {},
    shelves: raw.shelves ?? [],
    customItems: raw.customItems ?? {},
    series: catalog.series ?? [],
    operators: catalog.operators ?? [],
    passes: catalog.passes ?? [],
  }, { remapLegacyIds: version < 9 });
  const snap = result.ok ? result.snapshot : { version: 0 };
  // v3 → v4 的回内置目录是一次性重置；v4 之后真正导入且仍有通行证的目录必须保留。
  const imported = version >= 4 && raw.catalogSource === 'imported' && Boolean(snap.passes?.length);
  return {
    catalog: imported ? {
      series: snap.series ?? [], operators: snap.operators ?? [], passes: snap.passes ?? [],
    } : demoCatalog,
    catalogSource: imported ? 'imported' : 'demo',
    statuses: snap.statuses ?? {},
    overrides: snap.overrides ?? {},
    settings: snap.settings ?? { ...DEFAULT_SETTINGS },
    shelves: snap.shelves ?? [],
    customItems: snap.customItems ?? {},
  };
}

export const useStore = create<Store>()(
  persist(
    (set, get) => {
      let importing = false;
      const commitImages = (patch: Partial<StoreState>) => {
        const before = imageReferences(get());
        set(patch);
        const after = imageReferences(get());
        for (const [path, src] of before) if (!after.has(path)) void deleteUserArt(src);
      };
      return {
      catalog: demoCatalog,
      catalogSource: 'demo',
      statuses: {},
      overrides: {},
      settings: DEFAULT_SETTINGS,
      filters: DEFAULT_FILTERS,
      shelves: [],
      customItems: {},

      toggleUnlock: (passId) => {
        const cur = get().statuses[passId] ?? EMPTY_STATUS;
        get().setCount(passId, cur.unlocked ? 0 : Math.max(1, copiesOf(cur)));
      },

      /** 复数收集：直接设定持有份数，0 表示未收集 */
      setCount: (passId, count) => {
        const cur = get().statuses[passId] ?? EMPTY_STATUS;
        const next = Math.max(0, Math.min(99, Math.round(count)));
        set({
          statuses: {
            ...get().statuses,
            [passId]: {
              ...cur,
              count: next,
              unlocked: next > 0,
              unlockedAt: next > 0 ? (cur.unlockedAt ?? new Date().toISOString()) : null,
              // 取消收集时顺手清掉收藏标记，避免「未收集但已收藏」的脏状态
              favorite: next > 0 ? cur.favorite : false,
            },
          },
        });
      },

      bumpCount: (passId, delta) => {
        const cur = get().statuses[passId] ?? EMPTY_STATUS;
        get().setCount(passId, copiesOf(cur) + delta);
      },

      collectAll: (passIds) => {
        const statuses = { ...get().statuses };
        const now = new Date().toISOString();
        let changed = false;
        for (const id of passIds) {
          const cur = statuses[id] ?? EMPTY_STATUS;
          if (copiesOf(cur) > 0) continue;
          statuses[id] = { ...cur, count: 1, unlocked: true, unlockedAt: cur.unlockedAt ?? now };
          changed = true;
        }
        if (changed) set({ statuses });
      },

      toggleFavorite: (passId) => {
        const cur = get().statuses[passId] ?? EMPTY_STATUS;
        set({
          statuses: { ...get().statuses, [passId]: { ...cur, favorite: !cur.favorite } },
        });
      },

      setNote: (passId, note) => {
        const cur = get().statuses[passId] ?? EMPTY_STATUS;
        set({ statuses: { ...get().statuses, [passId]: { ...cur, note } } });
      },

      setImage: (passId, image) => {
        const cur = get().statuses[passId] ?? EMPTY_STATUS;
        commitImages({ statuses: { ...get().statuses, [passId]: { ...cur, image: sanitizeImage(image) } } });
      },

      /** 修正期数归属：填 null 表示标记为「待核实」 */
      setSeriesOwner: (passId, seriesId) =>
        set({ overrides: { ...get().overrides, [passId]: { ...get().overrides[passId], seriesId } } }),

      /** 修正款式：原文未逐条标注精一/精二，可在此按实物确认 */
      setVariant: (passId, variantType, variantLabel) =>
        set({
          overrides: {
            ...get().overrides,
            [passId]: { ...get().overrides[passId], variantType, variantLabel },
          },
        }),

      setView: (view) => set({ settings: { ...get().settings, defaultView: view } }),
      patchFilters: (patch) => set({ filters: { ...get().filters, ...patch } }),
      resetFilters: () => set({ filters: DEFAULT_FILTERS }),
      patchSettings: (patch) => set({ settings: { ...get().settings, ...patch } }),

      createShelf: (title) => {
        const id = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        set({
          shelves: [
            ...get().shelves,
            { id, title: title.trim() || '未命名', cards: [], createdAt: Date.now() },
          ],
        });
        return id;
      },
      renameShelf: (shelfId, title) =>
        set({
          shelves: get().shelves.map((s) =>
            s.id === shelfId ? { ...s, title: title.trim() || s.title } : s,
          ),
        }),
      removeShelf: (shelfId) => {
        const shelves = get().shelves.filter((s) => s.id !== shelfId);
        commitImages({ shelves, customItems: gcCustomItems(shelves, get().customItems) });
      },
      toggleShelfExpanded: (shelfId) =>
        set({
          shelves: get().shelves.map((s) =>
            // 缺省是铺开，第一次点才收成收起
            s.id === shelfId ? { ...s, expanded: !(s.expanded ?? true) } : s,
          ),
        }),
      toggleShelfNotes: (shelfId) =>
        set({
          shelves: get().shelves.map((s) =>
            // 缺省是收起备注，第一次点才展开
            s.id === shelfId ? { ...s, notesOpen: !(s.notesOpen ?? false) } : s,
          ),
        }),

      // 自定义页的份数是这一页自己的计数，跟图鉴的收集数量完全独立
      addToShelf: (shelfId, passIds) =>
        set({
          shelves: get().shelves.map((s) => {
            if (s.id !== shelfId) return s;
            const cards = [...s.cards];
            for (const passId of passIds) {
              const at = cards.findIndex((c) => c.passId === passId);
              if (at < 0) cards.push({ passId, qty: 1 });
              else cards[at] = { ...cards[at], qty: Math.min(99, cards[at].qty + 1) };
            }
            return { ...s, cards };
          }),
        }),
      bumpShelfQty: (shelfId, passId, delta) => {
        const shelves = get().shelves.map((s) => {
          if (s.id !== shelfId) return s;
          const cards = s.cards
            .map((c) => (c.passId === passId ? { ...c, qty: Math.min(99, c.qty + delta) } : c))
            .filter((c) => c.qty > 0);
          return { ...s, cards };
        });
        commitImages({ shelves, customItems: gcCustomItems(shelves, get().customItems) });
      },
      removeShelfCard: (shelfId, passId) => {
        const shelves = get().shelves.map((s) =>
          s.id === shelfId ? { ...s, cards: s.cards.filter((c) => c.passId !== passId) } : s,
        );
        commitImages({ shelves, customItems: gcCustomItems(shelves, get().customItems) });
      },
      reorderShelf: (shelfId, from, to) =>
        set({
          shelves: get().shelves.map((s) => {
            if (s.id !== shelfId) return s;
            if (from === to || from < 0 || to < 0 || from >= s.cards.length || to >= s.cards.length)
              return s;
            const cards = [...s.cards];
            const [moved] = cards.splice(from, 1);
            cards.splice(to, 0, moved);
            return { ...s, cards };
          }),
        }),

      addCustomItem: (shelfId, draft) => {
        const id = `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        const item: CustomItem = {
          id,
          name: draft.name.trim() || '自定义物品',
          image: sanitizeImage(draft.image),
          note: draft.note,
          createdAt: Date.now(),
        };
        set({ customItems: { ...get().customItems, [id]: item } });
        get().addToShelf(shelfId, [id]);
        return id;
      },
      updateCustomItem: (id, patch) => {
        const cur = get().customItems[id];
        if (!cur) return;
        const name = patch.name !== undefined ? patch.name.trim() || cur.name : cur.name;
        const image = patch.image === undefined ? cur.image : sanitizeImage(patch.image);
        commitImages({
          customItems: { ...get().customItems, [id]: { ...cur, ...patch, name, image } },
        });
      },

      importSnapshot: async (raw) => {
        if (importing) return { ok: false, message: '正在导入，请稍候再试。' };
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          return { ok: false, message: 'JSON 解析失败，请检查文件格式。' };
        }
        if (!isPlainRecord(parsed)) return { ok: false, message: 'JSON 顶层必须是对象' };
        const state = get();
        if (isPlainRecord(parsed.statuses)) {
          // 素材工具只导入 image，未提供的收集字段不能被清洗默认值覆盖。
          parsed.statuses = Object.fromEntries(Object.entries(parsed.statuses).map(([id, value]) => {
            if (!isPlainRecord(value)) return [id, value];
            const merged = { ...(state.statuses[remapLegacyPassId(id)] ?? EMPTY_STATUS), ...value };
            if ('unlocked' in value && !('count' in value)) {
              merged.count = value.unlocked === true ? 1 : 0;
            } else if ('count' in value && !('unlocked' in value)) {
              merged.unlocked = typeof value.count === 'number' && Math.round(value.count) > 0;
            }
            if (merged.count === 0 && !('favorite' in value)) merged.favorite = false;
            return [id, merged];
          }));
        }
        const result = sanitizeSnapshot(parsed);
        const discarded = `已丢弃或修正无效/重复条目及字段 ${result.dropped} 项。`;
        if (!result.ok) return { ok: false, message: `${result.message}${discarded}` };
        const snap = result.snapshot;
        if (hasInvalidPrivateImage(parsed)) return {
          ok: false, message: '图片路径无效或旧备份仅含本机路径，无法恢复图片。请在原设备重新导出含图片的备份。',
        };
        if (isPlainRecord(parsed.statuses) && Object.keys(parsed.statuses).some((id) =>
          id !== 'wl1:机械师:whitelist' && remapLegacyPassId(id) === 'wl1:机械师:whitelist')) {
          const id = 'wl1:机械师:whitelist';
          if (snap.statuses?.[id] && state.statuses[id]) {
            snap.statuses[id] = mergeAliasStatuses(state.statuses[id], snap.statuses[id]);
          }
        }
        importing = true;
        const created: string[] = [];
        try {
          const images = new Map<string, string>();
          for (const { src, replace } of imageSlots(snap)) {
            if (!src || src.startsWith('/assets/')) continue;
            const key = userArtPathOf(src) ?? src;
            let restored = images.get(key);
            if (!restored) {
              const dataUrl = isRasterDataUrl(src) ? src : await readUserArt(src);
              restored = Capacitor.isNativePlatform() ? await saveUserArt('import', dataUrl) : dataUrl;
              if (Capacitor.isNativePlatform()) created.push(restored);
              images.set(key, restored);
            }
            replace(restored);
          }
          // I/O 期间若发生重置或编辑，不用旧快照覆盖新状态。
          if (get() !== state) throw new Error('导入期间数据已变化，本次未提交，请重试。');
        } catch (error) {
          await Promise.all(created.map(deleteUserArt));
          return { ok: false, message: error instanceof Error ? error.message : '图片恢复失败，本次导入未提交。' };
        } finally {
          importing = false;
        }
        const hasCatalog = Boolean(snap.series?.length || snap.operators?.length || snap.passes?.length);
        const catalog = hasCatalog ? normalizeCatalog(snap, state.catalog) : state.catalog;
        const statuses: StatusMap = { ...state.statuses, ...snap.statuses };
        const overrides: OverrideMap = { ...state.overrides };
        for (const [id, patch] of Object.entries(snap.overrides ?? {})) {
          overrides[id] = { ...overrides[id], ...patch };
        }
        // 同 ID 的页/物品以备份为准；未出现在备份里的本机条目保持不动。
        const shelves = upsert(state.shelves, snap.shelves);
        const customItems = { ...state.customItems, ...snap.customItems };
        commitImages({
          catalog,
          catalogSource: hasCatalog ? 'imported' : state.catalogSource,
          statuses,
          overrides,
          settings: { ...state.settings, ...snap.settings },
          shelves,
          customItems,
        });
        return {
          ok: true,
          message: `导入完成（按 ID 合并）：通行证 ${catalog.passes.length} 条，已收集 ${
            Object.values(statuses).filter((s) => copiesOf(s) > 0).length
          } 条，自定义页 ${shelves.length} 页，自定义物品 ${Object.keys(customItems).length} 件。${discarded}`,
        };
      },

      exportSnapshot: async () => {
        const { catalog, catalogSource, statuses, overrides, settings, shelves, customItems } = get();
        const snap: Snapshot = structuredClone({
          version: CATALOG_VERSION,
          exportedAt: new Date().toISOString(),
          ...(catalogSource === 'imported' ? catalog : {}),
          statuses,
          overrides,
          settings,
          shelves,
          customItems,
        });
        const images = new Map<string, string>();
        for (const { src, replace } of imageSlots(snap)) {
          if (!src) continue;
          if (!sanitizeImage(src)) throw new Error('存在无法备份的图片路径，请修正或清除后再导出。');
          if (src.startsWith('/assets/') || isRasterDataUrl(src)) continue;
          const key = userArtPathOf(src) ?? src;
          let dataUrl = images.get(key);
          if (!dataUrl) {
            dataUrl = await readUserArt(src);
            images.set(key, dataUrl);
          }
          replace(dataUrl);
        }
        return JSON.stringify(snap, null, 2);
      },

      resetProgress: () => {
        commitImages({ statuses: {} });
      },

      resetAll: () => {
        // 与原行为一致：重置图鉴，不删除自定义页与自定义物品。
        commitImages({
          catalog: demoCatalog,
          catalogSource: 'demo',
          statuses: {},
          overrides: {},
          settings: DEFAULT_SETTINGS,
          filters: DEFAULT_FILTERS,
        });
      },
      };
    },
    {
      name: 'arknights-pass-collection',
      version: 10,
      // v9 冻结 ID 迁移；v10 再归一机械师别名，保留已导入目录。
      migrate,
      // 同版本缓存不会触发 migrate，仍须清洗，避免坏字段或伪造动作绕过导入边界。
      merge: (persisted, current) => persisted === undefined
        ? current : { ...current, ...migrate(persisted, 10) },
      partialize: (state) => ({
        statuses: state.statuses,
        overrides: state.overrides,
        settings: state.settings,
        shelves: state.shelves,
        customItems: state.customItems,
        // 内置目录不写入 localStorage，只有用户导入过的目录才需要持久化
        ...(state.catalogSource === 'imported' ? { catalog: state.catalog } : {}),
        catalogSource: state.catalogSource,
      }),
    },
  ),
);
