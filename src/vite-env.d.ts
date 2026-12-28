/// <reference types="vite/client" />

/** 由 Vite 从 package.json 注入的应用版本。 */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** 出包版本：full=有图版（打包素材、隐藏数据编辑），lite=无图版（素材自行上传）；缺省为 dev */
  readonly VITE_FLAVOR?: 'full' | 'lite';
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
