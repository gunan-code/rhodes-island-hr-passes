import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import {
  AGREEMENT_EFFECTIVE,
  AGREEMENT_TITLE,
  AGREEMENT_VERSION,
} from '@/data/agreement';
import { APP_NAME, APP_NAME_EN } from '@/data/about';
import { acceptAgreement } from '@/lib/agreementStore';
import { AgreementText } from './AgreementText';

/**
 * 首次启动的协议门。必须滚到底部才能点「同意」。
 * 外层强制挂 dark：协议页始终是深色终端风，不受用户已选主题影响。
 */
export function AgreementGate({ onAccept }: { onAccept: () => void }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);
  // 浏览器里脚本关不掉标签页，拒绝后只能提示用户自己关
  const [declined, setDeclined] = useState(false);

  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    // 正文比可视区还短时不用滚，直接算读完
    if (max <= 8) {
      setProgress(1);
      setReachedEnd(true);
      return;
    }
    const p = Math.min(1, Math.max(0, el.scrollTop / max));
    setProgress(p);
    if (p > 0.985) setReachedEnd(true);
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  // 协议页上按返回键等同「不同意」，直接退出应用
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const handle = CapApp.addListener('backButton', () => {
      void CapApp.exitApp();
    });
    return () => {
      void handle.then((r) => r.remove());
    };
  }, []);

  const decline = () => {
    if (Capacitor.isNativePlatform()) {
      void CapApp.exitApp();
      return;
    }
    setDeclined(true);
  };

  const accept = () => {
    acceptAgreement();
    onAccept();
  };

  return (
    <div className="dark fixed inset-0 z-[100] flex flex-col bg-[#08090b] text-ink">
      <span aria-hidden className="ak-hazard h-1.5 w-full shrink-0" />

      <header className="shrink-0 px-5 pb-3 pt-[max(1.1rem,env(safe-area-inset-top))]">
        <p className="ak-label !tracking-hudwide text-accent">RHODES ISLAND · {APP_NAME_EN}</p>
        <h1 className="mt-2 text-[19px] font-semibold leading-tight tracking-wide">{APP_NAME}</h1>
        <p className="mt-1.5 text-[11px] leading-5 text-muted">
          {AGREEMENT_TITLE} · 版本 {AGREEMENT_VERSION} · 生效日期 {AGREEMENT_EFFECTIVE}
        </p>
      </header>

      {/* 阅读进度：明确告诉用户「要读完才能点同意」 */}
      <div className="relative h-[2px] w-full shrink-0 bg-line">
        <div
          className="h-full bg-accent transition-[width] duration-150"
          style={{ width: `${Math.round(progress * 100)}%` }}
        />
      </div>

      <div
        ref={scrollRef}
        onScroll={measure}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4"
      >
        <AgreementText />
        <div className="h-2" />
      </div>

      <footer className="shrink-0 border-t border-line bg-[#0d0e11] px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {declined ? (
          <div className="space-y-2">
            <p className="text-[12px] leading-5 text-muted">
              您已拒绝本协议。浏览器里无法自动关闭标签页，请直接关闭本页面；如需继续使用，请重新阅读并同意。
            </p>
            <button
              type="button"
              onClick={() => setDeclined(false)}
              className="btn-ghost w-full !border-accent/50 !text-accent"
            >
              返回重新阅读
            </button>
          </div>
        ) : (
          <div className="flex items-stretch gap-2.5">
            <button
              type="button"
              onClick={decline}
              className="btn-ghost flex-1 !py-3 !text-[13px] !text-muted"
            >
              不同意并退出
            </button>
            <button
              type="button"
              onClick={accept}
              disabled={!reachedEnd}
              className="btn-primary flex-[1.7] !py-3 !text-[13px]"
            >
              {reachedEnd ? '我已阅读并同意' : '请滚动阅读至末尾'}
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}
