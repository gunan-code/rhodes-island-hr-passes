/**
 * 数据模型。
 * 约定：series.type 与 pass.variantType 都是开放字符串，
 * 新增取值只需要往数据里加条目，核心代码不做枚举校验。
 */

export type ImageSource = 'official' | 'user' | 'none';

export interface Series {
  id: string;
  /** 展示编号，例如 "#01"、"SP01"、"音律01" */
  code: string;
  /** 展示名称，例如 "第 01 弹"、"音律联觉 2023" */
  name: string;
  /** 系列类型，开放字符串：normal / sp / music / collab / carnival / integrated / other ... */
  type: string;
  /** 排序权重，越小越前 */
  order: number;
  description?: string;
  releaseDate?: string | null;
  /** 上级系列 id：父系列只做分组汇总，通行证全部挂在子系列上 */
  parentId?: string | null;
  /** 该系列包含的款式类型，用于生成通行证与款式统计兜底 */
  variantTypes?: string[];
}

export interface Operator {
  id: string;
  name: string;
  /** 仅用于展示与筛选，不参与款式判断；null 表示资料待核实 */
  rarity: number | null;
  className: string | null;
  faction: string | null;
  avatar?: string | null;
}

export interface Pass {
  id: string;
  /** null 表示期数对应关系待核实 */
  seriesId: string | null;
  operatorId: string;
  /** 开放字符串：elite1 / elite2 / sp / music / collab / carnival / integrated / limited / other ... */
  variantType: string;
  /** 展示名，例如 "精一"、"精二"、"SP" */
  variantLabel: string;
  /** 该系列内的编号，例如 "003" */
  number: string;
  /** 本地素材路径，允许为空 */
  image: string | null;
  imageSource: ImageSource;
  imageVerified: boolean;
}

/** 用户对目录条目的就地修正（期数归属、款式），与目录分开存储，便于持久化 */
export interface PassOverride {
  seriesId?: string | null;
  variantType?: string;
  variantLabel?: string;
}

/** 通行证的用户态（可持久化部分） */
export interface PassStatus {
  /** 等价于 count > 0，保留字段便于导出格式兼容 */
  unlocked: boolean;
  /** 持有份数：同一张通行证可以复数收集 */
  count: number;
  favorite: boolean;
  unlockedAt: string | null;
  note: string;
  /** 用户手动覆盖的图片路径；undefined 表示沿用目录数据 */
  image?: string | null;
}

export type ViewMode = 'series' | 'operator' | 'avatar' | 'variant';
export type SortMode =
  | 'default'
  | 'rarity-desc'
  | 'rarity-asc'
  | 'progress-desc'
  | 'progress-asc'
  | 'count-desc'
  | 'recent'
  | 'name-asc';
/**
 * 主题：深色终端 / 罗德岛 / 整合（深色系）与 浅色深蓝 / 界园 / 莱茵（浅色系）/ 跟随系统（深浅之间）。
 * 深色系都要挂 .dark（badge 等组件用了 Tailwind 的 dark: 变体），判断走 isDarkTheme。
 */
export type ThemeMode = 'light' | 'dark' | 'jieyuan' | 'abyss' | 'reunion' | 'rhine' | 'system';
export const DARK_THEMES: readonly ThemeMode[] = ['dark', 'abyss', 'reunion'];
export const isDarkTheme = (t: ThemeMode): boolean => DARK_THEMES.includes(t);
export type CollectFilter = 'all' | 'unlocked' | 'locked';

export interface Settings {
  theme: ThemeMode;
  defaultView: ViewMode;
  /** 通行证详情与列表里收起职业、阵营等资料字段 */
  hideMeta: boolean;
}

/** 自定义页里的一张卡：同一张通行证重复选只累加数量，不再铺第二张 */
export interface ShelfCard {
  passId: string;
  /** 本页自己的份数，与图鉴的收集数量互不影响 */
  qty: number;
}

/**
 * 自定义页专属的自定义物品：自己起名、配图、写备注。
 * 只存在自定义页里，不进图鉴目录、不参与收集统计，和图鉴完全互不干涉。
 * 卡片的 passId 直接引用这里的 id（u 开头），ShelfGrid 查不到目录条目时就找它。
 */
export interface CustomItem {
  id: string;
  name: string;
  /** data URL（网页）或应用私有文件地址（原生）；null 用文字卡 */
  image: string | null;
  note: string;
  createdAt: number;
}

/** 自定义页：自己起标题，往里放通行证卡片 */
export interface CustomPage {
  id: string;
  title: string;
  cards: ShelfCard[];
  createdAt: number;
  /** 总览页里是否铺开卡片墙；undefined 视为铺开 */
  expanded?: boolean;
  /** 是否在卡片下方显示备注；undefined 视为收起 */
  notesOpen?: boolean;
}

export interface Filters {
  keyword: string;
  /** null 表示不限 */
  seriesType: string | null;
  seriesId: string | null;
  rarity: number | null;
  className: string | null;
  faction: string | null;
  variantType: string | null;
  status: CollectFilter;
  favoriteOnly: boolean;
}

export interface Catalog {
  series: Series[];
  operators: Operator[];
  passes: Pass[];
}

/** 备份内的用户图片为栅格 data URL；内置素材仅保留路径。旧路径备份仅原设备可读。 */
export interface Snapshot extends Partial<Catalog> {
  version: number;
  exportedAt?: string;
  statuses?: Record<string, PassStatus>;
  overrides?: Record<string, PassOverride>;
  settings?: Settings;
  shelves?: CustomPage[];
  customItems?: Record<string, CustomItem>;
}

export const UNKNOWN_SERIES_ID = '__unassigned__';

export const DEFAULT_FILTERS: Filters = {
  keyword: '',
  seriesType: null,
  seriesId: null,
  rarity: null,
  className: null,
  faction: null,
  variantType: null,
  status: 'all',
  favoriteOnly: false,
};

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  defaultView: 'series',
  // 默认精简：详情页的素材路径 / 归属 / 款式与列表的职业阵营先收起来，
  // 需要改数据的人在设置里切回「完整」。
  hideMeta: true,
};
