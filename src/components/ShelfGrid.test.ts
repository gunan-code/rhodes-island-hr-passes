import type { DependencyList, HTMLAttributes, PointerEvent, ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShelfGrid } from './ShelfGrid';

// Node 环境下只执行 ShelfGrid 的 hooks/事件，不渲染 ShelfCell 或引入 DOM 依赖。
const hooks = vi.hoisted(() => {
  type Effect = {
    deps: DependencyList;
    create: () => void | (() => void);
    cleanup?: void | (() => void);
    pending: boolean;
    layout: boolean;
  };
  const refs: { current: unknown }[] = [];
  const memos: { deps: DependencyList; value: unknown }[] = [];
  const effects: Effect[] = [];
  let refIndex = 0;
  let memoIndex = 0;
  let effectIndex = 0;
  let state: number | null = null;
  const setState = vi.fn((value: number | null) => { state = value; });
  const sameDeps = (a: DependencyList, b: DependencyList) =>
    a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const effect = (create: Effect['create'], deps: DependencyList, layout: boolean) => {
    const index = effectIndex++;
    const previous = effects[index];
    if (!previous || !sameDeps(previous.deps, deps)) {
      effects[index] = { deps, create, cleanup: previous?.cleanup, pending: true, layout };
    }
  };
  const cleanup = () => {
    for (const entry of effects) {
      entry.cleanup?.();
      entry.cleanup = undefined;
    }
  };
  return {
    setState,
    beginRender() { refIndex = 0; memoIndex = 0; effectIndex = 0; },
    useRef(initial: unknown) {
      const index = refIndex++;
      return refs[index] ?? (refs[index] = { current: initial });
    },
    useState: () => [state, setState],
    useMemo(create: () => unknown, deps: DependencyList) {
      const index = memoIndex++;
      if (!memos[index] || !sameDeps(memos[index].deps, deps)) memos[index] = { deps, value: create() };
      return memos[index].value;
    },
    useEffect: (create: Effect['create'], deps: DependencyList) => effect(create, deps, false),
    useLayoutEffect: (create: Effect['create'], deps: DependencyList) => effect(create, deps, true),
    flush() {
      for (const layout of [true, false]) {
        const pending = effects.filter((entry) => entry.pending && entry.layout === layout);
        for (const entry of pending) entry.cleanup?.();
        for (const entry of pending) {
          entry.cleanup = entry.create();
          entry.pending = false;
        }
      }
    },
    cleanup,
    reset() {
      cleanup();
      refs.length = 0;
      memos.length = 0;
      effects.length = 0;
      state = null;
      setState.mockClear();
    },
  };
});

vi.mock('react', async (importOriginal) => ({
  ...await importOriginal<typeof import('react')>(),
  useRef: hooks.useRef,
  useState: hooks.useState,
  useMemo: hooks.useMemo,
  useCallback: (callback: unknown, deps: DependencyList) => hooks.useMemo(() => callback, deps),
  useEffect: hooks.useEffect,
  useLayoutEffect: hooks.useLayoutEffect,
}));
vi.mock('@/store/useStore', () => ({ useStore: () => vi.fn() }));
vi.mock('@/hooks/useArtImage', () => ({ useArtImage: vi.fn() }));

function node(key: string, offsetLeft = 0) {
  const writes = vi.fn();
  const captured = new Set<number>();
  const dom = {
    dataset: { key }, offsetLeft, offsetTop: 0, offsetWidth: 22, offsetHeight: 45,
    clientWidth: 100, clientHeight: 90,
    style: new Proxy({ transform: '', transition: '', willChange: '' }, {
      set(target, property, value) { writes(property, value); return Reflect.set(target, property, value); },
    }),
    getBoundingClientRect: vi.fn(() => ({
      left: dom.offsetLeft + (dom.style.transform ? 12 : 0), top: 0,
    })),
    closest: vi.fn(() => null),
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
    setPointerCapture: vi.fn((id: number) => { captured.add(id); }),
    hasPointerCapture: vi.fn((id: number) => captured.has(id)),
    releasePointerCapture: vi.fn((id: number) => { captured.delete(id); }),
  };
  return { dom, el: dom as unknown as HTMLDivElement, writes, captured };
}

