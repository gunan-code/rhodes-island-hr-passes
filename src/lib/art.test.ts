import { describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
}));

describe('art path helpers', () => {
  it('derives thumb, detail, and avatar paths for bundled assets', async () => {
    const { avatarSrc, avatarSources, detailSources, detailSrc, listSources, thumbSrc } =
      await import('./art');
    const bundled = '/assets/passes/n20_02.png';
    expect(thumbSrc(bundled)).toBe('/assets/passes/thumbs/n20_02.webp');
    expect(detailSrc(bundled)).toBe('/assets/passes/art/n20_02.webp');
    expect(avatarSrc(bundled)).toBe('/assets/passes/avatars/n20_02.webp');
    expect(listSources(bundled)).toEqual(['/assets/passes/thumbs/n20_02.webp', bundled]);
    expect(detailSources(bundled)).toEqual([
      '/assets/passes/art/n20_02.webp',
      '/assets/passes/thumbs/n20_02.webp',
      bundled,
    ]);
    expect(avatarSources(bundled)).toEqual([
      '/assets/passes/avatars/n20_02.webp',
      '/assets/passes/thumbs/n20_02.webp',
      bundled,
    ]);
  });

  it('keeps user images untouched and handles null safely', async () => {
    const { avatarSources, avatarSrc, listSources } = await import('./art');
    const dataUrl = 'data:image/webp;base64,AAAA';
    expect(avatarSrc(null)).toBeNull();
    expect(avatarSrc(dataUrl)).toBeNull();
    expect(avatarSources(null)).toEqual([]);
    expect(avatarSources(dataUrl)).toEqual([dataUrl]);
    expect(listSources(dataUrl)).toEqual([dataUrl]);
  });
});
