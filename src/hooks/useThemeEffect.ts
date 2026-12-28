import { useEffect } from 'react';
import { useStore } from '@/store/useStore';
import { isDarkTheme, type ThemeMode } from '@/types';

const THEME_COLORS: Record<Exclude<ThemeMode, 'system'>, string> = {
  dark: '#0b0c0e',
  abyss: '#070c14',
  reunion: '#110d0b',
  light: '#e2e5e9',
  jieyuan: '#d6eae6',
  rhine: '#e9eee2',
};

/** system 解析成实际的深/浅，其余主题原样落地 */
export const resolveTheme = (theme: ThemeMode): Exclude<ThemeMode, 'system'> =>
  theme === 'system'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light'
    : theme;

/** 把设置里的主题应用到 <html>：.dark 控制 Tailwind 的 dark: 变体，data-theme 选配色令牌 */
export function useThemeEffect() {
  const theme = useStore((s) => s.settings.theme);

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');

    const apply = () => {
      const resolved = resolveTheme(theme);
      const dark = isDarkTheme(resolved);
      root.classList.toggle('dark', dark);
      root.setAttribute('data-theme', resolved);
      root.style.colorScheme = dark ? 'dark' : 'light';
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', THEME_COLORS[resolved] ?? '#0b0c0e');
    };

    apply();
    if (theme !== 'system') return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
}