type Cell = ReactElement<HTMLAttributes<HTMLDivElement>> & { ref: (el: HTMLDivElement | null) => void };
type Wall = ReactElement<{ children: Cell[] }> & { ref: { current: HTMLDivElement | null } };
let wall: Wall | null;
let grid: ReturnType<typeof node>;
const nodes = new Map<string, ReturnType<typeof node>>();
const onReorder = vi.fn();
const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 0;
const requestFrame = vi.fn((callback: FrameRequestCallback) => {
  const id = ++nextFrame;
  frames.set(id, callback);
  return id;
});
const cancelFrame = vi.fn((id: number) => { frames.delete(id); });
const schedulePress = vi.fn((callback: () => void, delay: number) => setTimeout(callback, delay));

function detach() {
  wall?.props.children.forEach((cell) => cell.ref(null));
  if (wall) wall.ref.current = null;
  wall = null;
}

function render(keys = ['a', 'b']) {
  hooks.beginRender();
  const tree = ShelfGrid({
    shelf: { id: 'shelf', title: 'Shelf', createdAt: 0, cards: keys.map((passId) => ({ passId, qty: 1 })) },
    editable: false, draggable: true, rowById: new Map(), onOpen: vi.fn(), onReorder,
  });
  detach();
  for (const key of nodes.keys()) if (!keys.includes(key)) nodes.delete(key);
  if (keys.length) {
    wall = tree as Wall;
    wall.ref.current = grid.el;
    wall.props.children.forEach((cell, index) => {
      const key = keys[index];
      const fixture = nodes.get(key) ?? node(key, index * 30);
      fixture.dom.offsetLeft = index * 30;
      nodes.set(key, fixture);
      cell.ref(fixture.el);
    });
  }
  hooks.flush();
  return wall?.props.children ?? [];
}

function unmount() { detach(); hooks.cleanup(); }
function remove(mode: string) { if (mode === 'unmount') unmount(); else render([]); }
function pointer(key = 'a', x = 5, y = 5, pointerId = 7) {
  const el = nodes.get(key)!.el;
  return {
    currentTarget: el, target: el, pointerId, clientX: x, clientY: y, pointerType: 'touch', button: 0,
  } as unknown as PointerEvent<HTMLDivElement>;
}
function flushFrames() {
  for (const [id, callback] of [...frames]) {
    frames.delete(id);
    callback(16);
  }
}

beforeEach(() => {
  hooks.reset();
  wall = null;
  nodes.clear();
  frames.clear();
  nextFrame = 0;
  grid = node('grid');
  vi.useFakeTimers();
  vi.stubGlobal('window', { setTimeout: schedulePress, clearTimeout });
  vi.stubGlobal('navigator', { vibrate: vi.fn() });
  vi.stubGlobal('requestAnimationFrame', requestFrame);
  vi.stubGlobal('cancelAnimationFrame', cancelFrame);
});

afterEach(() => {
  unmount();
  vi.useRealTimers();
});

