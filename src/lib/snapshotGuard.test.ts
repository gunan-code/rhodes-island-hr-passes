import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@/types';
import { EMPTY_STATUS } from './stats';
import { isPlainRecord, remapLegacyPassId, sanitizeImage, sanitizeSnapshot } from './snapshotGuard';

const legacyId = 'n01_01';
const stableId = 'n01:阿米娅:elite1';
const unsafeKeys = [...new Set([
  ...Object.getOwnPropertyNames(Object.prototype), 'prototype', '', ' \t ', 'bad\u0000key', 'bad\u007fkey',
])];

function clean(raw: unknown, options?: { remapLegacyIds?: boolean }) {
  const result = sanitizeSnapshot(raw, options);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.message);
  return result;
}

describe('isPlainRecord', () => {
  it('accepts ordinary and null-prototype records', () => {
    expect(isPlainRecord({})).toBe(true);
    expect(isPlainRecord(Object.create(null))).toBe(true);
    expect(isPlainRecord(JSON.parse('{"__proto__":{"polluted":true}}'))).toBe(true);
  });

  it.each([
    null, undefined, [], 1, 'text', true, new Date(), new Map(), new Set(), /test/,
    Object.create({ inherited: true }), () => undefined,
  ])('rejects non-record input %#', (value) => {
    expect(isPlainRecord(value)).toBe(false);
    expect(sanitizeSnapshot(value)).toMatchObject({ ok: false, dropped: 1 });
  });
});

describe('remapLegacyPassId', () => {
  it('remaps frozen legacy IDs only and can be disabled at the snapshot boundary', () => {
    expect(remapLegacyPassId(legacyId)).toBe(stableId);
    for (const id of [stableId, 'u_01', 'u12345', 'unknown99_01', 'n01_001', '__proto__', 'toString']) {
      expect(remapLegacyPassId(id)).toBe(id);
    }
    expect(clean({ statuses: { [legacyId]: {} } }, { remapLegacyIds: false }).snapshot.statuses)
      .toEqual({ [legacyId]: EMPTY_STATUS });
  });
});

describe('sanitizeImage in node without a DOM', () => {
  it.each(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp'])('accepts raster %s data URLs', (format) => {
    const src = `data:image/${format};base64,AAAA`;
    expect(sanitizeImage(src)).toBe(src);
  });

  it.each([
    '/assets/card.webp', '/assets/干员/阿米娅.PNG', '/assets/icon.ico',
    'data:image/png;base64,AA==', 'data:image/jpeg;base64,AAA=',
  ])('accepts %s', (src) => {
    expect(sanitizeImage(src)).toBe(src);
  });

  it('decodes valid bundled paths', () => {
    expect(sanitizeImage('/assets/%E9%98%BF%E7%B1%B3%E5%A8%85.webp')).toBe('/assets/阿米娅.webp');
  });

  it.each([
    undefined, null, 1, true, {}, [], '', ' ',
    'https://example.com/a.png', 'http://example.com/a.png', '//example.com/a.png',
    'javascript:alert(1)', 'file:///tmp/a.png', 'blob:https://example.com/id',
    'data:image/svg+xml;base64,AAAA', 'data:image/svg+xml,<svg/>', 'data:text/html;base64,AAAA',
    'data:image/png;base64,', 'data:image/png;base64,A', 'data:image/png;base64,AA',
    'data:image/png;base64,AAAA=', 'data:image/png;base64,AA==\n', 'data:image/png;base64,!!!!',
    'assets/a.png', '/other/a.png', '/assets/a.svg', '/assets/a.html', '/assets/a.webp?x=1',
    '/assets/a.webp#hash', '/assets/../a.png', '/assets/./a.png', '/assets//a.png',
    '//assets/a.png', '/assets/a.png/', '/assets\\a.png', '/assets/%2e%2e/a.png',
    '/assets/%252e%252e/a.png', '/assets/%5ca.png', '/assets/%00a.png', '/assets/%7fa.png',
    '/assets/a%3f.png', '/assets/a%23.png', '/assets/%xx.png', '/assets/a\n.png',
    'https://localhost/assets/a.png', 'capacitor://localhost/assets/a.png',
    '/_capacitor_file_/data/app/userart/a.webp',
  ])('rejects unsafe or malformed source %#', (src) => {
    expect(sanitizeImage(src)).toBeNull();
  });

  it.each(['https:', 'http:', 'capacitor:'])('allows only same-origin local images under %s', (protocol) => {
    vi.stubGlobal('window', { location: new URL(`${protocol}//localhost/`) });
    const path = '/_capacitor_file_/data/app/userart/a.webp';
    expect(sanitizeImage(path)).toBe(path);
    expect(sanitizeImage(`${protocol}//localhost${path}`)).toBe(path);
    expect(sanitizeImage(`${protocol}//localhost/assets/a.png`)).toBe('/assets/a.png');
    expect(sanitizeImage(`${protocol}//localhost:3000${path}`)).toBeNull();
    expect(sanitizeImage(`${protocol === 'http:' ? 'https:' : 'http:'}//localhost${path}`)).toBeNull();
    for (const src of [
      '/_capacitor_file_/data/app/private/a.webp', '/_capacitor_file_/data/app/userart/a.svg',
      '/_capacitor_file_/data/app/userart/../a.webp', '/_capacitor_file_/data/app/userart/a.webp?q=1',
      '/_capacitor_file_/data/app/userart/nested/a.webp',
    ]) expect(sanitizeImage(src)).toBeNull();
  });

  it('does not trust localhost URLs or native paths from a remote page', () => {
    vi.stubGlobal('window', { location: new URL('https://example.com/') });
    expect(sanitizeImage('https://localhost/assets/a.png')).toBeNull();
    expect(sanitizeImage('/_capacitor_file_/data/app/userart/a.webp')).toBeNull();
  });
});

