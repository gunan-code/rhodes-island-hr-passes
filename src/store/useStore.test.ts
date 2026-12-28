import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Catalog, CustomItem, Pass, PassStatus, Snapshot } from '@/types';
import { DEFAULT_FILTERS, DEFAULT_SETTINGS } from '@/types';
import { CATALOG_VERSION, demoCatalog } from '@/data/catalog';
import { legacyIdMap } from '@/data/legacyIdMap';
import { EMPTY_STATUS } from '@/lib/stats';
import { remapLegacyPassId } from '@/lib/snapshotGuard';
import { deleteUserArt } from '@/lib/userImage';
import { migrate, useStore } from './useStore';

// Zustand captures storage when imported. Supply only its storage boundary, not a DOM.
const storage = vi.hoisted(() => {
  const data = new Map<string, string>();
  const memory = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
    clear: () => data.clear(),
  };
  vi.stubGlobal('window', { localStorage: memory, location: new URL('https://example.test/') });
  return memory;
});

vi.mock('@/lib/userImage', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/userImage')>(),
  deleteUserArt: vi.fn().mockResolvedValue(undefined),
}));

const legacyId = 'n01_01';
const stableId = 'n01:阿米娅:elite1';
const stamp = '2026-01-01T00:00:00.000Z';
const status = (count: number, note = ''): PassStatus => ({
  ...EMPTY_STATUS, count, unlocked: count > 0, unlockedAt: count > 0 ? stamp : null, note,
});
const pass = (id: string, patch: Partial<Pass> = {}): Pass => ({
  id, seriesId: 'imported-series', operatorId: 'imported-op', variantType: 'custom',
  variantLabel: '自订款', number: id, image: null, imageSource: 'none', imageVerified: false, ...patch,
});
const item: CustomItem = {
  id: 'u_01', name: '自定义徽章', image: 'data:image/png;base64,AAAA', note: '保留物品', createdAt: 123,
};
const importedCatalog: Catalog = {
  series: [{ id: 'imported-series', code: 'CUSTOM', name: '导入目录', type: 'custom', order: 1 }],
  operators: [{ id: 'imported-op', name: '自定义干员', rarity: null, className: null, faction: null }],
  passes: [pass(legacyId), pass('external-pass')],
};

beforeEach(() => {
  storage.clear();
  vi.stubGlobal('window', { localStorage: storage, location: new URL('https://example.test/') });
  useStore.setState(useStore.getInitialState(), true);
});

afterEach(() => {
  expect(deleteUserArt).not.toHaveBeenCalled();
  storage.clear();
});

