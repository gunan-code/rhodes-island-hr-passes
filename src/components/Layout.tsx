import { useEffect, useRef, type ReactNode } from 'react';
import { useLocation, useNavigate, NavLink } from 'react-router-dom';
import { useStore } from '@/store/useStore';
import { overall } from '@/lib/stats';
import { useRows } from '@/hooks/useRows';
import { useThemeEffect } from '@/hooks/useThemeEffect';
import type { ThemeMode } from '@/types';
import { APP_NAME } from '@/data/about';
import { cx } from './ui';
import {
  IconBook,
  IconChevronLeft,
  IconFlame,
  IconFlask,
  IconGear,
  IconGrid,
  IconHome,
  IconLeaf,
  IconMoon,
  IconSun,
  IconWave,
} from './icons';

/** 顶栏按钮在固定主题间循环，跟随系统只能在设置里选 */
const THEME_CYCLE: ThemeMode[] = ['dark', 'abyss', 'reunion', 'light', 'rhine', 'jieyuan'];

const THEME_ICONS = {
  dark: IconMoon,
  abyss: IconWave,
  reunion: IconFlame,
  light: IconSun,
  rhine: IconFlask,
  jieyuan: IconLeaf,
} as const;

const TABS = [
  { to: '/', label: '首页', en: 'HOME', Icon: IconHome, end: true },
  { to: '/collection', label: '图鉴', en: 'ARCHIVE', Icon: IconBook, end: false },
  { to: '/shelves', label: '自定义', en: 'SHELF', Icon: IconGrid, end: false },
  { to: '/settings', label: '设置', en: 'SYSTEM', Icon: IconGear, end: false },
];

export function Layout({ children }: { children: ReactNode }) {
  useThemeEffect();
  const rows = useRows();
  const progress = overall(rows);
  const theme = useStore((s) => s.settings.theme);
  const patchSettings = useStore((s) => s.patchSettings);
  const location = useLocation();
  const navigate = useNavigate();
  // 详情页在吸顶栏里给一个返回键：列表很长，划到底部不用再滚回顶端
  // 只有四个主页面本身不显示返回键；/shelves/:id 这类子页要给返回键，
  // 否则进了自定义页详情只能靠底部导航切出去
  const inTab = TABS.some((t) => location.pathname === t.to);
  const goBack = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) {
      navigate(-1);
      return;
    }
    if (location.pathname.startsWith('/shelves/')) navigate('/shelves', { replace: true });
    else if (
      location.pathname.startsWith('/series/') ||
      location.pathname.startsWith('/operator/')
    ) {
      navigate('/collection', { replace: true });
    } else {
      navigate('/', { replace: true });
    }
  };
  const headerRef = useRef<HTMLElement>(null);
  // 顶栏高度会随换行变化，写成 CSS 变量，吸顶的筛选栏才有正确的偏移
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const write = () =>
      document.documentElement.style.setProperty('--header-h', `${el.offsetHeight}px`);
    write();
    const ro = new ResizeObserver(write);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col border-line sm:border-x">
      <header
        ref={headerRef}
        className="sticky top-0 z-30 border-b border-line bg-surface/92 backdrop-blur-md"
      >
        <div className="flex items-center gap-2.5 px-3 pb-2 pt-[max(.6rem,env(safe-area-inset-top))]">
          {!inTab && (
            <button
              type="button"
              aria-label="返回上一页"
              onClick={goBack}
              className="btn btn-ghost shrink-0 !px-2 text-muted"
            >
              <IconChevronLeft width={18} height={18} />
            </button>
          )}
          <span aria-hidden className="h-8 w-[3px] shrink-0 bg-accent" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold leading-tight tracking-wide">
              {APP_NAME}
            </p>
            <p className="ak-label mt-0.5 truncate">
              PASS ARCHIVE · {progress.owned}/{progress.total}
            </p>
          </div>
          <button
            type="button"
            aria-label="切换主题"
            onClick={() => {
              const idx = THEME_CYCLE.indexOf(theme);
              patchSettings({ theme: THEME_CYCLE[(idx + 1) % THEME_CYCLE.length] });
            }}
            className="btn btn-ghost shrink-0 !px-2 text-muted"
          >
            {(() => {
              const Icon =
                (THEME_ICONS as Record<string, typeof IconMoon>)[theme] ?? IconMoon;
              return <Icon width={18} height={18} />;
            })()}
          </button>
        </div>
        {/* 总进度做成顶栏下沿的一条能量槽，任何页面都能看到 */}
        <div className="relative h-[3px] w-full bg-linesoft">
          <div
            className="h-full bg-accent transition-[width] duration-500"
            style={{ width: `${progress.percent}%` }}
          />
        </div>
      </header>

      <main className="flex-1 px-3 pt-3 sm:px-5">{children}</main>

      <footer className="px-4 pb-[calc(4.6rem+env(safe-area-inset-bottom))] pt-5 text-[10px] leading-5 text-muted">
        <span className="ak-hazard mb-2 block h-[3px] w-10 opacity-50" />
        <p>明日方舟素材版权归鹰角网络所有，本应用为个人非盈利收藏管理工具。</p>
      </footer>

      {/* 底部主导航：方舟手游的操作位，拇指够得到。
          原来这排是 sm:hidden 的顶部胶囊，宽屏下会完全没有导航入口。 */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface2/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
        <div className="mx-auto grid w-full max-w-3xl grid-cols-4">
          {TABS.map(({ to, label, en, Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cx(
                  'relative flex flex-col items-center justify-center gap-0.5 py-2 transition-colors',
                  isActive ? 'text-accent' : 'text-muted',
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span className="absolute inset-x-4 top-0 h-[2px] bg-accent" aria-hidden />
                  )}
                  <Icon width={20} height={20} strokeWidth={isActive ? 2 : 1.6} />
                  <span className="text-[11px] leading-4">{label}</span>
                  <span className="ak-label !tracking-hudwide leading-3 opacity-60">{en}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
