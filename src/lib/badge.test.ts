import { describe, expect, it } from 'vitest';
import { badgeStyle } from './badge';

describe('badgeStyle', () => {
  it.each([
    ['normal', 'slate'], ['other', 'slate'], ['sp', 'violet'],
    ['music', 'pink'], ['collab', 'sky'], ['carnival', 'amber'],
    ['integrated', 'emerald'], ['elite1', 'indigo'], ['elite2', 'violet'],
    ['limited', 'rose'], ['artbook', 'teal'], ['elite', 'emerald'],
    ['april', 'rose'], ['gift', 'pink'], ['honor', 'sky'], ['unknown', 'slate'],
  ])('preserves the known style for %s', (key, label) => {
    expect(badgeStyle(key).label).toBe(label);
  });

  it.each(['', 'custom-variant', '自定义款式', 'toString', '__proto__', 'constructor', 'hasOwnProperty', 'valueOf'])(
    'returns a stable, complete palette style for unknown or inherited key %j', (key) => {
      const style = badgeStyle(key);
      expect(style).toEqual({
        label: expect.any(String), dot: expect.any(String), solid: expect.any(String),
        soft: expect.any(String), text: expect.any(String), gradient: expect.any(String),
      });
      expect(badgeStyle(key)).toBe(style);
      const palette = ['normal', 'sp', 'music', 'collab', 'carnival', 'integrated', 'limited', 'elite1', 'artbook']
        .map(badgeStyle);
      expect(palette).toContain(style);
    },
  );

  it('hashes inherited names instead of treating them as known keys', () => {
    expect(badgeStyle('toString')).toBe(badgeStyle('music'));
    expect(badgeStyle('__proto__')).toBe(badgeStyle('music'));
    expect(badgeStyle('constructor')).toBe(badgeStyle('carnival'));
  });
});
