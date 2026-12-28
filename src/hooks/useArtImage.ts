import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export type ArtState = 'empty' | 'loading' | 'ok' | 'error';

/**
 * 前几次失败快速退避；之后判定为加载失败，但仍保持 30s 一次的后台重试。
 * 真机上 WebView 偶发解码失败 / 切后台被杀掉的请求都不是真缺图，
 * 只要还有可能加载出来就不该永久停在失败态。
 */
const FAST_RETRIES = 5;
const backoff = (n: number) => Math.min(30000, 1500 * 2 ** (n - 1));

/** 全局共享一个 visibilitychange 监听，只有真正处于重试中的图片才订阅，避免数百张卡片各自挂监听 */
const visibilitySubscribers = new Set<() => void>();
let visibilityDoc: Document | null = null;
const dispatchVisibility = () => {
  if (document.visibilityState !== 'visible') return;
  for (const fn of [...visibilitySubscribers]) fn();
};
const subscribeVisibility = (fn: () => void) => {
  if (visibilitySubscribers.has(fn)) return;
  visibilitySubscribers.add(fn);
  if (visibilityDoc !== document) {
    visibilityDoc?.removeEventListener('visibilitychange', dispatchVisibility);
    visibilityDoc = document;
    visibilityDoc.addEventListener('visibilitychange', dispatchVisibility);
  }
};
const unsubscribeVisibility = (fn: () => void) => {
  if (!visibilitySubscribers.delete(fn)) return;
  if (visibilitySubscribers.size === 0 && visibilityDoc) {
    visibilityDoc.removeEventListener('visibilitychange', dispatchVisibility);
    visibilityDoc = null;
  }
};

/**
 * 按候选顺序加载素材：某个尺寸缺失（404）就自动退到下一个；
 * 全部失败后退避重试（重试时换 retryKey 强制 img 重建，浏览器才会重新取图）。
 * 失败不会替换成其他干员的图片，只退回文字卡空状态。
 */
export function useArtImage(candidates: string[]) {
  const key = candidates.join('|');
  const [index, setIndex] = useState(0);
  const [nonce, setNonce] = useState(0);
  const src = candidates[index] ?? null;
  const [settled, setSettled] = useState<{ requestKey: string; state: 'ok' | 'error' } | null>(null);
  const retries = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const resumeRetry = useRef<(() => void) | null>(null);
  const previousKey = useRef(key);
  const requestKey = `${key}#${index}#${nonce}`;
  const currentRequest = useRef(requestKey);
  currentRequest.current = requestKey;
  // 成功状态绑定到具体请求，不再让延后的 effect 或 StrictMode 重放把缓存命中改回 loading。
  const state: ArtState = !src ? 'empty' : settled?.requestKey === requestKey ? settled.state : 'loading';

  const onVisibleRef = useRef<(() => void) | null>(null);
  if (!onVisibleRef.current) {
    onVisibleRef.current = () => {
      if (retries.current === 0) return;
      window.clearTimeout(timer.current);
      timer.current = undefined;
      resumeRetry.current = null;
      retries.current = 0;
      unsubscribeVisibility(onVisibleRef.current!);
      setIndex(0);
      setNonce((n) => n + 1);
    };
  }

  const retry = () => {
    retries.current += 1;
    const schedule = () => {
      subscribeVisibility(onVisibleRef.current!);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        timer.current = undefined;
        resumeRetry.current = null;
        if (currentRequest.current !== requestKey) return;
        setIndex(0);
        setNonce((n) => n + 1);
      }, backoff(retries.current));
    };
    resumeRetry.current = schedule;
    schedule();
  };

  useLayoutEffect(() => {
    if (previousKey.current === key) return;
    previousKey.current = key;
    setIndex(0);
    setNonce((n) => n + 1);
    retries.current = 0;
    resumeRetry.current = null;
    unsubscribeVisibility(onVisibleRef.current!);
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }, [key]);

  useEffect(() => {
    if (timer.current === undefined) resumeRetry.current?.();
    const listener = onVisibleRef.current!;
    return () => {
      window.clearTimeout(timer.current);
      timer.current = undefined;
      unsubscribeVisibility(listener);
    };
  }, []);

  return {
    src,
    state,
    /** 挂在 img 的 key 上：重试时元素重建，同一 URL 才会重新发起加载 */
    retryKey: requestKey,
    onLoad: () => {
      if (!src || currentRequest.current !== requestKey) return;
      window.clearTimeout(timer.current);
      timer.current = undefined;
      resumeRetry.current = null;
      retries.current = 0;
      unsubscribeVisibility(onVisibleRef.current!);
      setSettled({ requestKey, state: 'ok' });
    },
    onError: () => {
      if (!src || currentRequest.current !== requestKey) return;
      if (index + 1 < candidates.length) {
        setIndex((i) => i + 1);
        return;
      }
      // 快速重试几轮仍不行才亮失败态；后台慢速重试不停，恢复了会自动显示
      if (retries.current >= FAST_RETRIES) setSettled({ requestKey, state: 'error' });
      retry();
    },
  };
}
