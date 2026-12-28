import { describe, expect, it } from 'vitest';
import type { Catalog, Filters, Pass, PassStatus } from '@/types';
import { DEFAULT_FILTERS, UNKNOWN_SERIES_ID } from '@/types';
import {
  applyFilters, buildRows, EMPTY_STATUS, overall, progressBy, totalCopies,
} from './stats';

const pass = (id: string, patch: Partial<Pass> = {}): Pass => ({
  id, seriesId: 'normal', operatorId: 'amiya', variantType: 'elite1',
  variantLabel: '精一', number: id, image: null, imageSource: 'none',
  imageVerified: false, ...patch,
});

const catalog: Catalog = {
  series: [
    { id: 'normal', code: '#01', name: '第一弹', type: 'normal', order: 1 },
    { id: 'music', code: 'MUSIC-02', name: '音律联觉', type: 'music', order: 2 },
  ],
  operators: [
    { id: 'amiya', name: '阿米娅', rarity: 5, className: '术师', faction: '罗德岛' },
    { id: 'W', name: '维什戴尔', rarity: 6, className: '狙击', faction: '巴别塔' },
  ],
  passes: [
    pass('first', { number: '001' }),
    pass('second', { operatorId: 'W', variantType: 'elite2', variantLabel: '精二' }),
    pass('third', { seriesId: 'music', variantType: 'music', variantLabel: '音律款' }),
    pass('unassigned', { seriesId: null, operatorId: 'missing' }),
    pass('dangling', { seriesId: 'missing', operatorId: 'missing' }),
  ],
};

const statuses: Record<string, PassStatus> = {
  // count is authoritative even if a legacy unlocked flag disagrees.
  first: { ...EMPTY_STATUS, count: 3, favorite: true, note: 'Gift from FRIEND' },
  second: { ...EMPTY_STATUS, unlocked: true, count: 0 },
  third: { ...EMPTY_STATUS, unlocked: true, count: 1 },
};

const rows = () => buildRows(catalog, statuses);
const ids = (filtered: ReturnType<typeof rows>) => filtered.map((row) => row.pass.id);

describe('buildRows', () => {
  it('joins by IDs in catalog order and supplies missing status and references', () => {
    const result = rows();
    expect(ids(result)).toEqual(['first', 'second', 'third', 'unassigned', 'dangling']);
    expect(result[0]).toEqual({
      pass: catalog.passes[0], operator: catalog.operators[0],
      series: catalog.series[0], status: statuses.first,
    });
    expect(result[0].pass).not.toBe(catalog.passes[0]);
    expect(result[0].status).toBe(statuses.first);
    for (const row of result.slice(3)) {
      expect(row.operator).toBeNull();
      expect(row.series).toBeNull();
      expect(row.status).toBe(EMPTY_STATUS);
    }
  });

  it('applies overrides before joining without changing catalog or user state', () => {
    const before = structuredClone({ catalog, statuses });
    const overrides = {
      first: { seriesId: 'music', variantType: 'limited', variantLabel: '限定' },
      second: { seriesId: null },
      unrelated: { seriesId: 'music' },
    };
    const result = buildRows(catalog, statuses, overrides);
    expect(result[0].series).toBe(catalog.series[1]);
    expect(result[0].pass).toEqual({ ...catalog.passes[0], ...overrides.first });
    expect(result[1].pass.seriesId).toBeNull();
    expect(result[1].series).toBeNull();
    expect(result).toHaveLength(catalog.passes.length);
    expect({ catalog, statuses }).toEqual(before);
    result[0].pass.variantLabel = 'changed row';
    expect(catalog.passes[0].variantLabel).toBe('精一');
    expect(overrides.first.variantLabel).toBe('限定');
  });

  it('ignores orphan statuses and handles an empty catalog', () => {
    expect(buildRows({ series: [], operators: [], passes: [] }, statuses)).toEqual([]);
    expect(buildRows(catalog, { orphan: { ...EMPTY_STATUS, count: 99 } }))
      .toHaveLength(catalog.passes.length);
  });
});

