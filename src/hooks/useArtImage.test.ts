import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useArtImage as runArtImage } from './useArtImage';

const hooks = vi.hoisted(() => {
  type Effect = { deps: unknown[]; setup: () => void | (() => void); cleanup?: () => void };
  const slots: unknown[] = [];
  const effects: (() => void)[] = [];
  const layouts: (() => void)[] = [];
  let cursor = 0;
  let dirty = false;
  const effect = (queue: (() => void)[], callback: () => void | (() => void), deps: unknown[]) => {
    const index = cursor++;
    const previous = slots[index] as Effect | undefined;
    if (previous && deps.length === previous.deps.length && deps.every((dep, i) => Object.is(dep, previous.deps[i]))) return;
    const next: Effect = { deps, setup: callback };
    slots[index] = next;
    queue.push(() => { previous?.cleanup?.(); next.cleanup = callback() || undefined; });
  };
  return {
    state<T>(initial: T | (() => T)) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? (initial as () => T)() : initial;
      return [slots[index] as T, (value: T | ((current: T) => T)) => {
        const next = typeof value === 'function' ? (value as (current: T) => T)(slots[index] as T) : value;
        if (!Object.is(next, slots[index])) { slots[index] = next; dirty = true; }
      }] as const;
    },
    ref<T>(value: T) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: value };
      return slots[index] as { current: T };
    },
    effect: (callback: () => void | (() => void), deps: unknown[]) => effect(effects, callback, deps),
    layout: (callback: () => void | (() => void), deps: unknown[]) => effect(layouts, callback, deps),
    begin() { cursor = 0; dirty = false; },
    flushLayouts() { while (layouts.length) layouts.shift()!(); return dirty; },
    flushEffects() { while (effects.length) effects.shift()!(); },
    replayEffects() {
      const mounted = slots.filter((s): s is Effect => Boolean(s) && typeof s === 'object' && s !== null && 'setup' in s);
      for (const effect of mounted) effect.cleanup?.();
      for (const effect of mounted) effect.cleanup = effect.setup() || undefined;
    },
    unmount() {
      for (const slot of slots) {
        if (slot && typeof slot === 'object' && 'cleanup' in slot) (slot as Effect).cleanup?.();
      }
    },
    reset() { slots.length = 0; effects.length = 0; layouts.length = 0; cursor = 0; dirty = false; },
  };
});

vi.mock('react', () => ({
  useState: hooks.state, useRef: hooks.ref, useEffect: hooks.effect, useLayoutEffect: hooks.layout,
}));

let sources: string[];
function render(next = sources) {
  sources = next;
  for (let i = 0; i < 10; i += 1) {
    hooks.begin();
    const result = runArtImage(sources);
    if (!hooks.flushLayouts()) return result;
  }
  throw new Error('Layout updates did not settle');
}

beforeEach(() => {
  hooks.reset();
  vi.useFakeTimers();
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  sources = ['/cached.webp'];
});
afterEach(() => {
  hooks.unmount();
  vi.useRealTimers();
});

describe('useArtImage', () => {
  it('keeps a cache-hit load visible when load precedes passive effects', () => {
    render().onLoad();
    hooks.flushEffects();
    expect(render().state).toBe('ok');
  });

  it('keeps a completed image visible through StrictMode effect replay', () => {
    render().onLoad();
    hooks.flushEffects();
    hooks.replayEffects();
    expect(render().state).toBe('ok');
  });

  it('keeps exactly one pending retry through StrictMode effect replay', () => {
    render().onError();
    hooks.flushEffects();
    hooks.replayEffects();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(1500);
    const art = render();
    art.onLoad();
    expect(render().state).toBe('ok');
  });

  it('loads cold images and represents an empty source without retries', () => {
    let art = render();
    hooks.flushEffects();
    expect(art.state).toBe('loading');
    art.onLoad();
    expect(render().state).toBe('ok');
    art = render([]);
    hooks.flushEffects();
    expect(art.src).toBeNull();
    expect(render().state).toBe('empty');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives each fallback a new image key and ignores events from the previous source', () => {
    const first = render(['/detail.webp', '/thumb.webp']);
    hooks.flushEffects();
    first.onError();
    const second = render();
    expect(second.src).toBe('/thumb.webp');
    expect(second.retryKey).not.toBe(first.retryKey);
    first.onLoad();
    expect(render().state).toBe('loading');
    second.onLoad();
    hooks.flushEffects();
    expect(render().state).toBe('ok');
  });

  it('does not let an old card event alter the newly selected card', () => {
    const old = render();
    hooks.flushEffects();
    const current = render(['/next.webp']);
    old.onLoad();
    old.onError();
    hooks.flushEffects();
    expect(render().state).toBe('loading');
    expect(vi.getTimerCount()).toBe(0);
    current.onLoad();
    expect(render().state).toBe('ok');
  });

  it('cancels pending retry when a delayed load succeeds', () => {
    const art = render();
    hooks.flushEffects();
    art.onError();
    expect(vi.getTimerCount()).toBe(1);
    art.onLoad();
    expect(vi.getTimerCount()).toBe(0);
    expect(render().state).toBe('ok');
  });

  it('remounts a failed image after retry without losing a cache-hit success', () => {
    let art = render();
    hooks.flushEffects();
    for (let i = 0; i < 6; i += 1) {
      art.onError();
      if (i < 5) {
        vi.advanceTimersByTime(Math.min(30000, 1500 * 2 ** i));
        art = render();
        hooks.flushEffects();
      }
    }
    expect(render().state).toBe('error');
    const oldKey = art.retryKey;
    vi.advanceTimersByTime(30000);
    art = render();
    expect(art.state).toBe('loading');
    expect(art.retryKey).not.toBe(oldKey);
    art.onLoad();
    hooks.flushEffects();
    expect(render().state).toBe('ok');
  });

  it('retries on foreground and removes timers/listeners at unmount', () => {
    let art = render();
    hooks.flushEffects();
    art.onError();
    const oldKey = art.retryKey;
    document.dispatchEvent(new Event('visibilitychange'));
    art = render();
    expect(art.retryKey).not.toBe(oldKey);
    expect(vi.getTimerCount()).toBe(0);
    art.onError();
    hooks.unmount();
    expect(vi.getTimerCount()).toBe(0);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(render().retryKey).toBe(art.retryKey);
  });
});
