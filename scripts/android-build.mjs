#!/usr/bin/env node
/**
 * 一条命令产出 APK：自动定位 JDK 17 与 Android SDK，只读 local.properties，跑 gradlew。
 * 用法：pnpm apk                                debug 包（自测）
 *       pnpm apk:release --flavor full|lite      release 包（必须配置正式签名）
 * 均需先运行相应的 sync:android / sync:android:lite 生成并同步 android/ 工程。
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ANDROID = join(ROOT, 'android');
const ARGS = process.argv.slice(2);
const VARIANT = ARGS[0] === 'release' ? 'release' : 'debug';
const TASK = VARIANT === 'release' ? 'assembleRelease' : 'assembleDebug';
const WINDOWS = process.platform === 'win32';

const fail = (msg) => {
  console.error(`\n${msg}`);
  process.exit(1);
};

// 必须最先检查签名，不能让缺少 flavor 等参数掩盖分发风险。
if (VARIANT === 'release' && !existsSync(join(ANDROID, 'keystore.properties'))) {
  fail('缺少 android/keystore.properties：release 包不能用 debug 签名分发');
}

const flavorFlag = ARGS.find((arg) => arg === '--flavor' || arg.startsWith('--flavor='));
const flavor = flavorFlag === '--flavor'
  ? ARGS[ARGS.indexOf(flavorFlag) + 1]
  : flavorFlag?.slice('--flavor='.length);
if ((flavorFlag || VARIANT === 'release') && !['full', 'lite'].includes(flavor)) {
  fail('请指定 --flavor full 或 --flavor lite；release 包必须明确版本。');
}

const renameFlag = ARGS.find((arg) => arg.startsWith('--rename='));
const rename = renameFlag?.slice('--rename='.length);
if (renameFlag && !/^[\w.-]+\.apk$/.test(rename)) {
  fail(`--rename 的文件名不合法：${rename}`);
}

const gradlew = join(ANDROID, WINDOWS ? 'gradlew.bat' : 'gradlew');
if (!existsSync(gradlew)) {
  fail('还没有 android 工程，先运行：pnpm sync:android');
}

/** java -version 通常写入 stderr，因此同时读取两个输出流。 */
function probeJdk(home) {
  const java = home ? join(home, 'bin', WINDOWS ? 'java.exe' : 'java') : 'java';
  const result = spawnSync(java, ['-version'], { encoding: 'utf8' });
  const output = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
  const major = output.match(/(?:java|openjdk) version "(?:1\.)?(\d+)/)?.[1];
  return {
    valid: !result.error && result.status === 0 && Number(major) >= 17,
    detail: result.error?.stack ?? (output || `java -version 退出码：${result.status}`),
  };
}

/** JAVA_HOME 优先；否则检查 PATH，再扫描各平台常见安装目录。 */
function findJdk() {
  if (process.env.JAVA_HOME) {
    const check = probeJdk(process.env.JAVA_HOME);
    if (!check.valid) fail(`JAVA_HOME 必须指向 JDK 17 或以上版本。\n${check.detail}`);
    return process.env.JAVA_HOME;
  }
  const pathCheck = probeJdk();
  if (pathCheck.valid) return undefined;

  const bases = WINDOWS
    ? ['C:\\Program Files\\Eclipse Adoptium', 'C:\\Program Files\\Microsoft', 'C:\\Program Files\\Java']
    : process.platform === 'darwin'
      ? ['/Library/Java/JavaVirtualMachines', join(homedir(), 'Library', 'Java', 'JavaVirtualMachines')]
      : ['/usr/lib/jvm', '/usr/java'];
  const diagnostics = [pathCheck.detail];
  for (const base of bases) {
    if (!existsSync(base)) continue;
    for (const dir of readdirSync(base)) {
      const home = process.platform === 'darwin' ? join(base, dir, 'Contents', 'Home') : join(base, dir);
      if (!existsSync(join(home, 'bin', WINDOWS ? 'java.exe' : 'java'))) continue;
      const check = probeJdk(home);
      if (check.valid) return home;
      diagnostics.push(`${home}: ${check.detail}`);
    }
  }
  fail(`没找到可用的 JDK 17，请安装并设置 JAVA_HOME。\n${diagnostics.join('\n')}`);
}

function findSdk() {
  // 仅把现有 sdk.dir 作为兜底；绝不创建或修改 local.properties。
  const localProperties = join(ANDROID, 'local.properties');
  const sdkDir = existsSync(localProperties)
    ? readFileSync(localProperties, 'utf8').match(/^\s*sdk\.dir\s*[:=]\s*(.+?)\s*$/m)?.[1]
      .replace(/\\([\\:= ])/g, '$1')
    : undefined;
  const defaultSdk = WINDOWS
    ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'Android', 'Sdk')
    : process.platform === 'darwin'
      ? join(homedir(), 'Library', 'Android', 'sdk')
      : join(homedir(), 'Android', 'Sdk');
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    defaultSdk,
    WINDOWS ? 'C:\\Android\\Sdk' : undefined,
    sdkDir ? resolve(ANDROID, sdkDir) : undefined,
  ].filter(Boolean);
  const hit = candidates.find((dir) => existsSync(join(dir, 'platforms')));
  if (!hit) fail('没找到 Android SDK（需要 platforms 与 build-tools）；请设置 ANDROID_HOME 或配置 sdk.dir。');
  return hit;
}

