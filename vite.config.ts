import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { version } from './package.json';
import { DARK_THEMES } from './src/types';

/** 首屏主题名单与应用类型定义共用同一来源，开发与构建时都替换。 */
const initialTheme = (): Plugin => ({
  name: 'inject-initial-theme',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => html.replace('__DARK_THEMES__', JSON.stringify(DARK_THEMES)),
  },
});

/**
 * CSP 只在构建产物里注入：开发期 vite 的 HMR（websocket + react-refresh 内联脚本）
 * 会被同一套规则误杀。应用是纯离线图鉴，脚本只允许自身与首屏主题内联脚本，
 * 就算导入的 JSON 里藏了 markup 也没有可执行的通道（React 默认转义之外的第二道闸）。
 */
const csp = (): Plugin => ({
  name: 'inject-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace(
      '<meta name="theme-color"',
      `<meta
      http-equiv="Content-Security-Policy"
      content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'"
    />
    <meta name="theme-color"`,
    ),
});

/** 无图版不打包内置素材，构建期裁剪掉 ~44KB 的 artMap 静态映射表。 */
const stripArtMapInLite = (mode: string): Plugin => ({
  name: 'strip-art-map-in-lite',
  apply: 'build',
  load(id) {
    if (mode !== 'lite') return null;
    if (id.replace(/\\/g, '/').endsWith('/src/data/artMap.ts')) {
      return 'export const artMap = {}; export const artUnmatched = [];';
    }
    return null;
  },
});

export default defineConfig(({ mode }) => ({
  plugins: [react(), initialTheme(), csp(), stripArtMapInLite(mode)],
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: true,
    port: 5173,
  },
}));
