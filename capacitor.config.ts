import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.arknights.passcollection',
  appName: '啵柿的罗德岛人事部',
  webDir: 'dist',
  server: {
    // 用 https 协议承载，localStorage 与相对路径素材都能正常工作
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
