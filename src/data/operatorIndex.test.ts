import { describe, expect, it } from 'vitest';
import { findOperatorMeta, operatorAliases } from './operatorIndex';
import { operators } from './operators';
import { passes } from './passes';
import { seriesSource } from './passSource';

describe('Mechanist metadata normalization', () => {
  it('resolves the whitelist name to the existing Chinese metadata', () => {
    expect(operatorAliases.Mechanist).toBe('机械师');
    expect(findOperatorMeta('Mechanist')).toBe(findOperatorMeta('机械师'));
    expect(findOperatorMeta('Mechanist')).toEqual({
      name: '机械师', rarity: 6, className: '重装', faction: '罗德岛',
    });
  });

  it('joins whitelist and issue 56 passes under a single operator', () => {
    expect(passes.filter((pass) => pass.operatorId === '机械师').map((pass) => pass.id)).toEqual([
      'n56:机械师:elite1', 'n56:机械师:elite2', 'wl1:机械师:whitelist',
    ]);
    expect(passes.some((pass) => pass.operatorId === 'Mechanist')).toBe(false);
    expect(operators.filter((operator) => operator.name === '机械师')).toHaveLength(1);
    expect(operators.some((operator) => operator.id === 'Mechanist')).toBe(false);
  });

  it('preserves the source whitelist order and fourth card number', () => {
    expect(seriesSource.find((series) => series.id === 'wl1')?.operators).toEqual([
      'ACE', 'Scout', 'Misery', 'Mechanist', 'Outcast', 'Mantra',
    ]);
    expect(passes.find((pass) => pass.id === 'wl1:机械师:whitelist')?.number).toBe('004');
  });

  it('preserves catalog totals, images and unique operator identities', () => {
    expect(passes).toHaveLength(989);
    expect(passes.filter((pass) => pass.image)).toHaveLength(819);
    expect(new Set(passes.map((pass) => pass.id)).size).toBe(passes.length);
    expect(new Set(operators.map((operator) => operator.id)).size).toBe(operators.length);
    expect(new Set(operators.map((operator) => operator.name)).size).toBe(operators.length);
  });
});