const jdk = findJdk();
const sdk = findSdk();
const env = { ...process.env, ...(jdk ? { JAVA_HOME: jdk } : {}), ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk };
console.log(`JDK 17: ${jdk ?? 'PATH'}`);
console.log(`SDK: ${sdk}`);

// --no-daemon：不留守护进程，否则它占着 stdout 管道会让本脚本看起来“卡住不退出”。
const gradleArgs = [TASK, '--console=plain', '--no-daemon'];
if (flavor) gradleArgs.push(`-PflavorSuffix=${flavor}`);
console.log(`\n开始构建：gradlew ${gradleArgs.join(' ')}（首次会下载 Gradle 与依赖，可能要十几分钟）\n`);

try {
  if (WINDOWS) {
    execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', basename(gradlew), ...gradleArgs], {
      cwd: ANDROID, stdio: 'inherit', env,
    });
  } else {
    execFileSync('sh', [gradlew, ...gradleArgs], { cwd: ANDROID, stdio: 'inherit', env });
  }
} catch (error) {
  console.error(error);
  fail('Gradle 构建失败，请检查上面的原始报错。');
}

const apk = join(ANDROID, 'app', 'build', 'outputs', 'apk', VARIANT, `app-${VARIANT}.apk`);
if (!existsSync(apk)) fail(`构建结束但没找到 ${apk}`);

function verifyReleaseApk() {
  const buildTools = join(sdk, 'build-tools');
  if (!existsSync(buildTools)) fail(`找不到 Android SDK build-tools：${buildTools}`);
  const versions = readdirSync(buildTools)
    .filter((name) => /^\d+\.\d+\.\d+(?:-.*)?$/.test(name))
    .sort((a, b) => {
      const left = a.split(/[.-]/).slice(0, 3).map(Number);
      const right = b.split(/[.-]/).slice(0, 3).map(Number);
      for (let i = 0; i < 3; i += 1) {
        if (left[i] !== right[i]) return right[i] - left[i];
      }
      // 同版本优先正式版，再按数字比较预览版编号。
      if (a.includes('-') !== b.includes('-')) return a.includes('-') ? 1 : -1;
      return b.localeCompare(a, 'en', { numeric: true });
    });
  if (!versions.length) fail(`没有可用的 Android SDK build-tools：${buildTools}`);
  const apksigner = join(buildTools, versions[0], WINDOWS ? 'apksigner.bat' : 'apksigner');
  if (!existsSync(apksigner)) fail(`最高版本 build-tools 缺少 apksigner：${apksigner}`);
  console.log(`\n校验 release 签名：${apksigner}`);
  const args = ['verify', '--print-certs', apk];
  const result = WINDOWS
    ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', basename(apksigner), ...args], {
      cwd: dirname(apksigner), env, encoding: 'utf8',
    })
    : spawnSync(apksigner, args, { cwd: ANDROID, env, encoding: 'utf8' });
  const output = [result.stdout, result.stderr].filter(Boolean).join('\n');
  if (output) console.log(output.trim());
  if (result.error) console.error(result.error);
  if (result.error || result.status !== 0) fail('apksigner 签名校验失败，release 包不可分发。');
  if (/\bCN\s*=\s*"?Android Debug\b/i.test(output)) {
    fail('检测到 CN=Android Debug：release 包不能用 debug 签名分发。');
  }
}

// 校验完成前，绝不复制到 release-apk/ 或宣称可分发。
if (VARIANT === 'release') verifyReleaseApk();

let finalApk = apk;
if (VARIANT === 'release' || rename) {
  const name = rename || `app-${flavor}-release.apk`;
  const mapping = join(ANDROID, 'app', 'build', 'outputs', 'mapping', 'release', 'mapping.txt');
  if (VARIANT === 'release' && !existsSync(mapping)) fail(`缺少 release 混淆映射：${mapping}`);
  const keepDir = join(ROOT, 'release-apk');
  mkdirSync(keepDir, { recursive: true });
  finalApk = join(keepDir, name);
  copyFileSync(apk, finalApk);
  if (VARIANT === 'release') {
    const finalMapping = finalApk.replace(/\.apk$/, '.mapping.txt');
    copyFileSync(mapping, finalMapping);
    console.log(`混淆映射已保留：${finalMapping}`);
  }
}

const sizeMb = statSync(finalApk).size / 1024 / 1024;
console.log(`\nAPK 已生成：${finalApk}`);
if (VARIANT === 'release') {
  console.log(
    `体积：${sizeMb.toFixed(1)} MB —— release 签名已校验，可直接分发。` +
      '\n注意：以后每次发版要递增 package.json 的 version（自动生成 versionCode），且不能换签名密钥。',
  );
} else {
  console.log(`体积：${sizeMb.toFixed(1)} MB —— 传到手机装上即可（设置里允许「安装未知来源应用」）。`);
}
