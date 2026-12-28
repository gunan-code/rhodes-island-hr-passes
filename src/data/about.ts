/** 应用与作者信息。版本号统一来自 package.json，由 Vite 在构建时注入。 */

export const APP_NAME = '啵柿的罗德岛人事部';
export const APP_NAME_EN = 'HR DEPARTMENT';
export const APP_VERSION = __APP_VERSION__;

export const AUTHOR = '頋楠';
export const AUTHOR_TITLE = '摸鱼中';

/** 开源仓库地址：推送到 GitHub 后填入（如 https://github.com/<user>/<repo>），设置页与用户协议会自动链接至 Issues。 */
export const GITHUB_REPO_URL = 'https://github.com/gunan-code/rhodes-island-hr-passes';
export const GITHUB_ISSUES_URL = GITHUB_REPO_URL ? `${GITHUB_REPO_URL}/issues` : '';

export const OPEN_SOURCE_LICENSE = 'GPL-3.0';

export interface AuthorLink {
  label: string;
  en: string;
  href: string;
  /** 头像位用的单字标识 */
  mono: string;
}

export const AUTHOR_LINKS: AuthorLink[] = [
  {
    label: '小红书',
    en: 'XIAOHONGSHU',
    href: 'https://xhslink.cn/o/8WlOgSZlYAd',
    mono: '红',
  },
  {
    label: '抖音',
    en: 'DOUYIN',
    href: 'https://v.douyin.com/5KEI7rCx97o/',
    mono: '抖',
  },
];

export const COPYRIGHT_LINE =
  '源代码以 GNU GPL v3.0 协议开源；《明日方舟》及联动 IP 相关素材版权归鹰角网络（Hypergryph）及各对应版权方所有，本应用为个人非盈利收藏管理工具，与官方无关。';