describe('migrate', async () => {
  it('migrates all 975 frozen v8 IDs in progress, overrides, shelves and imported passes to v9 without data loss', async () => {
    const entries = Object.entries(legacyIdMap).map(([oldId, id]) => [oldId, remapLegacyPassId(id)]);
    expect(entries).toHaveLength(975);
    expect(new Set(entries.map(([, id]) => id)).size).toBe(975);
    const canonicalIds = new Set(demoCatalog.passes.map((p) => p.id));
    for (const [, id] of entries) expect(canonicalIds.has(id), id).toBe(true);

    const statuses = Object.fromEntries(entries.map(([oldId], index) => [oldId, {
      ...status(index % 100, `note:${oldId}`), favorite: index % 2 === 0, image: '/assets/test.webp',
    }]));
    const overrides = Object.fromEntries(entries.map(([oldId], index) => [oldId, {
      seriesId: index % 2 ? null : 'imported-series', variantType: 'custom', variantLabel: `label:${oldId}`,
    }]));
    const cards = entries.map(([passId], index) => ({ passId, qty: (index % 99) + 1 }));
    const persisted = {
      catalogSource: 'imported',
      catalog: { ...importedCatalog, passes: [...entries.map(([id]) => pass(id)), pass('external-pass')] },
      statuses: { ...statuses, u_01: status(2, 'custom status'), unknown99_01: status(1) },
      overrides: { ...overrides, u_01: { variantLabel: '自定义' } },
      shelves: [{ id: 'page', title: '完整旧备份', createdAt: 123, expanded: false, notesOpen: true,
        cards: [...cards, { passId: 'u_01', qty: 3 }, { passId: 'unknown99_01', qty: 1 }] }],
      customItems: { u_01: item }, settings: { theme: 'rhine', defaultView: 'operator', hideMeta: false },
    };
    const before = structuredClone(persisted);
    const result = migrate(persisted, 8);
    expect(result.statuses).toEqual({
      ...Object.fromEntries(entries.map(([oldId, id]) => [id, statuses[oldId]])),
      u_01: persisted.statuses.u_01, unknown99_01: persisted.statuses.unknown99_01,
    });
    expect(result.overrides).toEqual({
      ...Object.fromEntries(entries.map(([oldId, id]) => [id, overrides[oldId]])),
      u_01: persisted.overrides.u_01,
    });
    expect(result.shelves).toEqual([{
      ...persisted.shelves[0],
      cards: [...entries.map(([, passId], index) => ({ passId, qty: cards[index].qty })),
        { passId: 'u_01', qty: 3 }, { passId: 'unknown99_01', qty: 1 }],
    }]);
    expect(result.catalogSource).toBe('imported');
    expect(result.catalog).toEqual({
      ...importedCatalog,
      passes: [...entries.map(([oldId, id]) => ({ ...pass(oldId), id })), pass('external-pass')],
    });
    expect(result.customItems).toEqual(persisted.customItems);
    expect(result.settings).toEqual(persisted.settings);
    expect(persisted).toEqual(before);
  });

  it.each([4, 5, 6, 7, 8])('preserves genuinely imported catalogs from version %i', (version) => {
    const result = migrate({ catalogSource: 'imported', catalog: importedCatalog }, version);
    expect(result.catalogSource).toBe('imported');
    expect(result.catalog).toEqual({
      ...importedCatalog, passes: [{ ...importedCatalog.passes[0], id: stableId }, importedCatalog.passes[1]],
    });
  });

  it.each([
    { version: 3, source: 'imported', catalog: importedCatalog },
    { version: 8, source: 'demo', catalog: importedCatalog },
    { version: 8, source: 'imported', catalog: { ...importedCatalog, passes: [] } },
    { version: 8, source: 'imported', catalog: { passes: [null, { id: '__proto__' }] } },
  ])('uses the built-in catalog for reset/demo/invalid caches %#', ({ version, source, catalog }) => {
    const result = migrate({ catalogSource: source, catalog, statuses: { [legacyId]: { unlocked: true } } }, version);
    expect(result.catalogSource).toBe('demo');
    expect(result.catalog).toBe(demoCatalog);
    expect(result.statuses?.[stableId]).toEqual({ ...EMPTY_STATUS, count: 1, unlocked: true });
  });

  it('converts old count-less statuses and v6 passIds while retaining u-prefixed items', async () => {
    const result = migrate({
      statuses: { [legacyId]: { unlocked: true }, u_01: { unlocked: false } },
      shelves: [{ id: 'page', title: '旧页', createdAt: 1, passIds: [legacyId, legacyId, 'u_01', 'u_01'] }],
      customItems: { u_01: item },
    }, 6);
    expect(result.statuses).toEqual({
      [stableId]: { ...EMPTY_STATUS, count: 1, unlocked: true }, u_01: EMPTY_STATUS,
    });
    expect(result.shelves).toEqual([{
      id: 'page', title: '旧页', createdAt: 1,
      cards: [{ passId: stableId, qty: 2 }, { passId: 'u_01', qty: 2 }],
    }]);
    expect(result.customItems).toEqual({ u_01: item });
    expect(result.settings).toEqual(DEFAULT_SETTINGS);
  });

  it('does not remap version 9 caches again', async () => {
    const persisted = {
      catalogSource: 'imported', catalog: importedCatalog,
      statuses: { [legacyId]: status(2) }, overrides: { [legacyId]: { seriesId: null } },
      shelves: [{ id: 'page', title: '页', cards: [{ passId: legacyId, qty: 2 }], createdAt: 1 }],
    };
    const result = migrate(persisted, 9);
    expect(result.catalog).toEqual(importedCatalog);
    expect(result.statuses).toEqual(persisted.statuses);
    expect(result.overrides).toEqual(persisted.overrides);
    expect(result.shelves).toEqual(persisted.shelves);
  });

  it.each([null, undefined, [], true, 123, 'bad', new Date()])('safely defaults corrupt persisted input %#', (raw) => {
    expect(migrate(raw, 8)).toEqual({
      catalog: demoCatalog, catalogSource: 'demo', statuses: {}, overrides: {}, settings: DEFAULT_SETTINGS,
      shelves: [], customItems: {},
    });
  });

  it('does not restore injected actions, filters or unknown state', async () => {
    const result = migrate({
      statuses: { safe: { count: 999, note: 'keep', injected: true }, toString: { count: 1 } },
      filters: { keyword: 'injected' }, setCount: 'injected', unknown: true,
    }, 8);
    expect(result.statuses).toEqual({ safe: { ...EMPTY_STATUS, count: 99, unlocked: true, note: 'keep' } });
    expect(result).not.toHaveProperty('filters');
    expect(result).not.toHaveProperty('setCount');
    expect(result).not.toHaveProperty('unknown');
  });

  it.each([8, 9])('uses the sanitizer on actual persisted hydration at version %i', async (version) => {
    const setCount = useStore.getState().setCount;
    expect(useStore.persist.getOptions().version).toBe(10);
    storage.setItem('arknights-pass-collection', JSON.stringify({ version, state: {
      statuses: { [legacyId]: { count: 2 }, toString: { count: 1 } }, setCount: 'injected',
    } }));
    await useStore.persist.rehydrate();
    expect(useStore.getState().statuses).toEqual({
      [version < 9 ? stableId : legacyId]: { ...EMPTY_STATUS, count: 2, unlocked: true },
    });
    expect(useStore.getState().setCount).toBe(setCount);
  });
});

