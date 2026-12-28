import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import type { CustomItem, Pass, Snapshot } from '@/types';
import { EMPTY_STATUS } from '@/lib/stats';
import { deleteUserArt, readUserArt, saveUserArt, userArtPathOf } from '@/lib/userImage';
import { useStore } from './useStore';

const mock = vi.hoisted(() => {
  const files = new Map<string, string>();
  const storage = new Map<string, string>();
  const window = {
    location: new URL('https://localhost/'),
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value); },
      removeItem: (key: string) => { storage.delete(key); },
    },
  };
  vi.stubGlobal('window', window);
  return { files, storage, window };
});
vi.mock('@capacitor/core', () => ({ Capacitor: {
  isNativePlatform: vi.fn(() => true),
  convertFileSrc: (uri: string) => uri.replace('file://', 'https://localhost/_capacitor_file_'),
} }));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA', Cache: 'CACHE' },
  Filesystem: {
    readFile: vi.fn(async ({ path }: { path: string }) => {
      const data = mock.files.get(path);
      if (!data) throw new Error('not found');
      return { data };
    }),
    writeFile: vi.fn(async ({ path, data }: { path: string; data: string }) => {
      mock.files.set(path, data);
      return { uri: `file:///data/app/files/${path}` };
    }),
    deleteFile: vi.fn(async ({ path }: { path: string }) => { mock.files.delete(path); }),
  },
}));

const png = 'data:image/png;base64,AAAA';
const webp = 'data:image/webp;base64,BBBB';
const source = (path = 'userart/shared.webp') => `/_capacitor_file_/data/app/files/${path}`;
const status = (image: string) => ({ ...EMPTY_STATUS, count: 3, unlocked: true, favorite: true, note: '进度', image });
const item = (id: string, image: string): CustomItem => ({ id, name: id, image, note: '', createdAt: 1 });
const pass = (id: string, image: string): Pass => ({
  id, image, operatorId: 'op', seriesId: null, variantType: 'other', variantLabel: '其他', number: '',
  imageSource: 'user', imageVerified: false,
});
const seed = (path = 'userart/shared.webp', data = 'BBBB') => {
  mock.files.set(path, data);
  return source(path);
};

beforeEach(() => {
  mock.files.clear();
  mock.storage.clear();
  vi.stubGlobal('window', mock.window);
  vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
  useStore.setState(useStore.getInitialState(), true);
});

