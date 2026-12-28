import { lazy, Suspense, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from '@/components/Layout';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { AgreementGate } from '@/components/AgreementGate';
import { EmptyState, Skeleton } from '@/components/ui';
import { useHydrated } from '@/hooks/useHydrated';
import { useAndroidBack } from '@/hooks/useAndroidBack';
import { isAgreementAccepted } from '@/lib/agreementStore';
import Home from '@/pages/Home';

const Collection = lazy(() => import('@/pages/Collection'));
const SeriesDetail = lazy(() => import('@/pages/SeriesDetail'));
const OperatorDetail = lazy(() => import('@/pages/OperatorDetail'));
const Shelves = lazy(() => import('@/pages/Shelves'));
const ShelfDetail = lazy(() => import('@/pages/ShelfDetail'));
const Settings = lazy(() => import('@/pages/Settings'));

// 交给组件自己恢复，避免 WebView 的历史滚动恢复抢先把位置清零
if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';

/** 按历史条目记录滚动位置，返回时能回到上次看的地方 */
const scrollMemory = new Map<string, number>();
/** 每次前进导航都会生成新的 location.key，不加上限 Map 只增不减 */
const SCROLL_MEMORY_MAX = 50;

const rememberScroll = (key: string, y: number) => {
  scrollMemory.set(key, y);
  if (scrollMemory.size > SCROLL_MEMORY_MAX) {
    // Map 迭代按插入序，最老的一条先删
    const oldest = scrollMemory.keys().next().value;
    if (oldest !== undefined) scrollMemory.delete(oldest);
  }
};
/**
 * 换页那一瞬，浏览器会把 scrollY 夹到新页面的文档高度上。这个事件如果被写回，
 * 上一站的位置就被小数值覆盖，返回时自然掉回顶部——所以换页后先屏蔽一小段。
 */
let ignoreScrollUntil = 0;

function ScrollRestore() {
  const { key } = useLocation();

  useLayoutEffect(() => {
    ignoreScrollUntil = performance.now() + 300;
    const saved = scrollMemory.get(key) ?? 0;
    if (saved <= 0) {
      window.scrollTo({ top: 0 });
      return;
    }
    // 真机上返回时列表可能还没撑开，单次 scrollTo 会被文档高度截断，
    // 所以逐帧重试直到位置真的停住（最多约 0.5s）。
    let frame = 0;
    let raf = 0;
    const apply = () => {
      frame += 1;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, Math.min(saved, Math.max(0, max)));
      if (Math.abs(window.scrollY - saved) > 2 && frame < 30) {
        raf = requestAnimationFrame(apply);
      }
    };
    raf = requestAnimationFrame(apply);
    return () => cancelAnimationFrame(raf);
  }, [key]);

  useEffect(() => {
    let queued = false;
    const onScroll = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (performance.now() < ignoreScrollUntil) return;
        rememberScroll(key, window.scrollY);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [key]);

  return null;
}

/** 需要位于 BrowserRouter 内部才能用到路由 hook */
function RouterEffects() {
  useAndroidBack();
  return <ScrollRestore />;
}

/** Layout 自身也可能读到损坏数据；路由改变后重新挂载边界，避免错误状态锁住其他页面。 */
function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <ErrorBoundary key={pathname}>{children}</ErrorBoundary>;
}

function Booting() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
      <p className="ak-label text-center">LOADING LOCAL ARCHIVE…</p>
    </div>
  );
}

function NotFound() {
  return (
    <EmptyState
      title="页面不存在"
      hint="检查地址是否正确，或回到首页。"
      action={
        <Link to="/" className="btn-primary mt-2">
          回到首页
        </Link>
      }
    />
  );
}

export default function App() {
  const hydrated = useHydrated();
  // 首次启动必须先同意协议；同意后写入本机，之后不再弹出
  const [accepted, setAccepted] = useState(isAgreementAccepted);

  if (!accepted) return <AgreementGate onAccept={() => setAccepted(true)} />;

  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <RouteErrorBoundary>
        <RouterEffects />
        <Layout>
          {hydrated ? (
            <Suspense fallback={<Booting />}>
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/collection" element={<Collection />} />
                <Route path="/series/:id" element={<SeriesDetail />} />
                <Route path="/operator/:id" element={<OperatorDetail />} />
                <Route path="/shelves" element={<Shelves />} />
                <Route path="/shelves/:id" element={<ShelfDetail />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          ) : (
            <Booting />
          )}
        </Layout>
      </RouteErrorBoundary>
    </BrowserRouter>
  );
}