describe('ShelfGrid gesture lifecycle', () => {
  it.each(['unmount', 'empty'])('cancels a pending long press on %s, including an already queued callback', (mode) => {
    const [cell] = render();
    const fixture = nodes.get('a')!;
    const event = pointer();
    cell.props.onPointerDown!(event);
    const queued = schedulePress.mock.calls[0][0];
    vi.advanceTimersByTime(299);
    expect(fixture.dom.setPointerCapture).not.toHaveBeenCalled();
    remove(mode);
    expect(vi.getTimerCount()).toBe(0);
    hooks.setState.mockClear();
    fixture.writes.mockClear();
    fixture.dom.getBoundingClientRect.mockClear();
    queued();
    vi.advanceTimersByTime(1000);
    cell.props.onPointerMove!(event);
    cell.props.onPointerUp!(event);
    expect(hooks.setState).not.toHaveBeenCalled();
    expect(fixture.writes).not.toHaveBeenCalled();
    expect(fixture.dom.getBoundingClientRect).not.toHaveBeenCalled();
    expect(fixture.dom.setPointerCapture).not.toHaveBeenCalled();
    expect(onReorder).not.toHaveBeenCalled();
    expect(frames.size).toBe(0);
  });

  it.each(['unmount', 'empty', 'up', 'cancel'])('stops the drag loop and releases the original capture on %s', (mode) => {
    const [cell] = render();
    const fixture = nodes.get('a')!;
    cell.props.onPointerDown!(pointer());
    vi.advanceTimersByTime(300);
    expect(fixture.dom.setPointerCapture).toHaveBeenCalledWith(7);
    flushFrames();
    const queued = [...frames.values()][0];
    cell.props.onPointerMove!(pointer('a', 35));
    expect(onReorder).toHaveBeenCalledWith(0, 1);
    render(['b', 'a']);
    if (mode === 'up') cell.props.onPointerUp!(pointer());
    else if (mode === 'cancel') cell.props.onPointerCancel!(pointer());
    else remove(mode);
    expect(fixture.dom.releasePointerCapture).toHaveBeenCalledWith(7);
    expect(fixture.dom.style).toEqual({ transform: '', transition: '', willChange: '' });
    // 正常松手时其他卡片的 FLIP 可以继续，拖动自身的循环必须停止。
    const remainingFrames = frames.size;
    hooks.setState.mockClear();
    fixture.writes.mockClear();
    onReorder.mockClear();
    queued(16);
    cell.props.onPointerMove!({ clientX: 35, clientY: 5 } as PointerEvent<HTMLDivElement>);
    expect(hooks.setState).not.toHaveBeenCalled();
    expect(fixture.writes).not.toHaveBeenCalled();
    expect(onReorder).not.toHaveBeenCalled();
    expect(frames.size).toBe(remainingFrames);
    if (mode === 'unmount' || mode === 'empty') expect(remainingFrames).toBe(0);
  });

  it('allows dragging again after true → false → true without reviving the old loop or click suppression', () => {
    let [cell] = render();
    cell.props.onPointerDown!(pointer());
    vi.advanceTimersByTime(300);
    const oldLoop = [...frames.values()][0];
    render([]);
    [cell] = render();
    expect(cell.props.className).not.toContain('scale-[1.06]');
    const preventDefault = vi.fn();
    cell.props.onClickCapture!({ preventDefault, stopPropagation: vi.fn() } as never);
    expect(preventDefault).not.toHaveBeenCalled();
    cell.props.onPointerDown!(pointer());
    vi.advanceTimersByTime(300);
    expect(nodes.get('a')!.dom.setPointerCapture).toHaveBeenCalledWith(7);
    expect(frames.size).toBe(1);
    oldLoop(16);
    expect(frames.size).toBe(1);
    cell.props.onPointerMove!(pointer('a', 35));
    expect(onReorder).toHaveBeenCalledWith(0, 1);
  });

  it('keeps the 300ms long press, 8px movement threshold and 8px drag slack', () => {
    const [cell] = render();
    cell.props.onPointerDown!(pointer());
    cell.props.onPointerMove!(pointer('a', 13));
    vi.advanceTimersByTime(299);
    expect(frames.size).toBe(0);
    vi.advanceTimersByTime(1);
    expect(frames.size).toBe(1);
    cell.props.onPointerMove!(pointer('a', -100, -100));
    expect(nodes.get('a')!.dom.style.transform).toBe('translate(-8px, -8px) scale(1.06)');
    cell.props.onPointerMove!(pointer('a', 1000, 1000));
    expect(nodes.get('a')!.dom.style.transform).toBe('translate(86px, 53px) scale(1.06)');
    cell.props.onPointerUp!(pointer());
    cell.props.onPointerDown!(pointer());
    cell.props.onPointerMove!(pointer('a', 13.01));
    vi.advanceTimersByTime(300);
    expect(frames.size).toBe(0);
  });

  it('cancels a replaced press without cancelling another owner’s timer or frame', () => {
    const [cell] = render();
    const foreignTimer = vi.fn();
    setTimeout(foreignTimer, 300);
    const foreignFrame = requestAnimationFrame(vi.fn());
    cell.props.onPointerDown!(pointer());
    const oldPress = schedulePress.mock.calls[0][0];
    cell.props.onPointerDown!(pointer('a', 5, 5, 8));
    oldPress();
    expect(nodes.get('a')!.dom.setPointerCapture).not.toHaveBeenCalled();
    unmount();
    expect(vi.getTimerCount()).toBe(1);
    expect([...frames.keys()]).toEqual([foreignFrame]);
    vi.advanceTimersByTime(300);
    expect(foreignTimer).toHaveBeenCalledOnce();
  });

  it('tolerates already released pointer capture and removes only its touch listener', () => {
    const [cell] = render();
    const fixture = nodes.get('a')!;
    cell.props.onPointerDown!(pointer());
    vi.advanceTimersByTime(300);
    fixture.captured.clear();
    const [, listener, options] = grid.dom.addEventListener.mock.calls[0];
    expect(options).toEqual({ passive: false });
    expect(() => unmount()).not.toThrow();
    expect(fixture.dom.releasePointerCapture).not.toHaveBeenCalled();
    expect(grid.dom.removeEventListener).toHaveBeenCalledOnce();
    expect(grid.dom.removeEventListener).toHaveBeenCalledWith('touchmove', listener);
  });
});