describe('portable user image snapshots', () => {
  it('embeds all user images once, keeps bundled paths, and restores after reset into fresh private files', async () => {
    const shared = seed();
    const catalogArt = seed('userart/catalog.png', 'AAAA');
    const catalog = { ...useStore.getState().catalog,
      passes: [...useStore.getState().catalog.passes, pass('external', catalogArt)],
      operators: [{ id: 'op', name: 'Op', rarity: null, className: null, faction: null, avatar: catalogArt }],
    };
    useStore.setState({
      catalog, catalogSource: 'imported', statuses: { p: status(shared), bundled: status('/assets/passes/card.webp') },
      customItems: { u1: item('u1', `https://localhost${shared}`) },
      shelves: ['s1', 's2'].map((id) => ({ id, title: id, cards: [{ passId: 'u1', qty: 2 }], createdAt: 1 })),
    });
    const before = useStore.getState();
    const raw = await before.exportSnapshot();
    const backup = JSON.parse(raw) as Snapshot;
    expect(backup.statuses?.p.image).toBe(webp);
    expect(backup.customItems?.u1.image).toBe(webp);
    expect(backup.passes?.find((p) => p.id === 'external')?.image).toBe(png);
    expect(backup.operators?.[0].avatar).toBe(png);
    expect(backup.statuses?.bundled.image).toBe('/assets/passes/card.webp');
    expect(Filesystem.readFile).toHaveBeenCalledTimes(2);
    expect(Filesystem.readFile).toHaveBeenCalledWith({ path: 'userart/shared.webp', directory: Directory.Data });
    expect(useStore.getState()).toBe(before);
    expect(before.statuses.p.image).toBe(shared);

    before.resetAll();
    expect(mock.files.has('userart/catalog.png')).toBe(false);
    expect(mock.files.has('userart/shared.webp')).toBe(true);
    const listener = vi.fn();
    const unsubscribe = useStore.subscribe(listener);
    const result = await useStore.getState().importSnapshot(raw);
    unsubscribe();
    expect(result.ok).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    const restored = useStore.getState();
    const restoredImage = restored.statuses.p.image!;
    expect(restoredImage).not.toBe(shared);
    expect(userArtPathOf(restoredImage)).toMatch(/^userart\/[^/]+\.webp$/);
    expect(restored.customItems.u1.image).toBe(restoredImage);
    expect(restored.statuses.p).toMatchObject({ count: 3, note: '进度', favorite: true });
    expect(restored.shelves).toEqual(before.shelves);
    expect(restored.catalog.operators.find((op) => op.id === 'op')?.avatar).toBe(restored.catalog.passes.find((p) => p.id === 'external')?.image);
    expect(Filesystem.writeFile).toHaveBeenCalledTimes(2);
    expect(mock.files.has('userart/shared.webp')).toBe(false);
    expect(JSON.parse(await restored.exportSnapshot())).toMatchObject({ statuses: backup.statuses, customItems: backup.customItems });
  });

  it('captures a detached export before asynchronous reads complete', async () => {
    useStore.setState({ statuses: { p: status(seed()) } });
    let resolve!: (value: { data: string }) => void;
    vi.mocked(Filesystem.readFile).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    const pending = useStore.getState().exportSnapshot();
    useStore.getState().setNote('p', 'new note');
    resolve({ data: 'BBBB' });
    const backup = JSON.parse(await pending) as Snapshot;
    expect(backup.statuses?.p.note).toBe('进度');
    expect(useStore.getState().statuses.p.note).toBe('new note');
  });

  it('keeps browser data URLs without filesystem calls', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    const result = await useStore.getState().importSnapshot(JSON.stringify({ statuses: { p: status(png) } }));
    expect(result.ok).toBe(true);
    expect(useStore.getState().statuses.p.image).toBe(png);
    expect(JSON.parse(await useStore.getState().exportSnapshot())).toMatchObject({ statuses: { p: { image: png } } });
    expect(Filesystem.readFile).not.toHaveBeenCalled();
    expect(Filesystem.writeFile).not.toHaveBeenCalled();
  });

  it('does not read built-in images even when re-exporting an imported catalog', async () => {
    useStore.setState({ catalogSource: 'imported' });
    const backup = JSON.parse(await useStore.getState().exportSnapshot()) as Snapshot;
    expect(backup.passes).toEqual(useStore.getState().catalog.passes);
    expect(Filesystem.readFile).not.toHaveBeenCalled();
  });

  it('rejects a missing user image instead of exporting an incomplete backup', async () => {
    useStore.setState({ statuses: { p: status(source()) } });
    await expect(useStore.getState().exportSnapshot()).rejects.toThrow('无法读取用户图片');
    expect(Filesystem.writeFile).not.toHaveBeenCalled();
  });

  it('restores legacy paths on the original device, but rejects missing paths and browser-only imports', async () => {
    const raw = JSON.stringify({ statuses: { p: status(seed()) } });
    expect((await useStore.getState().importSnapshot(raw)).ok).toBe(true);
    mock.files.clear();
    const before = useStore.getState();
    const missing = await before.importSnapshot(raw);
    expect(missing.ok).toBe(false);
    expect(missing.message).toContain('旧路径备份不能换机恢复');
    expect(useStore.getState()).toBe(before);
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    expect((await before.importSnapshot(raw)).ok).toBe(false);
    vi.stubGlobal('window', { ...mock.window, location: new URL('https://example.test') });
    expect((await before.importSnapshot(raw)).message).toContain('原设备');
  });

  it('rolls back every new file including a partially failed write without modifying store or persistence', async () => {
    const before = useStore.getState();
    const persisted = mock.storage.get('arknights-pass-collection');
    vi.mocked(Filesystem.writeFile)
      .mockImplementationOnce(async ({ path, data }) => {
        mock.files.set(path, data as string);
        return { uri: `file:///data/app/files/${path}` };
      })
      .mockImplementationOnce(async ({ path, data }) => {
        mock.files.set(path, data as string);
        throw new Error('disk full');
      });
    const result = await before.importSnapshot(JSON.stringify({ statuses: { p: status(png), q: status(webp) } }));
    expect(result.ok).toBe(false);
    expect(result.message).toContain('图片写入失败');
    expect(useStore.getState()).toBe(before);
    expect(mock.storage.get('arknights-pass-collection')).toBe(persisted);
    expect(mock.files.size).toBe(0);
    expect(Filesystem.deleteFile).toHaveBeenCalledTimes(2);
  });

  it('rolls back new files when reading a later legacy path fails', async () => {
    const before = useStore.getState();
    const result = await before.importSnapshot(JSON.stringify({ statuses: { p: status(png), q: status(source()) } }));
    expect(result.ok).toBe(false);
    expect(useStore.getState()).toBe(before);
    expect(mock.files.size).toBe(0);
    expect(Filesystem.deleteFile).toHaveBeenCalledTimes(1);
  });

  it('rejects concurrent imports and aborts if state changes while writing', async () => {
    let resolve!: (value: { uri: string }) => void;
    vi.mocked(Filesystem.writeFile).mockImplementationOnce(({ path, data }) => {
      mock.files.set(path, data as string);
      return new Promise((done) => { resolve = done; });
    });
    const raw = JSON.stringify({ statuses: { p: status(png) } });
    const pending = useStore.getState().importSnapshot(raw);
    expect((await useStore.getState().importSnapshot(raw)).message).toContain('正在导入');
    useStore.getState().setNote('local', 'keep');
    const edited = useStore.getState();
    resolve({ uri: `file:///data/app/files/${[...mock.files.keys()][0]}` });
    expect((await pending).message).toContain('数据已变化');
    expect(useStore.getState()).toBe(edited);
    expect(mock.files.size).toBe(0);
  });

  it('preserves progress on native image-only patches', async () => {
    useStore.setState({ statuses: { 'n01:阿米娅:elite1': status('/assets/passes/old.webp') } });
    const result = await useStore.getState().importSnapshot(JSON.stringify({ statuses: { n01_01: { image: png } } }));
    expect(result.ok).toBe(true);
    expect(useStore.getState().statuses['n01:阿米娅:elite1']).toMatchObject({ count: 3, favorite: true, note: '进度' });
    expect(Filesystem.writeFile).toHaveBeenCalledTimes(1);
  });
});