describe('importSnapshot rejects bad input atomically', async () => {
  beforeEach(() => {
    useStore.setState({
      statuses: { local: status(2, 'local progress') }, overrides: { local: { seriesId: null } },
      shelves: [{ id: 'local-page', title: '本机页', createdAt: 123, cards: [{ passId: 'u_01', qty: 2 }] }],
      customItems: { u_01: item }, settings: { theme: 'light', defaultView: 'variant', hideMeta: false },
    });
  });

  it.each(['', 'not JSON', '{', '{"statuses":}', '{"statuses":{},}', '{"statuses":{}} trailing', "{'statuses':{}}"])(
    'rejects malformed JSON %j without changing any state', async (raw) => {
      const before = useStore.getState();
      expect(await before.importSnapshot(raw)).toEqual({ ok: false, message: 'JSON 解析失败，请检查文件格式。' });
      expect(useStore.getState()).toBe(before);
    },
  );

  const invalidSnapshots: unknown[] = [
    null, false, true, 0, 1, 'snapshot', [], [{ statuses: {} }], {}, { version: 9 },
    { exportedAt: stamp }, { unknown: {} }, { setCount: 'injected', filters: {} },
    ...['series', 'operators', 'passes', 'shelves'].flatMap((key) =>
      [null, {}, 123, true, 'invalid'].map((value) => ({ [key]: value }))),
    ...['statuses', 'overrides', 'settings', 'customItems'].flatMap((key) =>
      [null, [], 123, true, 'invalid'].map((value) => ({ [key]: value }))),
    { series: {}, operators: null, passes: false, statuses: [], overrides: [], settings: [], shelves: {}, customItems: [] },
  ];

  it.each(invalidSnapshots.map((raw) => ({ raw: JSON.stringify(raw) })))(
    'rejects invalid top-level/section shape $raw', async ({ raw }) => {
      const before = useStore.getState();
      const result = await before.importSnapshot(raw);
      expect(result.ok).toBe(false);
      const value: unknown = JSON.parse(raw);
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        expect(result.message).toBe('JSON 顶层必须是对象');
      } else {
        expect(result.message).toContain('已丢弃或修正');
      }
      expect(useStore.getState()).toBe(before);
    },
  );

  it('imports valid data beside bad entries, strips injected fields and reports discarded data', async () => {
    const before = useStore.getState();
    const result = await before.importSnapshot(JSON.stringify({
      statuses: { valid: { count: 123, favorite: 'yes', note: '保留', image: 'https://bad/a.png', injected: true },
        badNull: null, badArray: [], badNumber: 2 },
      overrides: { valid: { seriesId: null, variantLabel: '新款', forbidden: true }, bad: false },
      series: [null, 1, [], { id: '__proto__' }], operators: [null], passes: [null, {}],
      shelves: [null, { id: 'new-page', title: '新页', cards: [null, { passId: 'valid', qty: 0 }] }],
      customItems: { u2: { id: 'u2', name: '物品' }, u3: { id: 'u4' }, bad: null },
      settings: { theme: 'rhine', defaultView: 'invalid', hideMeta: false },
      setCount: 'injected', catalogSource: 'imported', filters: { keyword: 'injected' },
    }));
    expect(result.ok).toBe(true);
    expect(result.message).toMatch(/已丢弃或修正无效\/重复条目及字段 [1-9]\d* 项/);
    const next = useStore.getState();
    expect(next.statuses).toEqual({
      ...before.statuses, valid: { ...EMPTY_STATUS, count: 99, unlocked: true, note: '保留', image: null },
    });
    expect(next.overrides).toEqual({ ...before.overrides, valid: { seriesId: null, variantLabel: '新款' } });
    expect(next.shelves).toEqual([...before.shelves, {
      id: 'new-page', title: '新页', createdAt: 0, cards: [{ passId: 'valid', qty: 1 }],
    }]);
    expect(next.customItems).toEqual({ ...before.customItems, u2: {
      id: 'u2', name: '物品', image: null, note: '', createdAt: 0,
    } });
    expect(next.settings).toEqual({ theme: 'rhine', defaultView: DEFAULT_SETTINGS.defaultView, hideMeta: false });
    expect(next.catalog).toBe(before.catalog);
    expect(next.catalogSource).toBe('demo');
    expect(next.filters).toBe(before.filters);
    expect(next.setCount).toBe(before.setCount);
  });

  it.each([...new Set([...Object.getOwnPropertyNames(Object.prototype), 'prototype'])])(
    'does not import or execute prototype key %s', async (key) => {
      const before = useStore.getState();
      const prototypeBefore = Object.getOwnPropertyDescriptors(Object.prototype);
      const result = await before.importSnapshot(JSON.stringify({
        [key]: { polluted: true },
        statuses: { [key]: { count: 99, polluted: true } },
        overrides: { [key]: { seriesId: null } },
        series: [{ id: key }], operators: [{ id: key }], passes: [{ id: key }],
        shelves: [{ id: key }, { id: 'safe-page', cards: [{ passId: key, qty: 1 }] }],
        customItems: { [key]: { id: key } },
      }));
      expect(result.ok).toBe(true);
      const next = useStore.getState();
      expect(next.statuses).toEqual(before.statuses);
      expect(next.overrides).toEqual(before.overrides);
      expect(next.customItems).toEqual(before.customItems);
      expect(next.catalog).toBe(before.catalog);
      expect(next.shelves).toEqual([...before.shelves, { id: 'safe-page', title: '未命名', cards: [], createdAt: 0 }]);
      expect(next.importSnapshot).toBe(before.importSnapshot);
      expect(Object.getOwnPropertyDescriptors(Object.prototype)).toEqual(prototypeBefore);
    },
  );
});