describe('ShelfGrid FLIP lifecycle', () => {
  it.each(['unmount', 'empty'])('cancels every pending FLIP on %s without late DOM writes', (mode) => {
    const a = node('a');
    const b = node('b', 30);
    for (const fixture of [a, b]) {
      fixture.dom.style.transform = 'translate(12px, 0px)';
      nodes.set(fixture.dom.dataset.key, fixture);
    }
    render();
    expect(frames.size).toBe(2);
    const queued = [...frames.entries()];
    remove(mode);
    expect(frames.size).toBe(0);
    for (const fixture of [a, b]) {
      fixture.writes.mockClear();
      fixture.dom.getBoundingClientRect.mockClear();
    }
    for (const [id, callback] of queued) {
      expect(cancelFrame).toHaveBeenCalledWith(id);
      callback(16);
    }
    for (const fixture of [a, b]) {
      expect(fixture.writes).not.toHaveBeenCalled();
      expect(fixture.dom.getBoundingClientRect).not.toHaveBeenCalled();
    }
  });

  it('runs FLIP only for order changes and retains the .18s easing after superseding a pending frame', () => {
    const fixture = node('a');
    fixture.dom.style.transform = 'translate(12px, 0px)';
    nodes.set('a', fixture);
    render();
    const oldFrames = [...frames.values()];
    fixture.dom.getBoundingClientRect.mockClear();
    render();
    expect(fixture.dom.getBoundingClientRect).not.toHaveBeenCalled();
    expect(frames.size).toBe(1);
    render(['b', 'a']);
    expect(frames.size).toBe(1);
    fixture.writes.mockClear();
    oldFrames.forEach((callback) => callback(16));
    expect(fixture.writes).not.toHaveBeenCalled();
    flushFrames();
    expect(fixture.dom.style.transition).toBe('transform .18s ease');
    expect(fixture.dom.style.transform).toBe('');
    expect(frames.size).toBe(0);
  });
});