describe('sanitizeSnapshot', () => {
  it.each([{}, { version: 9 }, { exportedAt: '2026-01-01' }, { filters: {} }, { statuses: [] }])(
    'rejects snapshots with no recognized section %#', (raw) => {
      expect(sanitizeSnapshot(raw)).toMatchObject({ ok: false });
    },
  );

  it.each(['series', 'operators', 'passes', 'shelves'])('accepts an empty %s array', (section) => {
    expect(clean({ [section]: [] })).toEqual({
      ok: true, snapshot: { version: 0, [section]: [] }, dropped: 0,
    });
  });

  it.each(['statuses', 'overrides', 'customItems'])('accepts an empty %s record', (section) => {
    expect(clean({ [section]: {} })).toEqual({
      ok: true, snapshot: { version: 0, [section]: {} }, dropped: 0,
    });
  });

  it('whitelists fields, counts discarded fields and fills defaults without counting omissions', () => {
    expect(clean({ statuses: { p: { extra: true } }, unknown: true })).toEqual({
      ok: true, snapshot: { version: 0, statuses: { p: EMPTY_STATUS } }, dropped: 2,
    });
    expect(clean({ settings: {} })).toEqual({
      ok: true, snapshot: { version: 0, settings: DEFAULT_SETTINGS }, dropped: 0,
    });
  });

  it.each([
    { value: -1, expected: 0, dropped: 1 },
    { value: 0, expected: 0, dropped: 0 },
    { value: 1, expected: 1, dropped: 0 },
    { value: 2.6, expected: 3, dropped: 1 },
    { value: 99, expected: 99, dropped: 0 },
    { value: 100, expected: 99, dropped: 1 },
    { value: NaN, expected: 0, dropped: 1 },
    { value: Infinity, expected: 0, dropped: 1 },
    { value: -Infinity, expected: 0, dropped: 1 },
    { value: '4', expected: 0, dropped: 1 },
    { value: null, expected: 0, dropped: 1 },
  ])('normalizes status count $value', ({ value, expected, dropped }) => {
    expect(clean({ statuses: { p: { count: value } } })).toEqual({
      ok: true,
      snapshot: { version: 0, statuses: { p: { ...EMPTY_STATUS, count: expected, unlocked: expected > 0 } } },
      dropped,
    });
  });

  it('converts old unlocked flags, reconciles counts/dates, and preserves image omission versus null', () => {
    const result = clean({ statuses: {
      legacy: { unlocked: true },
      zero: { count: 0, unlocked: true, unlockedAt: '2026-01-01', image: null },
      invalid: { count: 2, unlocked: false, favorite: 'yes', unlockedAt: 'not a date', note: 42 },
      image: { image: '/assets/a.png' },
    } });
    expect(result.snapshot.statuses).toEqual({
      legacy: { ...EMPTY_STATUS, count: 1, unlocked: true },
      zero: { ...EMPTY_STATUS, image: null },
      invalid: { ...EMPTY_STATUS, count: 2, unlocked: true },
      image: { ...EMPTY_STATUS, image: '/assets/a.png' },
    });
    expect(result.snapshot.statuses?.legacy).not.toHaveProperty('image');
    expect(result.dropped).toBe(5);
  });

  it('sanitizes every catalog section, overrides, settings, pages and custom items', () => {
    const result = clean({
      version: -4, exportedAt: 'invalid',
      series: [null, { id: 's', name: 7, type: 'constructor', order: Infinity,
        parentId: '__proto__', variantTypes: ['elite1', 'elite1', 'prototype', 9] }],
      operators: [[], { id: 'op', rarity: 7, className: 9, faction: false, avatar: 'https://bad/a.png' }],
      passes: [true, { id: 'p', seriesId: 'constructor', operatorId: 'toString',
        variantType: 'prototype', image: 'javascript:alert(1)', imageSource: 'official', imageVerified: true }],
      overrides: { p: { seriesId: '__proto__', variantType: 'constructor', variantLabel: 1, injected: true } },
      settings: { theme: 'constructor', defaultView: [], hideMeta: 'false' },
      shelves: [null, { id: 'shelf', title: '', cards: [null, { passId: 'p', qty: 0 },
        { passId: 'p', qty: 100 }, { passId: '__proto__', qty: 1 }], createdAt: -1, expanded: 'no', notesOpen: 1 }],
      customItems: {
        u1: { id: 'u1', name: '', image: 'data:image/svg+xml;base64,AAAA', note: false, createdAt: Infinity },
        u2: { id: 'u3' }, notCustom: { id: 'notCustom' },
      },
    });
    expect(result.snapshot).toEqual({
      version: 0,
      series: [{ id: 's', code: 's', name: 's', type: 'other', order: 0, parentId: null, variantTypes: ['elite1'] }],
      operators: [{ id: 'op', name: 'op', rarity: null, className: '', faction: '', avatar: null }],
      passes: [{ id: 'p', seriesId: null, operatorId: '', variantType: 'other', variantLabel: '其他',
        number: '', image: null, imageSource: 'none', imageVerified: false }],
      overrides: { p: {} }, settings: DEFAULT_SETTINGS,
      shelves: [{ id: 'shelf', title: '未命名', cards: [{ passId: 'p', qty: 99 }],
        createdAt: 0, expanded: true, notesOpen: false }],
      customItems: { u1: { id: 'u1', name: '自定义物品', image: null, note: '', createdAt: 0 } },
    });
    expect(result.dropped).toBeGreaterThan(30);
  });

  it.each(unsafeKeys)('rejects unsafe identifier %j at every ID and reference boundary', (key) => {
    const result = clean({
      series: [{ id: key }, { id: 'valid', parentId: key, type: key, variantTypes: [key] }],
      operators: [{ id: key }], passes: [{ id: key }],
      statuses: { [key]: { count: 1 } }, overrides: { [key]: { seriesId: 'valid' } },
      shelves: [{ id: key }, { id: 'shelf', cards: [{ passId: key, qty: 1 }] }],
      customItems: { [key]: { id: key } },
    });
    expect(result.snapshot).toEqual({
      version: 0,
      series: [{ id: 'valid', code: 'valid', name: 'valid', type: 'other', order: 0,
        parentId: null, variantTypes: [] }],
      operators: [], passes: [], statuses: {}, overrides: {}, customItems: {},
      shelves: [{ id: 'shelf', title: '未命名', cards: [], createdAt: 0 }],
    });
    expect(result.dropped).toBeGreaterThan(0);
    expect(Object.getPrototypeOf(result.snapshot.statuses)).toBe(Object.prototype);
    expect(Object.prototype).not.toHaveProperty('polluted');
  });

  it.each([false, true])('prefers canonical IDs over legacy collisions regardless of order (reverse=%s)', (reverse) => {
    const entries: [string, number][] = [[legacyId, 1], [stableId, 7]];
    if (reverse) entries.reverse();
    const result = clean({
      passes: entries.map(([id, count]) => ({ id, number: String(count) })),
      statuses: Object.fromEntries(entries.map(([id, count]) => [id, { count }])),
      overrides: Object.fromEntries(entries.map(([id, count]) => [id, { variantLabel: String(count) }])),
      shelves: [{ id: 's', cards: entries.map(([passId, qty]) => ({ passId, qty })) }],
    });
    expect(result.snapshot.passes).toHaveLength(1);
    expect(result.snapshot.passes?.[0]).toMatchObject({ id: stableId, number: '7' });
    expect(result.snapshot.statuses).toEqual({ [stableId]: { ...EMPTY_STATUS, count: 7, unlocked: true } });
    expect(result.snapshot.overrides).toEqual({ [stableId]: { variantLabel: '7' } });
    expect(result.snapshot.shelves?.[0].cards).toEqual([{ passId: stableId, qty: 7 }]);
    expect(result.dropped).toBe(3);
  });

  it('keeps the last duplicate catalog/page ID and converts v6 passIds with quantities', () => {
    const result = clean({
      series: [{ id: 's', name: 'old' }, { id: 's', name: 'new' }],
      operators: [{ id: 'op', name: 'old' }, { id: 'op', name: 'new' }],
      passes: [{ id: 'p', number: 'old' }, { id: 'p', number: 'new' }],
      shelves: [{ id: 'shelf', title: 'old' }, { id: 'shelf', title: 'new',
        passIds: [legacyId, stableId, 'u_01', 'u_01'] }],
    });
    expect(result.snapshot.series).toHaveLength(1);
    expect(result.snapshot.series?.[0].name).toBe('new');
    expect(result.snapshot.operators).toHaveLength(1);
    expect(result.snapshot.operators?.[0].name).toBe('new');
    expect(result.snapshot.passes).toHaveLength(1);
    expect(result.snapshot.passes?.[0].number).toBe('new');
    expect(result.snapshot.shelves).toEqual([{
      id: 'shelf', title: 'new', createdAt: 0,
      cards: [{ passId: stableId, qty: 1 }, { passId: 'u_01', qty: 2 }],
    }]);
    expect(result.dropped).toBe(4);
  });

  it('returns detached data without mutating input and is idempotent', () => {
    const raw = {
      version: 9, exportedAt: '2026-01-01T00:00:00.000Z',
      series: [{ id: 's', description: '描述', releaseDate: null, parentId: null, variantTypes: ['custom'] }],
      operators: [{ id: 'op', rarity: 6, className: null, faction: null, avatar: '/assets/a.png' }],
      passes: [{ id: 'p', operatorId: 'op', image: '/assets/a.png', imageSource: 'official', imageVerified: true }],
      statuses: { p: { count: 2, unlocked: true, unlockedAt: '2026-01-01', image: null } },
      overrides: { p: { seriesId: null, variantType: 'custom', variantLabel: '自定义款' } },
      shelves: [{ id: 'page', cards: [{ passId: 'u_01', qty: 2 }], createdAt: 123, expanded: false, notesOpen: true }],
      customItems: { u_01: { id: 'u_01', name: '物品', image: 'data:image/png;base64,AAAA', note: '备注', createdAt: 123 } },
      settings: { theme: 'rhine', defaultView: 'avatar', hideMeta: false },
    };
    const before = structuredClone(raw);
    const result = clean(raw);
    expect(result.dropped).toBe(0);
    expect(clean(result.snapshot)).toEqual(result);
    expect(raw).toEqual(before);
    expect(result.snapshot.shelves).not.toBe(raw.shelves);
    expect(result.snapshot.shelves?.[0].cards).not.toBe(raw.shelves[0].cards);
    expect(result.snapshot.statuses?.p).not.toBe(raw.statuses.p);
    expect(result.snapshot.customItems?.u_01).not.toBe(raw.customItems.u_01);
  });
});
