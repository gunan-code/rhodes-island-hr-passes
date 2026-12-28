#!/usr/bin/env node
/**
 * 把 android 工程的 Gradle 与依赖仓库换成国内镜像，否则国内网络下载 gradle 发行包
 * 与 AGP 依赖会超时（GitHub 直连已经失败过一次）。
 * 可重复运行；`npx cap add android` 重新生成工程后再跑一次即可。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ANDROID = join(ROOT, 'android');

if (process.env.NO_CN_MIRROR) {
  console.log('检测到 NO_CN_MIRROR，跳过国内镜像替换。');
  process.exit(0);
}

if (!existsSync(join(ANDROID, 'build.gradle'))) {
  console.error('还没有 android 工程，先运行 npx cap add android');
  process.exit(1);
}

const MIRROR = 'https://mirrors.cloud.tencent.com/gradle';
const REPOS = [
  'https://maven.aliyun.com/repository/google',
  'https://maven.aliyun.com/repository/public',
  'https://maven.aliyun.com/repository/central',
  'https://maven.aliyun.com/repository/gradle-plugin',
];

/** 1. Gradle 发行包走腾讯镜像 */
const wrapperPath = join(ANDROID, 'gradle', 'wrapper', 'gradle-wrapper.properties');
const wrapper = readFileSync(wrapperPath, 'utf8');
const version = wrapper.match(/gradle-([\d.]+)-all\.zip/)?.[1];
if (version && !wrapper.includes(MIRROR)) {
  writeFileSync(
    wrapperPath,
    wrapper.replace(
      /distributionUrl=.*/,
      `distributionUrl=${MIRROR.replace(':', '\\:')}/gradle-${version}-all.zip`,
    ),
  );
  console.log(`gradle 发行包 -> 腾讯镜像 (gradle-${version})`);
} else {
  console.log('gradle 发行包已是镜像或版本未识别，跳过');
}

/** 2. 依赖仓库前置阿里云镜像 */
const mirrorBlock = REPOS.map((url) => `        maven { url '${url}' }`).join('\n');
const buildPath = join(ANDROID, 'build.gradle');
let build = readFileSync(buildPath, 'utf8');
if (!build.includes('aliyun')) {
  build = build.replace(
    /(repositories\s*\{\n)(\s*)google\(\)/g,
    `$1${mirrorBlock}\n$2google()`,
  );
  writeFileSync(buildPath, build);
  console.log('build.gradle 的 buildscript 与 allprojects 仓库已加入阿里云镜像');
} else {
  console.log('build.gradle 已配置镜像，跳过');
}

/** 3. Cordova 桥接模块自带 repositories，也要一起换 */
const cordovaPath = join(ANDROID, 'capacitor-cordova-android-plugins', 'build.gradle');
if (existsSync(cordovaPath)) {
  let c = readFileSync(cordovaPath, 'utf8');
  if (!c.includes('aliyun')) {
    c = c.replace(/(repositories\s*\{\n)(\s*)google\(\)/g, `$1${mirrorBlock}\n$2google()`);
    writeFileSync(cordovaPath, c);
    console.log('capacitor-cordova-android-plugins 仓库已加入镜像');
  }
}

console.log('\n完成。可以运行 pnpm apk 构建。');