describe('reference-aware image collection', () => {
  it.each(['removeShelf', 'removeShelfCard', 'bumpShelfQty'] as const)('keeps two-page items until the last reference is removed via %s', (action) => {
    const image = seed();
    useStore.setState({ customItems: { u1: item('u1', image) }, shelves: ['a', 'b'].map((id) => ({
      id, title: id, createdAt: 1, cards: [{ passId: 'u1', qty: 1 }],
    })) });
    const remove = (id: string) => {
      const state = useStore.getState();
      if (action === 'removeShelf') state.removeShelf(id);
      else if (action === 'removeShelfCard') state.removeShelfCard(id, 'u1');
      else state.bumpShelfQty(id, 'u1', -1);
    };
    remove('a');
    expect(useStore.getState().customItems.u1).toBeDefined();
    expect(Filesystem.deleteFile).not.toHaveBeenCalled();
    remove('b');
    expect(useStore.getState().customItems.u1).toBeUndefined();
    expect(Filesystem.deleteFile).toHaveBeenCalledTimes(1);
    expect(Filesystem.deleteFile).toHaveBeenCalledWith({ path: 'userart/shared.webp', directory: Directory.Data });
  });

  it('does not delete files still referenced by another item, status, pass or operator', () => {
    const image = seed();
    useStore.setState({
      statuses: { p: status(image), q: status(`https://localhost${image}`) },
      customItems: { u1: item('u1', image), u2: item('u2', image) },
      shelves: [{ id: 's', title: 's', createdAt: 1, cards: [{ passId: 'u1', qty: 1 }, { passId: 'u2', qty: 1 }] }],
      catalogSource: 'imported',
      catalog: { series: [], passes: [pass('p', image)], operators: [{
        id: 'op', name: 'op', rarity: null, className: null, faction: null, avatar: image,
      }] },
    });
    useStore.getState().removeShelfCard('s', 'u1');
    useStore.getState().updateCustomItem('u2', { image: png });
    useStore.getState().setImage('p', null);
    useStore.getState().resetProgress();
    expect(Filesystem.deleteFile).not.toHaveBeenCalled();
    useStore.getState().resetAll();
    expect(Filesystem.deleteFile).toHaveBeenCalledTimes(1);
    expect(Filesystem.deleteFile).toHaveBeenCalledWith({ path: 'userart/shared.webp', directory: Directory.Data });
    expect(useStore.getState().customItems.u2.image).toBe(png);
  });

  it('does not delete a reset image still referenced by a custom item', () => {
    const image = seed();
    useStore.setState({ statuses: { p: status(image), q: status(image) }, customItems: { u1: item('u1', image) } });
    useStore.getState().resetAll();
    expect(Filesystem.deleteFile).not.toHaveBeenCalled();
    useStore.getState().updateCustomItem('u1', { image: null });
    useStore.getState().resetAll();
    expect(Filesystem.deleteFile).toHaveBeenCalledTimes(1);
  });

  it('recycles replaced images only after the last status reference changes', () => {
    const image = seed();
    useStore.setState({ statuses: { p: status(image), q: status(image) } });
    useStore.getState().setImage('p', png);
    expect(Filesystem.deleteFile).not.toHaveBeenCalled();
    useStore.getState().setImage('q', null);
    expect(Filesystem.deleteFile).toHaveBeenCalledTimes(1);
  });
});

