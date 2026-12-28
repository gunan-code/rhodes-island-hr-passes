import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        surface: 'rgb(var(--c-surface) / <alpha-value>)',
        surface2: 'rgb(var(--c-surface2) / <alpha-value>)',
        card: 'rgb(var(--c-card) / <alpha-value>)',
        cardhi: 'rgb(var(--c-cardhi) / <alpha-value>)',
        line: 'rgb(var(--c-line) / <alpha-value>)',
        linesoft: 'rgb(var(--c-linesoft) / <alpha-value>)',
        ink: 'rgb(var(--c-ink) / <alpha-value>)',
        muted: 'rgb(var(--c-muted) / <alpha-value>)',
        accent: 'rgb(var(--c-accent) / <alpha-value>)',
        onaccent: 'rgb(var(--c-onaccent) / <alpha-value>)',
        signal: 'rgb(var(--c-signal) / <alpha-value>)',
        jade: 'rgb(var(--c-jade) / <alpha-value>)',
        warn: 'rgb(var(--c-warn) / <alpha-value>)',
        danger: 'rgb(var(--c-danger) / <alpha-value>)',
      },
      fontFamily: {
        sans: [
          '"Noto Sans SC"',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          'system-ui',
          '-apple-system',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
        // 只用系统自带等宽字体：应用离线运行，不能拉网络字体
        tech: [
          'ui-monospace',
          'SFMono-Regular',
          '"Roboto Mono"',
          '"Droid Sans Mono"',
          'Menlo',
          'Consolas',
          'monospace',
        ],
      },
      // 方舟 UI 是硬边工业风：把整条圆角刻度压平，
      // 组件里现有的 rounded-xl / rounded-2xl 不用逐个改就自动变直角。
      // rounded-full 保留，进度点、勾选圆标还要用。
      borderRadius: {
        none: '0',
        sm: '1px',
        DEFAULT: '2px',
        md: '2px',
        lg: '2px',
        xl: '2px',
        '2xl': '3px',
        '3xl': '3px',
        card: '2px',
        full: '9999px',
      },
      letterSpacing: {
        hud: '0.18em',
        hudwide: '0.28em',
      },
      boxShadow: {
        soft: '0 1px 0 rgb(0 0 0 / .28)',
        lift: '0 10px 34px rgb(0 0 0 / .55)',
      },
      keyframes: {
        fadeup: {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        sheetup: {
          '0%': { transform: 'translateY(14px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
      },
      animation: {
        fadeup: 'fadeup .28s ease-out both',
        sheetup: 'sheetup .22s ease-out both',
      },
    },
  },
  plugins: [],
} satisfies Config;
