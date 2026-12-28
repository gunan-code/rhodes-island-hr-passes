#!/usr/bin/env node
/**
 * 立绘下载脚本（需要你手动运行；应用本身不抓取、不内置任何官方素材）。
 *
 *   node scripts/fetch-art.mjs resolve            只查文件名与 URL，不下载（生成 resolved.json）
 *   node scripts/fetch-art.mjs download --limit=20
 *   node scripts/fetch-art.mjs download
 *   node scripts/fetch-art.mjs sample             打印 wiki 上的真实文件名，用于调整命名规则
 *
 * 做法：先用 MediaWiki 的 list=allimages 按前缀批量拉取文件清单（几次请求，而不是几百次），
 * 在本地按「精一 / 精二」匹配出真实文件名与直链，再逐个下载到 assets-src/passes/。
 * 只有确认返回的是图片才写入 pass-art-import.json；匹配不到或下载失败的一律只报告，
 * 绝不用其他干员或其他款式的图片顶替。
 *（原图与中间产物都在 assets-src/，不进 public，不会被打包。）
 *
 * 默认单线程 + 400ms 间隔，社区 wiki 是志愿者维护的，请不要调得太激进。
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyIdMap } from '../src/data/legacyIdMap.ts';

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'assets-src', 'passes');
const WIKI = 'https://prts.wiki';
const API = `${WIKI}/api.php`;
const UA = 'arknights-pass-collection/local-personal-archival';

const { demoCatalog } = await import('../src/data/catalog.ts');
const { findOperatorMeta } = await import('../src/data/operatorIndex.ts');

/**
 * 款式 → 文件名后缀。PRTS 实际统计（1493 个立绘文件）：
 *   _1 465 个、_2 420 个、_skinN 皮肤、_1b/_2b 备选版本、_1+ 仅阿米娅升变 1 个
 * 因此 精一 = 立绘_X_1.png，精二 = 立绘_X_2.png；匹配不到就留空报告，
 * 绝不拿皮肤或其他款式的图顶替。
 */
const VARIANT_SUFFIX = {
  elite1: ['_1'],
  elite2: ['_2'],
};
const FILE_PREFIXES = ['立绘_'];

/**
 * 联动系列每位干员只有一张通行证，款式不是精一/精二，卡面就是该干员的立绘，
 * 按精一幅 _1 匹配；匹配不到就报未匹配，绝不拿皮肤或其他款式的图顶替。
 * 音律 / FES / 集成 / 白名单 / 愚人节 不在这里，那些等使用者自己导入。
 */
const COLLAB_SUFFIX = ['_1'];

