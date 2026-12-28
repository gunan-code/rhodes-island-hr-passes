/** 展示用文案映射。缺失的键直接显示原始字符串，因此新增类型无需改代码。 */

export const seriesTypeLabels: Record<string, string> = {
  normal: '数字盒',
  sp: 'SP',
  music: '音律联觉',
  collab: '联动',
  carnival: '嘉年华',
  integrated: '集成映射',
  whitelist: '白名单凭证',
  artbook: '设定集',
  elite: '精英干员特辑',
  april: '愚人节',
  other: '其他',
};

export const variantLabels: Record<string, string> = {
  elite1: '精一',
  elite2: '精二',
  unknown: '款式待确认',
  sp: 'SP',
  music: '音律',
  gift: '特别礼包',
  collab: '联动',
  carnival: '嘉年华',
  integrated: '集成映射',
  whitelist: '白名单凭证',
  artbook: '设定集',
  elite: '精英特辑',
  april: '愚人节',
  honor: '荣誉干员',
  limited: '限定',
  other: '其他',
};

export const labelOf = (
  map: Record<string, string>,
  key: string | null | undefined,
): string => (key ? (map[key] ?? key) : '未分类');
