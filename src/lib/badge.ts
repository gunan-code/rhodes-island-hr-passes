/**
 * 标签配色。类型键是开放字符串：未知取值从调色板里按哈希取一个，
 * 因此新增系列类型 / 款式类型不需要改这里的代码。
 */

export interface BadgeStyle {
  label: string;
  dot: string;
  solid: string;
  soft: string;
  text: string;
  gradient: string;
}

const PALETTE: BadgeStyle[] = [
  {
    label: 'slate',
    dot: 'bg-slate-400',
    solid: 'bg-slate-500 text-white',
    soft: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
    text: 'text-slate-500 dark:text-slate-400',
    gradient: 'from-slate-400/70 to-slate-600/70',
  },
  {
    label: 'violet',
    dot: 'bg-violet-400',
    solid: 'bg-violet-500 text-white',
    soft: 'bg-violet-500/15 text-violet-600 dark:text-violet-300',
    text: 'text-violet-500 dark:text-violet-400',
    gradient: 'from-violet-400/70 to-violet-700/70',
  },
  {
    label: 'pink',
    dot: 'bg-pink-400',
    solid: 'bg-pink-500 text-white',
    soft: 'bg-pink-500/15 text-pink-600 dark:text-pink-300',
    text: 'text-pink-500 dark:text-pink-400',
    gradient: 'from-pink-400/70 to-pink-700/70',
  },
  {
    label: 'sky',
    dot: 'bg-sky-400',
    solid: 'bg-sky-500 text-white',
    soft: 'bg-sky-500/15 text-sky-600 dark:text-sky-300',
    text: 'text-sky-500 dark:text-sky-400',
    gradient: 'from-sky-400/70 to-sky-700/70',
  },
  {
    label: 'amber',
    dot: 'bg-amber-400',
    solid: 'bg-amber-500 text-white',
    soft: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
    text: 'text-amber-500 dark:text-amber-400',
    gradient: 'from-amber-300/70 to-amber-600/70',
  },
  {
    label: 'emerald',
    dot: 'bg-emerald-400',
    solid: 'bg-emerald-500 text-white',
    soft: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
    text: 'text-emerald-500 dark:text-emerald-400',
    gradient: 'from-emerald-400/70 to-emerald-700/70',
  },
  {
    label: 'rose',
    dot: 'bg-rose-400',
    solid: 'bg-rose-500 text-white',
    soft: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
    text: 'text-rose-500 dark:text-rose-400',
    gradient: 'from-rose-400/70 to-rose-700/70',
  },
  {
    label: 'indigo',
    dot: 'bg-indigo-400',
    solid: 'bg-indigo-500 text-white',
    soft: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300',
    text: 'text-indigo-500 dark:text-indigo-400',
    gradient: 'from-indigo-400/70 to-indigo-700/70',
  },
  {
    label: 'teal',
    dot: 'bg-teal-400',
    solid: 'bg-teal-500 text-white',
    soft: 'bg-teal-500/15 text-teal-600 dark:text-teal-300',
    text: 'text-teal-500 dark:text-teal-400',
    gradient: 'from-teal-400/70 to-teal-700/70',
  },
];

/** 明确语义的固定映射，其余走哈希兜底 */
const KNOWN: Record<string, number> = {
  normal: 0,
  other: 0,
  sp: 1,
  music: 2,
  collab: 3,
  carnival: 4,
  integrated: 5,
  elite1: 7,
  elite2: 1,
  limited: 6,
  artbook: 8,
  elite: 5,
  april: 6,
  gift: 2,
  honor: 3,
  unknown: 0,
};

const hash = (key: string) => {
  let h = 0;
  for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) | 0;
  return Math.abs(h);
};

export const badgeStyle = (key: string): BadgeStyle =>
  PALETTE[Object.prototype.hasOwnProperty.call(KNOWN, key) ? KNOWN[key] : hash(key) % PALETTE.length];