const args = process.argv.slice(2);
const cmd = args[0] ?? 'resolve';
const numFlag = (key, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${key}=`));
  return hit ? Number(hit.split('=')[1]) : fallback;
};
const delayMs = numFlag('delay', 400);
const limit = numFlag('limit', Infinity);
const seriesFilter = args.find((a) => a.startsWith('--series='))?.slice('--series='.length);
const resolvedPath = join(OUT_DIR, 'resolved.json');
let previousResolved = { tasks: [], unmatched: [] };
try {
  previousResolved = JSON.parse(await readFile(resolvedPath, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const previousById = new Map(previousResolved.tasks.map((t) => [legacyIdMap[t.passId] ?? t.passId, t]));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA } });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 120)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`返回的不是 JSON（可能被限流）：${text.slice(0, 120)}`);
  }
}

/** 按前缀批量拉取文件清单：name -> url */
async function listFilesByPrefix(prefix) {
  const map = new Map();
  let cont;
  let page = 0;
  do {
    const url =
      `${API}?format=json&action=query&list=allimages&aiprefix=${encodeURIComponent(prefix)}` +
      `&ailimit=500&redirects=1${cont ? `&aicontinue=${encodeURIComponent(cont)}` : ''}`;
    const json = await getJson(url);
    for (const item of json?.query?.allimages ?? []) {
      if (item.name && item.url) map.set(item.name, item.url);
    }
    cont = json?.continue?.aicontinue ?? json?.aicontinue;
    page += 1;
    if (cont) await sleep(delayMs);
  } while (cont && page < 40);
  return map;
}

async function buildFileIndex() {
  const index = new Map();
  for (const prefix of FILE_PREFIXES) {
    const found = await listFilesByPrefix(prefix);
    console.log(`前缀「${prefix}」匹配到 ${found.size} 个文件`);
    for (const [k, v] of found) if (!index.has(k)) index.set(k, v);
    await sleep(delayMs);
  }
  return index;
}

/** 在文件名索引里为一个干员+候选后缀找唯一确定的直链；找不到返回 null */
function matchFile(index, operatorName, suffixes) {
  if (!suffixes?.length) return null;
  for (const prefix of FILE_PREFIXES) {
    for (const suffix of suffixes) {
      const name = `${prefix}${operatorName}${suffix}.png`;
      if (index.has(name)) return { name, url: index.get(name) };
    }
  }
  // 容错：大小写/空格差异
  const target = new RegExp(
    `^(${FILE_PREFIXES.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})` +
      operatorName.replace(/[.*+?^${}()/]/g, '\\$&') +
      `(${suffixes.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\.png$`,
    'i',
  );
  for (const [name, url] of index) if (target.test(name)) return { name, url };
  return null;
}

function collectTargets() {
  const seriesIndex = new Map(demoCatalog.series.map((s) => [s.id, s]));
  const targets = [];
  for (const pass of demoCatalog.passes) {
    if (seriesFilter && pass.seriesId !== seriesFilter) continue;
    const meta = findOperatorMeta(pass.operatorId);
    if (!meta) continue;
    const series = seriesIndex.get(pass.seriesId);
    const suffixes =
      VARIANT_SUFFIX[pass.variantType] ?? (series?.type === 'collab' ? COLLAB_SUFFIX : undefined);
    if (!suffixes) continue;
    const previous = previousById.get(pass.id);
    targets.push({
      passId: previous?.passId ?? pass.id,
      operator: meta.name,
      variant: pass.variantType,
      variantLabel: pass.variantLabel,
      suffixes,
      series: series?.code ?? '待核实',
      // ID 含冒号，磁盘文件名须兼容 Windows；旧素材文件名保持原样。
      file: previous?.file ?? `${pass.id.replaceAll(':', '_')}.png`,
    });
  }
  return targets;
}

const targets = collectTargets();

if (cmd === 'stats') {
  const index = await buildFileIndex();
  const dist = new Map();
  for (const name of index.keys()) {
    const m = name.match(/^立绘_.+?(_(?:\d\+?b?|skin\d[a-z_]*|special\w*))?\.png$/);
    const suffix = m?.[1] ?? '(none)';
    dist.set(suffix, (dist.get(suffix) ?? 0) + 1);
  }
  const sorted = [...dist].sort((a, b) => b[1] - a[1]);
  console.log(`\n立绘文件共 ${index.size} 个，后缀分布：`);
  for (const [suffix, n] of sorted) console.log(`  ${suffix.padEnd(12)} ${n}`);
  const probe = process.argv.find((a) => a.startsWith('--name='))?.split('=')[1];
  if (probe) {
    console.log(`\n含「${probe}」的文件：`);
    for (const n of index.keys()) if (n.includes(probe)) console.log('  ' + n);
  }
  process.exit(0);
}

if (cmd === 'sample') {
  const index = await buildFileIndex();
  const names = [...index.keys()];
  console.log(`\n共 ${names.length} 个文件，前 30 个：`);
  for (const n of names.slice(0, 30)) console.log('  ' + n);
  const amiya = names.filter((n) => n.includes('阿米娅'));
  console.log(`\n含「阿米娅」的文件（${amiya.length}）：`);
  for (const n of amiya.slice(0, 20)) console.log('  ' + n);
  process.exit(0);
}

console.log(`待处理 ${targets.length} 条（精一/精二），正在解析文件名...`);
const index = await buildFileIndex();

const tasks = [];
const unmatched = [];
for (const t of targets) {
  const hit = matchFile(index, t.operator, t.suffixes);
  if (hit) tasks.push({ ...t, wikiFile: hit.name, url: hit.url });
  else unmatched.push(t);
}

await mkdir(OUT_DIR, { recursive: true });
console.log(`解析成功 ${tasks.length} 条，未匹配 ${unmatched.length} 条 -> assets-src/passes/resolved.json`);

/**
 * 文件名是 <passId>.png，而 passId 含系列内序号；目录规则一变序号就会漂移，
 * 旧文件可能对应到另一个干员。这里对比上一次的映射，映射变了的文件一律删掉重下。
 */
const previous = Object.fromEntries(previousResolved.tasks.map((t) => [t.passId, t.wikiFile]));
const allTasks = seriesFilter
  ? [...previousResolved.tasks.filter((t) => !targets.some((target) => target.passId === t.passId)), ...tasks]
  : tasks;
const allUnmatched = [...new Set([
  ...(seriesFilter ? previousResolved.unmatched : []),
  ...unmatched.map((u) => `${u.operator} ${u.variantLabel}`),
])];
await writeFile(resolvedPath, JSON.stringify({ generatedAt: new Date().toISOString(), tasks: allTasks, unmatched: allUnmatched }, null, 2));

let stale = 0;
for (const task of tasks) {
  if (!previous[task.passId] || previous[task.passId] === task.wikiFile) continue;
  try {
    await rm(join(OUT_DIR, task.file));
    stale += 1;
  } catch {
    /* 文件本来就不存在 */
  }
}
if (stale) console.log(`检测到 ${stale} 个条目的素材映射发生变化（序号漂移），已删除等待重下。`);

if (cmd === 'resolve') {
  if (unmatched.length) {
    console.log('\n未匹配样例（说明命名规则还需调整，不会瞎猜填图）：');
    for (const u of unmatched.slice(0, 15)) console.log(`  - ${u.operator} ${u.variantLabel}（${u.series}）`);
  }
  process.exit(0);
}

if (cmd !== 'download') {
  console.error(`未知命令：${cmd}（可用：sample | resolve | download）`);
  process.exit(1);
}

const importMap = {};
let ok = 0;
let skipped = 0;
const failed = [];

for (const task of tasks.slice(0, limit)) {
  const target = join(OUT_DIR, task.file);
  try {
    await readFile(target);
    importMap[task.passId] = { image: `/assets/passes/${task.file}` };
    skipped += 1;
    continue;
  } catch {
    /* 未下载，继续 */
  }

  try {
    const res = await fetch(task.url, { headers: { 'user-agent': UA }, redirect: 'follow' });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !type.startsWith('image/')) {
      failed.push(`${task.operator} ${task.variantLabel} -> HTTP ${res.status} ${type.split(';')[0]}`);
      await res.body?.cancel();
    } else {
      await writeFile(target, Buffer.from(await res.arrayBuffer()));
      importMap[task.passId] = { image: `/assets/passes/${task.file}` };
      ok += 1;
      if ((ok + skipped) % 20 === 0) console.log(`  进度 ${ok + skipped}/${tasks.length}`);
    }
  } catch (error) {
    failed.push(`${task.operator} ${task.variantLabel} -> ${error.message}`);
  }

  if (delayMs > 0) await sleep(delayMs);
}

await writeFile(
  join(OUT_DIR, 'pass-art-import.json'),
  JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), statuses: importMap }, null, 2),
);

console.log(`\n下载 ${ok} 张，已存在 ${skipped} 张，失败 ${failed.length} 张，未匹配 ${unmatched.length} 条。`);
console.log('导入文件：assets-src/passes/pass-art-import.json（在设置页导入即可写入 image 路径）');
if (failed.length) {
  console.log('\n失败清单（未写入任何路径）：');
  for (const line of failed.slice(0, 30)) console.log('  - ' + line);
}