describe('applyFilters', () => {
  const cases: { name: string; filter: Partial<Filters>; expected: string[] }[] = [
    { name: 'defaults', filter: {}, expected: ['first', 'second', 'third', 'unassigned', 'dangling'] },
    { name: 'owned count rather than unlocked', filter: { status: 'unlocked' }, expected: ['first', 'third'] },
    { name: 'zero or missing count', filter: { status: 'locked' }, expected: ['second', 'unassigned', 'dangling'] },
    { name: 'favorite', filter: { favoriteOnly: true }, expected: ['first'] },
    { name: 'series type', filter: { seriesType: 'music' }, expected: ['third'] },
    { name: 'series ID', filter: { seriesId: 'normal' }, expected: ['first', 'second'] },
    { name: 'unknown series sentinel', filter: { seriesId: UNKNOWN_SERIES_ID }, expected: ['unassigned'] },
    { name: 'dangling series ID is not unassigned', filter: { seriesId: 'missing' }, expected: ['dangling'] },
    { name: 'variant', filter: { variantType: 'elite2' }, expected: ['second'] },
    { name: 'rarity', filter: { rarity: 5 }, expected: ['first', 'third'] },
    { name: 'class', filter: { className: '狙击' }, expected: ['second'] },
    { name: 'faction', filter: { faction: '罗德岛' }, expected: ['first', 'third'] },
    { name: 'absent series type', filter: { seriesType: 'nonexistent' }, expected: [] },
    { name: 'absent series ID', filter: { seriesId: 'nonexistent' }, expected: [] },
    { name: 'absent variant', filter: { variantType: 'nonexistent' }, expected: [] },
    { name: 'absent rarity', filter: { rarity: 1 }, expected: [] },
    { name: 'absent class', filter: { className: 'nonexistent' }, expected: [] },
    { name: 'absent faction', filter: { faction: 'nonexistent' }, expected: [] },
    { name: 'operator name', filter: { keyword: '阿米娅' }, expected: ['first', 'third'] },
    { name: 'operator ID, whitespace and case', filter: { keyword: '  AMIYA  ' }, expected: ['first', 'third'] },
    { name: 'series name', filter: { keyword: '第一弹' }, expected: ['first', 'second'] },
    { name: 'series code', filter: { keyword: 'music-02' }, expected: ['third'] },
    { name: 'variant label', filter: { keyword: '精二' }, expected: ['second'] },
    { name: 'pass number', filter: { keyword: '001' }, expected: ['first'] },
    { name: 'user note', filter: { keyword: ' friend ' }, expected: ['first'] },
    { name: 'no keyword hit', filter: { keyword: 'not present' }, expected: [] },
    { name: 'blank keyword', filter: { keyword: ' \t ' }, expected: ['first', 'second', 'third', 'unassigned', 'dangling'] },
    {
      name: 'all conditions intersect',
      filter: {
        status: 'unlocked', favoriteOnly: true, seriesType: 'normal', seriesId: 'normal',
        variantType: 'elite1', rarity: 5, className: '术师', faction: '罗德岛', keyword: 'gift',
      },
      expected: ['first'],
    },
    { name: 'contradictory conditions', filter: { status: 'locked', favoriteOnly: true }, expected: [] },
  ];

  it.each(cases)('$name', ({ filter, expected }) => {
    const source = rows();
    const before = structuredClone(source);
    const filters = { ...DEFAULT_FILTERS, ...filter };
    expect(ids(applyFilters(source, filters))).toEqual(expected);
    expect(source).toEqual(before);
    expect(filters).toEqual({ ...DEFAULT_FILTERS, ...filter });
  });

  it('filters on the effective overridden series and variant', () => {
    const source = buildRows(catalog, statuses, {
      first: { seriesId: null, variantType: 'custom', variantLabel: '自订款' },
    });
    expect(ids(applyFilters(source, {
      ...DEFAULT_FILTERS, seriesId: UNKNOWN_SERIES_ID, variantType: 'custom', keyword: '自订款',
    }))).toEqual(['first']);
  });

  it('supports old statuses without count and empty input', () => {
    const legacy = { unlocked: true, favorite: false, unlockedAt: null, note: '' } as PassStatus;
    const source = buildRows(catalog, { first: legacy });
    expect(ids(applyFilters(source, { ...DEFAULT_FILTERS, status: 'unlocked' }))).toEqual(['first']);
    expect(applyFilters([], DEFAULT_FILTERS)).toEqual([]);
  });
});

describe('progressBy', () => {
  it('counts owned kinds, not copies, skips null keys, and preserves group order', () => {
    const source = rows();
    const before = structuredClone(source);
    expect(progressBy(source, (row) => row.pass.seriesId)).toEqual([
      { key: 'normal', progress: { total: 2, owned: 1, percent: 50 } },
      { key: 'music', progress: { total: 1, owned: 1, percent: 100 } },
      { key: 'missing', progress: { total: 1, owned: 0, percent: 0 } },
    ]);
    expect(overall(source)).toEqual({ total: 5, owned: 2, percent: 40 });
    expect(totalCopies(source)).toBe(4);
    expect(source).toEqual(before);
  });

  it('rounds percentages to one decimal and supports legacy unlocked statuses', () => {
    const legacy = { unlocked: true, favorite: false, unlockedAt: null, note: '' } as PassStatus;
    const source = buildRows(catalog, { first: legacy });
    expect(progressBy(source.slice(0, 3), () => 'all')).toEqual([
      { key: 'all', progress: { total: 3, owned: 1, percent: 33.3 } },
    ]);
  });

  it('retains empty-string and prototype-like group keys safely', () => {
    const source = rows().slice(0, 3);
    expect(progressBy(source, () => '')).toEqual([
      { key: '', progress: { total: 3, owned: 2, percent: 66.7 } },
    ]);
    for (const key of ['__proto__', 'constructor', 'toString']) {
      expect(progressBy(source, () => key)).toEqual([
        { key, progress: { total: 3, owned: 2, percent: 66.7 } },
      ]);
    }
  });

  it('returns no groups for empty input or excluded rows', () => {
    expect(progressBy([], () => 'all')).toEqual([]);
    expect(progressBy(rows(), () => null)).toEqual([]);
    expect(overall([])).toEqual({ total: 0, owned: 0, percent: 0 });
  });
});