describe('importSnapshot/exportSnapshot round trips and merges', async () => {
  it('preserves progress when importing an image-only status patch from the art tool', async () => {
    const current = { ...status(3, '保留备注'), favorite: true };
    useStore.setState({ statuses: { [stableId]: current } });
    const result = await useStore.getState().importSnapshot(JSON.stringify({
      statuses: { [legacyId]: { image: '/assets/passes/n01_01.png' } },
    }));
    expect(result.ok).toBe(true);
    expect(useStore.getState().statuses[stableId]).toEqual({ ...current, image: '/assets/passes/n01_01.png' });
  });

  it('uses the legacy unlocked field when an imported status has no count', async () => {
    useStore.setState({ statuses: { [stableId]: status(0) } });
    await useStore.getState().importSnapshot(JSON.stringify({ statuses: { [legacyId]: { unlocked: true } } }));
    expect(useStore.getState().statuses[stableId].count).toBe(1);
  });

  it('clears inherited favorite when importing an explicit uncollected status', async () => {
    useStore.setState({ statuses: { [stableId]: { ...status(2), favorite: true } } });
    await useStore.getState().importSnapshot(JSON.stringify({ statuses: { [stableId]: { count: 0 } } }));
    expect(useStore.getState().statuses[stableId]).toMatchObject({ count: 0, unlocked: false, favorite: false });
  });

  it('exports default progress without the built-in catalog and restores pages/items losslessly', async () => {
    const state = useStore.getState();
    const pageId = state.createShelf('收藏页');
    const itemId = state.addCustomItem(pageId, { name: '我的徽章', image: item.image, note: '物品备注' });
    state.addToShelf(pageId, [stableId, stableId, itemId]);
    state.toggleShelfExpanded(pageId);
    state.toggleShelfNotes(pageId);
    state.setCount(stableId, 3);
    state.toggleFavorite(stableId);
    state.setNote(stableId, '通行证备注');
    state.setImage(stableId, null);
    state.setSeriesOwner(stableId, null);
    state.setVariant(stableId, 'custom', '自订款');
    state.patchSettings({ theme: 'rhine', defaultView: 'operator', hideMeta: false });
    const before = useStore.getState();
    const raw = await before.exportSnapshot();
    const exported = JSON.parse(raw) as Snapshot;
    expect(exported.version).toBe(CATALOG_VERSION);
    expect(Number.isFinite(Date.parse(exported.exportedAt ?? ''))).toBe(true);
    expect(Object.keys(exported).sort()).toEqual([
      'version', 'exportedAt', 'statuses', 'overrides', 'settings', 'shelves', 'customItems',
    ].sort());
    expect(exported.shelves?.[0].cards).toEqual([{ passId: itemId, qty: 2 }, { passId: stableId, qty: 2 }]);
    expect(exported.statuses?.[stableId].count).toBe(3);
    expect(before.catalog.passes.some((p) => p.id === itemId)).toBe(false);

    useStore.setState(useStore.getInitialState(), true);
    const result = await useStore.getState().importSnapshot(raw);
    expect(result.ok).toBe(true);
    expect(result.message).toContain('已丢弃或修正无效/重复条目及字段 0 项');
    const restored = useStore.getState();
    for (const key of ['statuses', 'overrides', 'settings', 'shelves', 'customItems'] as const) {
      expect(restored[key]).toEqual(before[key]);
    }
    expect(restored.catalog).toBe(demoCatalog);
    expect(restored.catalogSource).toBe('demo');
    expect(restored.filters).toEqual(DEFAULT_FILTERS);
  });

  it('merges IDs, replaces colliding pages/items, and preserves unrelated local records', async () => {
    useStore.setState({
      statuses: { local: status(1), [stableId]: status(2) },
      overrides: { [stableId]: { seriesId: 'kept-series', variantType: 'kept-type', variantLabel: 'old' } },
      shelves: [
        { id: 'shared', title: '旧页', cards: [{ passId: 'u_01', qty: 1 }], createdAt: 1 },
        { id: 'local', title: '本机页', cards: [], createdAt: 2 },
      ],
      customItems: { u_01: item, uLocal: { ...item, id: 'uLocal' } },
    });
    const result = await useStore.getState().importSnapshot(JSON.stringify({
      statuses: { [legacyId]: status(4, 'imported') },
      overrides: { [legacyId]: { variantLabel: 'new' } },
      shelves: [
        { id: 'shared', title: '新页', cards: [{ passId: legacyId, qty: 3 }, { passId: 'u_01', qty: 2 }], createdAt: 9 },
        { id: 'new', title: '新增页', cards: [], createdAt: 10 },
      ],
      customItems: { u_01: { ...item, name: '新物品', note: '新备注' } },
    }));
    expect(result.ok).toBe(true);
    const next = useStore.getState();
    expect(next.statuses).toEqual({ local: status(1), [stableId]: status(4, 'imported') });
    expect(next.overrides).toEqual({
      [stableId]: { seriesId: 'kept-series', variantType: 'kept-type', variantLabel: 'new' },
    });
    expect(next.shelves).toEqual([
      { id: 'shared', title: '新页', cards: [{ passId: stableId, qty: 3 }, { passId: 'u_01', qty: 2 }], createdAt: 9 },
      { id: 'local', title: '本机页', cards: [], createdAt: 2 },
      { id: 'new', title: '新增页', cards: [], createdAt: 10 },
    ]);
    expect(next.customItems).toEqual({
      u_01: { ...item, name: '新物品', note: '新备注' }, uLocal: { ...item, id: 'uLocal' },
    });
  });

  it('imports and re-exports legacy external catalogs while preserving built-in entries', async () => {
    const result = await useStore.getState().importSnapshot(JSON.stringify(importedCatalog));
    expect(result.ok).toBe(true);
    const state = useStore.getState();
    expect(state.catalogSource).toBe('imported');
    expect(state.catalog.passes.find((p) => p.id === stableId)).toEqual({ ...importedCatalog.passes[0], id: stableId });
    expect(state.catalog.passes.find((p) => p.id === 'external-pass')).toEqual(importedCatalog.passes[1]);
    expect(state.catalog.series).toContainEqual(importedCatalog.series[0]);
    expect(state.catalog.operators).toContainEqual(importedCatalog.operators[0]);
    expect(state.catalog.passes).toHaveLength(demoCatalog.passes.length + 1);
    const exported = JSON.parse(await state.exportSnapshot()) as Snapshot;
    expect(exported.series).toEqual(state.catalog.series);
    expect(exported.operators).toEqual(state.catalog.operators);
    expect(exported.passes).toEqual(state.catalog.passes);
    useStore.setState(useStore.getInitialState(), true);
    expect((await useStore.getState().importSnapshot(JSON.stringify(exported))).ok).toBe(true);
    expect(useStore.getState().catalog).toEqual(state.catalog);
    expect(useStore.getState().catalogSource).toBe('imported');
  });

  it('does not clear existing data when importing empty sections', async () => {
    useStore.setState({ catalog: importedCatalog, catalogSource: 'imported', statuses: { local: status(2) },
      shelves: [{ id: 'page', title: '页', cards: [{ passId: 'u_01', qty: 1 }], createdAt: 1 }],
      customItems: { u_01: item }, overrides: { local: { seriesId: null } },
    });
    const before = useStore.getState();
    expect((await before.importSnapshot(JSON.stringify({
      series: [], operators: [], passes: [], statuses: {}, overrides: {}, shelves: [], customItems: {},
    }))).ok).toBe(true);
    expect(useStore.getState()).toEqual(before);
  });
});