describe('private filesystem boundary', () => {
  it.each([
    'https://evil.test/userart/a.webp', 'https://evil.test/_capacitor_file_/data/userart/a.webp',
    'https://localhost:3000/_capacitor_file_/data/userart/a.webp',
    'http://localhost/_capacitor_file_/data/userart/a.webp',
    'file:///data/userart/a.webp', 'userart/a.webp', '/assets/passes/a.webp',
    '/_capacitor_file_/data/userart/../secrets.webp', '/_capacitor_file_/data/../userart/a.webp',
    '/_capacitor_file_/data/userart/%2e%2e/secrets.webp', '/_capacitor_file_/data/userart/%252e%252e.webp',
    '/_capacitor_file_/data/userart/nested/a.webp', '/_capacitor_file_/data/userart/a.webp?x=1',
    '/_capacitor_file_/data/userart/a.webp#x', '/_capacitor_file_/data/userart/a%00.webp',
    '/_capacitor_file_/data/userart/a%5cb.webp', '/_capacitor_file_/data/userart/a.svg',
    '/_capacitor_file_/data//userart/a.webp', '/_capacitor_file_/data/private/a.webp',
  ])('never reads or deletes invalid source %s', async (src) => {
    expect(userArtPathOf(src)).toBeNull();
    await expect(readUserArt(src)).rejects.toThrow();
    await deleteUserArt(src);
    const result = await useStore.getState().importSnapshot(JSON.stringify({ statuses: { p: { image: src } } }));
    if (result.ok) expect(useStore.getState().statuses.p.image).toBe(src.startsWith('/assets/') ? src : null);
    expect(Filesystem.readFile).not.toHaveBeenCalled();
    expect(Filesystem.writeFile).not.toHaveBeenCalled();
    expect(Filesystem.deleteFile).not.toHaveBeenCalled();
  });

  it('supports old encoded filenames but only reads the safe relative filename', async () => {
    mock.files.set('userart/wl1:机械师:whitelist-123.webp', 'BBBB');
    const src = source(`userart/${encodeURIComponent('wl1:机械师:whitelist-123.webp')}`);
    expect(await readUserArt(src)).toBe(webp);
    expect(Filesystem.readFile).toHaveBeenCalledTimes(1);
    expect(Filesystem.readFile).toHaveBeenCalledWith({
      path: 'userart/wl1:机械师:whitelist-123.webp', directory: Directory.Data,
    });
  });

  it('uses unique safe filenames for same-millisecond writes and preserves raster MIME', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(123);
    const urls = await Promise.all(Array.from({ length: 20 }, () => saveUserArt('../../恶意?/#', png)));
    const paths = urls.map(userArtPathOf);
    expect(new Set(paths).size).toBe(20);
    for (const path of paths) expect(path).toMatch(/^userart\/[a-z\d_-]+\.png$/i);
    expect(await readUserArt(urls[0])).toBe(png);
  });

  it.each(['data:image/svg+xml;base64,AAAA', 'https://evil.test/a.png', 'data:image/png;base64,', 'data:image/png;base64,!!!'])('does not write non-raster input %s', async (data) => {
    await expect(saveUserArt('safe', data)).rejects.toThrow();
    expect(Filesystem.writeFile).not.toHaveBeenCalled();
  });
});
