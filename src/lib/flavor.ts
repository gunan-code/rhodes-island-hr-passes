/**
 * 出包版本：
 *   dev  本地开发（默认）：素材在，数据编辑也在，改目录/修正数据用这个
 *   full 有图版：压缩素材随包，面向使用者，隐藏素材路径/归属/款式的数据编辑入口
 *   lite 无图版：不打包任何素材，通行证详情里改为自行上传图片
 */
const raw = import.meta.env.VITE_FLAVOR;

export const FLAVOR = raw === 'full' ? 'full' : raw === 'lite' ? 'lite' : 'dev';
export const IS_LITE = FLAVOR === 'lite';
/** 是否开放目录修正入口（素材路径 / 所属系列 / 款式） */
export const CAN_EDIT_DATA = FLAVOR !== 'full';