describe('Mechanist alias migration', () => {
  const oldId = 'wl1:Mechanist:whitelist';
  const id = 'wl1:机械师:whitelist';
  const aliasCatalog: Catalog = {
    series: importedCatalog.series,
    operators: [{ id: 'Mechanist', name: 'Mechanist', rarity: null, className: null, faction: null }],
    passes: [pass(oldId, { operatorId: 'Mechanist' })],
  };

  it.each([8, 9, 10])('chains frozen IDs and migrates alias references in version %i while retaining imported catalogs', (version) => {
    const from = version < 9 ? 'wl1_04' : oldId;
    const raw = {
      catalogSource: 'imported', catalog: { ...aliasCatalog, passes: [pass(from, { operatorId: 'Mechanist' })] },
      statuses: { [from]: { ...status(4, '机械师备注'), favorite: true }, uMechanist: status(1), unknown: status(2) },
      overrides: { [from]: { variantLabel: '白名单' } },
      shelves: [{ id: 'page', title: '机械师', createdAt: 1, cards: [{ passId: from, qty: 4 }] }],
    };
    const result = migrate(raw, version);
    expect(legacyIdMap.wl1_04).toBe(oldId);
    expect(result.catalogSource).toBe('imported');
    expect(result.catalog?.passes).toEqual([{ ...pass(from, { operatorId: '机械师' }), id }]);
    expect(result.catalog?.operators).toEqual([{ ...aliasCatalog.operators[0], id: '机械师', name: '机械师' }]);
    expect(result.statuses).toEqual({ [id]: raw.statuses[from], uMechanist: status(1), unknown: status(2) });
    expect(result.overrides).toEqual({ [id]: { variantLabel: '白名单' } });
    expect(result.shelves?.[0].cards).toEqual([{ passId: id, qty: 4 }]);
  });

  it.each([false, true])('merges alias conflicts without losing notes, favorites or doubling quantities (reverse=%s)', (reverse) => {
    const entries: [string, PassStatus][] = [
      ['wl1_04', { ...status(8, '旧备注'), favorite: true }],
      [oldId, status(5, '中间备注')],
      [id, status(2, '新备注')],
    ];
    if (reverse) entries.reverse();
    const result = migrate({
      statuses: Object.fromEntries(entries),
      overrides: { [oldId]: { seriesId: 'kept', variantType: 'whitelist', variantLabel: 'old' }, [id]: { variantLabel: '新' } },
      shelves: [{ id: 's', cards: entries.map(([passId, s]) => ({ passId, qty: s.count })) }],
    }, 8);
    expect(Object.keys(result.statuses ?? {})).toEqual([id]);
    expect(result.statuses?.[id]).toMatchObject({ count: 8, favorite: true });
    expect(new Set(result.statuses?.[id].note.split('\n'))).toEqual(new Set(['旧备注', '中间备注', '新备注']));
    expect(result.overrides).toEqual({ [id]: { seriesId: 'kept', variantType: 'whitelist', variantLabel: '新' } });
    expect(result.shelves?.[0].cards).toEqual([{ passId: id, qty: 8 }]);
  });

  it('migrates actual version 9 persisted caches to version 10 including imported catalogs', async () => {
    storage.setItem('arknights-pass-collection', JSON.stringify({ version: 9, state: {
      catalogSource: 'imported', catalog: aliasCatalog, statuses: { [oldId]: status(3) },
    } }));
    await useStore.persist.rehydrate();
    expect(useStore.getState().statuses[id].count).toBe(3);
    expect(useStore.getState().catalogSource).toBe('imported');
    expect(useStore.getState().catalog.passes[0]).toMatchObject({ id, operatorId: '机械师' });
    expect(JSON.parse(storage.getItem('arknights-pass-collection')!).version).toBe(10);
  });

  it('merges an old imported alias with local progress and remains idempotent on repeated import', async () => {
    useStore.setState({ statuses: { [id]: { ...status(7, '本地'), favorite: true } } });
    const raw = JSON.stringify({
      ...aliasCatalog, statuses: { [oldId]: { ...status(2, '备份'), image: '/assets/new.webp' } },
    });
    expect((await useStore.getState().importSnapshot(raw)).ok).toBe(true);
    const once = useStore.getState().statuses;
    expect(once[id]).toMatchObject({ count: 7, favorite: true, note: '备份\n本地', image: '/assets/new.webp' });
    expect(useStore.getState().catalog.passes.some((p) => p.id === oldId)).toBe(false);
    expect((await useStore.getState().importSnapshot(raw)).ok).toBe(true);
    expect(useStore.getState().statuses).toEqual(once);
  });
});
