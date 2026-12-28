#!/usr/bin/env node
/**
 * 由 assets-src/passes/*.png 生成 22:45（通行证实物竖版比例）的裁切图：
 *   public/assets/passes/thumbs/<passId>.webp  220x450   列表卡片用
 *   public/assets/passes/art/<passId>.webp     660x1350  详情用
 *
 * 原始 PNG 只放在 assets-src/（不进 public），vite build 不再拷贝 1.6GB 原图，
 * 打 APK 前也就不再需要 prepare-mobile-dist.mjs 删原图这一步。
 *
 * 定位方式：精二立绘常带巨大的背景构图（光环、巨像、飞散刀刃），
 * 用「透明像素包围盒」会框到背景，所以改成先找人物本身：
 *   1. 肤色团块聚类 -> 头部中心 (faceX, faceY) 与头高 headH
 *   2. 在头部正下方的列带里向下找不透明像素的最低点 -> 脚底
 *   3. 以 faceX 为横向中心开窗，纵向从头顶上方一点到脚底
 * 精一只取上半身（约 4.5 个头高），精二取头顶到脚底的全身，四周留白最少。
 * 找不到肤色（如机甲/无人形）时退回包围盒重心，再不行用图片中心。
 *
 *   node scripts/build-thumbs.mjs                     全部重新生成
 *   node scripts/build-thumbs.mjs --missing           只补缺失的
 *   node scripts/build-thumbs.mjs --only=n28_01,n28_02 只处理指定条目（调参用）
 */
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cpus, tmpdir } from 'node:os';
import sharp from 'sharp';

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '..');
/** 原图与解析/报告 JSON 都在源码素材目录，不进 public */
const SRC = join(ROOT, 'assets-src', 'passes');
/** 压缩图才进 public，随构建打包 */
const OUT = join(ROOT, 'public', 'assets', 'passes');
const THUMB = join(OUT, 'thumbs');
const ART = join(OUT, 'art');
const AVATAR = join(OUT, 'avatars');

/** 卡片宽高比 22 : 45 */
const RATIO = 22 / 45;
const SIZES = [
  { dir: THUMB, width: 220, height: 450 },
  { dir: ART, width: 660, height: 1350 },
];
const AVATAR_SIZE = 200;
const CONCURRENCY = Math.max(2, Math.min(8, cpus().length));
/** 1 星非人形干员（机甲/小车/机器人）：没有脸可对，改成整幅缩小取景 */
const NON_HUMAN = new Set([
  'Lancet-2', 'Castle-3', 'THRM-EX', 'Friston-3', 'PhonoR-0', 'CONFESS-47',
  'GALLUS²', '泰拉大陆调查团', '罗德岛隐秘队', 'U-Official', 'Mon3tr',
]);
/** 头像裁切时无拟人脸部的小车/机甲/动物/群体，按主体包围盒居中取正方形 */
const ROBOT_AVATAR = new Set([
  'Lancet-2', 'Castle-3', 'THRM-EX', 'Friston-3', 'PhonoR-0', 'CONFESS-47',
  'GALLUS²', '泰拉大陆调查团', '罗德岛隐秘队', '正义骑士号', 'Miss.Christine', '罗小黑', '虎狼丸',
]);

/** 实物取景与默认规则相反的系列：这些系列精一印全身、精二印半身特写 */
const SWAP_FRAME = new Set(['n54']);

/** 分析用的缩小宽度：够认出脸，又比读 2K 原图快得多 */
const PROBE = 420;
const ALPHA_MIN = 24;

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

const exists = async (p) => {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
};

/** 肤色：浅而偏灰的暖色。刻意收紧，避免把金焰/爆炸光当成脸 */
const isSkin = (r, g, b, a) =>
  a > 60 &&
  r > 165 &&
  g > 135 &&
  b > 115 &&
  r > g &&
  g >= b &&
  r - b > 22 &&
  r - b < 95 &&
  r - g > 6 &&
  r - g < 55;

/**
 * 候选框的"像不像脸"：
 *  - 高频细节（眼睛、眉毛、发丝、下颌线）
 *  - 框内有深色像素（眼珠/睫毛/眉），裸露大腿这类皮肤块没有
 *  - 位置偏人物包围盒上方
 */
function faceQuality(data, w, h, ch, box, relY) {
  const x0 = Math.max(0, Math.floor(box.x - box.width / 2));
  const x1 = Math.min(w - 2, Math.ceil(box.x + box.width / 2));
  const y0 = Math.max(0, Math.floor(box.y - box.height / 2));
  const y1 = Math.min(h - 2, Math.ceil(box.y + box.height / 2));
  let grad = 0;
  let dark = 0;
  let n = 0;
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const i = (y * w + x) * ch;
      if (data[i + 3] <= ALPHA_MIN) continue;
      const lum = 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
      if (lum < 100) dark += 1;
      const j = i + ch;
      const k = i + w * ch;
      grad += Math.abs(lum - (0.3 * data[j] + 0.59 * data[j + 1] + 0.11 * data[j + 2]));
      grad += Math.abs(lum - (0.3 * data[k] + 0.59 * data[k + 1] + 0.11 * data[k + 2]));
      n += 1;
    }
  }
  if (!n) return 0;
  const edge = grad / (n * 2);
  const darkRatio = dark / n;
  // 脸必须在人物包围盒的上方；裸露大腿的皮肤像素比脸多，只能靠位置与细节压过它
  const prior = Math.exp(-(((relY - 0.18) / 0.26) ** 2));
  return (
    clamp(edge / 7, 0.15, 2.2) *
    clamp(0.3 + darkRatio * 14, 0.3, 1.7) *
    clamp(prior, 0.1, 1)
  );
}

async function analyze(srcPath, debug = false) {
  const meta = await sharp(srcPath).metadata();
  const full = { width: meta.width, height: meta.height };
  const fallbackBox = {
    left: 0,
    top: 0,
    right: full.width - 1,
    bottom: full.height - 1,
    width: full.width,
    height: full.height,
    center: full.width / 2,
  };
  const fallbackFace = {
    x: full.width / 2,
    y: full.height * 0.25,
    headH: full.height * 0.1,
    top: 0,
    bottom: full.height,
  };
  const fallbackDiag = { faceFound: false, headScore: 0, axisPrior: 0, feetRatio: 1 };

  let probe;
  try {
    probe = await sharp(srcPath)
      .ensureAlpha()
      .resize({ width: PROBE, withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true });
  } catch {
    return { full, box: fallbackBox, face: fallbackFace, diag: fallbackDiag };
  }

  const { data, info } = probe;
  const w = info.width;
  const h = info.height;
  const ch = info.channels;
  const scale = full.width / w;

  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  const skin = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * ch;
      const a = data[i + 3];
      if (a <= ALPHA_MIN) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (isSkin(data[i], data[i + 1], data[i + 2], a)) skin.push(x, y);
    }
  }
  if (maxX < minX) {
    return { full, box: fallbackBox, face: fallbackFace, diag: fallbackDiag };
  }

  const box = { left: minX, top: minY, right: maxX, bottom: maxY, width: maxX - minX + 1, height: maxY - minY + 1 };

  /**
   * 躯干横向轴线：取包围盒 35%~60% 高度这段（胸腔/腰）的不透明像素重心。
   * 头一定在躯干正上方，而背景魔兽、飘散特效通常不在这条轴上，
   * 用它约束候选比"猜脸的特征"稳得多。
   */
  let axisX = (box.left + box.right) / 2;
  {
    const from = Math.round(box.top + box.height * 0.35);
    const to = Math.round(box.top + box.height * 0.6);
    let sx = 0;
    let n = 0;
    for (let y = clamp(from, 0, h - 1); y <= clamp(to, 0, h - 1); y += 1) {
      for (let x = 0; x < w; x += 1) {
        if (data[(y * w + x) * ch + 3] <= ALPHA_MIN) continue;
        sx += x;
        n += 1;
      }
    }
    if (n > w) axisX = sx / n;
  }

  /**
   * 肤色团块聚类选头。
   * 关键：金焰、龙形、爆炸光这类弥散大块的肤色像素比脸还多，
   * 所以不能取"最多"的团块，要取"尺寸像头、而且够密"的团块。
   */
  let face = null;
  let faceFound = false;
  let lastAxisPrior = 1;
  let chosenScore = 0;
  if (skin.length >= 40) {
    const cell = Math.max(3, Math.round(w / 70));
    const gw = Math.ceil(w / cell);
    const gh = Math.ceil(h / cell);
    const grid = new Int32Array(gw * gh);
    for (let k = 0; k < skin.length; k += 2) {
      const gx = Math.min(gw - 1, Math.floor(skin[k] / cell));
      const gy = Math.min(gh - 1, Math.floor(skin[k + 1] / cell));
      grid[gy * gw + gx] += 1;
    }

    const minHead = h * 0.02;
    const maxHead = h * 0.17;
    let best = null;
    let bestScore = 0;
    const candidates = [];
    for (let gy = 0; gy < gh; gy += 1) {
      for (let gx = 0; gx < gw; gx += 1) {
        if (grid[gy * gw + gx] === 0) continue;
        const cx = (gx + 0.5) * cell;
        const cy = (gy + 0.5) * cell;
        const reach = cell * 2.6;
        let n = 0;
        let sx = 0;
        let sy = 0;
        let loX = w;
        let hiX = 0;
        let loY = h;
        let hiY = 0;
        for (let k = 0; k < skin.length; k += 2) {
          const x = skin[k];
          const y = skin[k + 1];
          if (Math.abs(x - cx) > reach || Math.abs(y - cy) > reach) continue;
          n += 1;
          sx += x;
          sy += y;
          if (x < loX) loX = x;
          if (x > hiX) hiX = x;
          if (y < loY) loY = y;
          if (y > hiY) hiY = y;
        }
        const spanY = hiY - loY;
        const spanX = hiX - loX;
        if (n < 10 || spanY < minHead || spanY > maxHead) continue;
        const meanX = sx / n;
        const meanY = sy / n;
        const density = n / ((spanX + 1) * (spanY + 1));
        const relY = (meanY - box.top) / box.height;
        const quality = faceQuality(data, w, h, ch, { x: meanX, y: meanY, width: spanX, height: spanY }, relY);
        // 皮肤数量只做有界加权：脸是小块，大腿/龙身是大块，不能让它靠数量赢
        // 头必须在躯干轴线正上方，用来压掉背景魔兽/特效色块
        const axisPrior = Math.exp(-(((meanX - axisX) / (w * 0.1)) ** 2));
        const score =
          clamp(Math.log2(n + 1) / 7, 0.35, 1.25) *
          clamp(density * 6, 0.35, 2.0) *
          quality *
          clamp(axisPrior, 0.05, 1);
        candidates.push({ x: meanX, y: meanY, n, spanX, spanY, relY, quality, axisPrior, score });
        if (score > bestScore) {
          bestScore = score;
          best = { x: meanX, y: meanY, width: spanX, height: spanY, relY, quality, axisPrior };
        }
      }
    }
    if (best) {
      face = best;
      faceFound = true;
      lastAxisPrior = best.axisPrior ?? 1;
      chosenScore = bestScore;
    }
    if (debug) {
      const top = candidates.sort((a, b) => b.score - a.score).slice(0, 6);
      console.log(`  候选（box.top=${Math.round(box.top)} box.h=${Math.round(box.height)} 皮肤点=${skin.length / 2}）：`);
      for (const c of top) {
        console.log(
          `    x${(c.x / w).toFixed(2)} y${(c.y / h).toFixed(2)} relY${c.relY.toFixed(2)} ` +
            `n${c.n} span${c.spanX}x${c.spanY} q${c.quality.toFixed(2)} axis${c.axisPrior.toFixed(2)} score${c.score.toFixed(1)}`,
        );
      }
    }
  }

  /**
   * 没认出脸时的兜底：不要再用整幅包围盒（背景巨像会把框撑满，人就缩在一角），
   * 改成沿躯干轴线开一条竖带，用这条带自己的上下界当作人物的头顶与脚底。
   */
  if (!face) {
    const half = Math.max(6, w * 0.14);
    const from = clamp(Math.round(axisX - half), 0, w - 1);
    const to = clamp(Math.round(axisX + half), from + 1, w);
    const need = Math.max(2, (to - from) * 0.22);
    let topRow = box.bottom;
    let bottomRow = box.top;
    for (let y = box.top; y <= box.bottom; y += 1) {
      let hit = 0;
      for (let x = from; x < to; x += 1) {
        if (data[(y * w + x) * ch + 3] > ALPHA_MIN) hit += 1;
      }
      if (hit >= need) {
        if (y < topRow) topRow = y;
        bottomRow = y;
      }
    }
    const span = Math.max(8, bottomRow - topRow);
    face = {
      x: axisX,
      y: topRow + span * 0.09,
      width: to - from,
      height: span * 0.13,
    };
  }

  /** 头部正下方的列带里找最低的不透明像素 = 脚底 */
  const legHalf = Math.max(face.width * 1.4, w * 0.03);
  const from = Math.round(clamp(face.x - legHalf, 0, w - 1));
  const to = Math.round(clamp(face.x + legHalf, from + 1, w));
  let feet = box.bottom;
  for (let y = h - 1; y > face.y; y -= 1) {
    let hit = 0;
    for (let x = from; x < to; x += 1) {
      if (data[(y * w + x) * ch + 3] > ALPHA_MIN) hit += 1;
    }
    if (hit >= Math.max(2, (to - from) * 0.18)) {
      feet = y;
      break;
    }
  }

  return {
    full,
    box: {
      left: box.left * scale,
      top: box.top * scale,
      right: box.right * scale,
      bottom: box.bottom * scale,
      width: box.width * scale,
      height: box.height * scale,
      center: (box.left + box.width / 2) * scale,
    },
    face: {
      x: face.x * scale,
      y: face.y * scale,
      headH: face.height * scale,
      // 肤色块只是"脸"，头发在它的上方；只留 0.55 倍会把头顶切掉
      top: Math.max(0, (face.y - face.height * 1.35) * scale),
      bottom: feet * scale,
    },
    diag: {
      faceFound: Boolean(faceFound),
      headScore: +chosenScore.toFixed(1),
      axisPrior: +(lastAxisPrior || 0).toFixed(2),
      feetRatio: +(feet / h).toFixed(2),
    },
  };
}

/** 以人物横向中心开窗，窗口比例严格 22:45，越界则整体内收；当人工锚点显式指定 top < 0 时允许顶部透明留白 */
function pickWindow(full, { anchorX, top, height }, allowNegTop = false) {
  let winH = clamp(height, full.height * 0.12, full.height);
  let winW = winH * RATIO;
  if (winW > full.width) {
    winW = full.width;
    winH = winW / RATIO;
  }
  const roundedW = Math.round(winW);
  const roundedH = Math.round(winH);
  const left = Math.round(clamp(anchorX - winW / 2, 0, full.width - winW));
  if (allowNegTop && top < 0) {
    const padTop = Math.round(clamp(-top, 0, roundedH * 0.25));
    const extractH = Math.min(full.height, Math.max(1, roundedH - padTop));
    const padBottom = Math.max(0, roundedH - padTop - extractH);
    return {
      left,
      top: 0,
      width: roundedW,
      height: extractH,
      padTop,
      padBottom,
    };
  }
  let y = clamp(top, 0, full.height - winH);
  // 底部不够就往上挪，尽量把人物完整框进来
  if (y + winH < top + height) y = clamp(top + height - winH, 0, full.height - winH);
  return {
    left,
    top: Math.round(y),
    width: roundedW,
    height: roundedH,
    padTop: 0,
    padBottom: 0,
  };
}

/** 自动取景：返回横向中心、窗口顶边与窗口高度（原图像素） */
function autoFrame(variant, full, box, face, operator) {
  if (variant === 'elite2') {
    return {
      anchorX: face.x,
      top: face.top,
      height: Math.max(face.bottom - face.top, face.headH * 3),
    };
  }
  if (NON_HUMAN.has(operator)) {
    // 机甲/小车没有脸可对，缩小到几乎整幅，让它完整落在卡片里
    return { anchorX: box.center, top: full.height * 0.02, height: full.height * 0.96 };
  }
  // 精一：纵向按「识别到的头顶」定位，而不是包围盒顶部——
  // 包围盒顶常常是特效/背景，会把人物挤到卡片下半部。
  // 高度取 8 个头高（约到胯），但头小的角色不能因此缩成特写，
  // 所以再兜一个「人物高度的一半」的下限。
  return {
    anchorX: face.x,
    top: face.top - face.headH * 1.5,
    height: Math.max(face.headH * 10, box.height * 0.6),
  };
}

/** 精二卡面做半身特写：以头为锚取约 4.5 个头高（到腰）。
 *  不能看人物包围盒——精二立绘常带巨像/背景，包围盒会把构图撑成全景。 */
const halfBodyFrame = (full, box, face) => ({
  anchorX: face.x,
  top: face.top - face.headH * 1.2,
  height: face.headH * 4.5,
});

/** 精一卡面做全身：沿用默认精二的全身规则 */
const fullBodyFrame = (full, box, face) => ({
  anchorX: face.x,
  top: face.top,
  height: Math.max(face.bottom - face.top, face.headH * 3),
});

/** 裁切正方形大头头像窗口：优先用位于已核对卡面框中上部的识别脸部，否则退回卡面框顶部居中；支持 scripts/avatar-overrides.json 逐人精调 */
function avatarSpecOf(full, box, face, diag, spec, variant, passId) {
  const operator = operatorOf.get(passId);
  const seriesId = passId.split('_')[0];
  const swapped =
    SWAP_FRAME.has(seriesId) &&
    (variant === 'elite1' || variant === 'elite2') &&
    !NON_HUMAN.has(operator);
  const isFullBody = variant === 'elite2' ? !swapped : swapped;

  let cx;
  let cy;
  let side;
  if (ROBOT_AVATAR.has(operator)) {
    side = Math.min(full.width, full.height, Math.max(box.width, box.height) * 0.9);
    cx = box.center;
    cy = box.top + box.height * 0.46;
  } else {
    const maxFaceRelY = isFullBody ? 0.42 : 0.34;
    const faceInsideSpec =
      diag.faceFound &&
      face.x >= spec.left + spec.width * 0.22 &&
      face.x <= spec.left + spec.width * 0.78 &&
      face.y >= spec.top &&
      face.y <= spec.top + spec.height * maxFaceRelY;
    if (faceInsideSpec) {
      cx = face.x;
      const minSide = spec.width * (isFullBody ? 0.46 : 0.64);
      const maxSide = spec.width * (isFullBody ? 0.82 : 0.9);
      side = clamp(face.headH * 3.8, minSide, maxSide);
      cy = face.y + side * 0.02;
      // 精一半身卡面已经核对过头顶位置；如果识别点落在胸口/肩膀导致整体下沉，锚回卡面顶部中央
      if (!isFullBody && cy - side / 2 > spec.top + spec.height * 0.06) {
        cx = spec.left + spec.width / 2;
        side = Math.max(side, spec.width * 0.84);
        cy = spec.top + side * 0.48;
      }
    } else {
      cx = spec.left + spec.width / 2;
      side = spec.width * (isFullBody ? 0.62 : 0.84);
      cy = spec.top + side * 0.48;
    }
  }

  const ao = AVATAR_OVERRIDES[passId];
  if (ao) {
    if (ao.xRatio != null) cx = ao.xRatio * full.width;
    if (ao.yRatio != null) cy = ao.yRatio * full.height;
    if (ao.sizeRatio != null) side = ao.sizeRatio * full.height;
    if (ao.dx) cx += ao.dx * side;
    if (ao.dy) cy += ao.dy * side;
    if (ao.scale) side *= ao.scale;
  }

  side = Math.max(32, Math.min(full.width, full.height, Math.round(side)));
  return {
    left: Math.round(clamp(cx - side / 2, 0, full.width - side)),
    top: Math.round(clamp(cy - side / 2, 0, full.height - side)),
    width: side,
    height: side,
  };
}

/** 算出某张通行证最终会裁到的范围（例外表可逐字段覆盖自动结果） */
async function frameOf(srcPath, variant, passId) {
  const { full, face, box, diag } = await analyze(srcPath, DEBUG.has(passId));
  // 取景互换系列：精一印全身、精二印半身特写；非人形干员没有头可锚，走默认规则
  const seriesId = passId.split('_')[0];
  const swapped =
    SWAP_FRAME.has(seriesId) &&
    (variant === 'elite1' || variant === 'elite2') &&
    !NON_HUMAN.has(operatorOf.get(passId));
  const auto = swapped
    ? variant === 'elite1'
      ? fullBodyFrame(full, box, face)
      : halfBodyFrame(full, box, face)
    : autoFrame(variant, full, box, face, operatorOf.get(passId));
  const o = OVERRIDES[passId];
  let anchorX = o?.xRatio != null ? o.xRatio * full.width : auto.anchorX;
  let top = o?.topRatio != null ? o.topRatio * full.height : auto.top;
  let height = o?.heightRatio != null ? o.heightRatio * full.height : auto.height;
  // 缩放围绕当前窗口中心，等价于「人物在卡片里变大/变小」，不会顺手把构图推走。
  if (o?.heightScale) {
    const center = top + height / 2;
    height *= o.heightScale;
    top = center - height / 2;
  }
  if (o?.headroom) {
    // 「人物往下移」= 头顶多留白、底边不动；纯平移会把脚切掉。
    top -= o.headroom * full.height;
    height += o.headroom * full.height;
  }
  // topDelta/xDelta 以「当前窗口」为基准：窗口下移 20% = 窗口高度的 20%，
  // 精二半身小窗也不会被「原图的 20%」这种巨量位移甩出人物。
  // 方向：窗口下移 = 画面在卡片里向上走（镜头往下）；窗口右移 = 画面向左走。
  if (o?.topDelta) top += o.topDelta * height;
  if (o?.xDelta) anchorX += o.xDelta * height * RATIO;
  const spec = pickWindow(full, { anchorX, top, height }, o?.topRatio != null && o.topRatio < 0);
  const avatarSpec = avatarSpecOf(full, box, face, diag, spec, variant, passId);
  return { full, face, box, spec, avatarSpec, diag, auto };
}

async function crop(srcPath, variant, passId) {
  const { full, face, spec, avatarSpec, diag } = await frameOf(srcPath, variant, passId);
  const o = OVERRIDES[passId];
  const padTop = spec.padTop ?? 0;
  const padBottom = spec.padBottom ?? 0;
  const totalH = spec.height + padTop + padBottom;
  const virtTop = spec.top - padTop;
  REPORT.push({
    passId,
    variant,
    overridden: Boolean(o),
    xRatio: +(face.x / full.width).toFixed(3),
    yRatio: +(face.y / full.height).toFixed(3),
    headRatio: +(face.headH / full.height).toFixed(3),
    // 人物在最终卡片里的相对位置：判「歪/高/低」比看原图比例直接得多
    cardHeadX: +((face.x - spec.left) / spec.width).toFixed(3),
    cardHeadY: +((face.top - virtTop) / totalH).toFixed(3),
    cardHeadH: +(face.headH / totalH).toFixed(3),
    cardBottom: +((spec.top + spec.height) / full.height).toFixed(3),
    ...diag,
  });

  if (DEBUG.has(passId)) {
    console.log(
      `[${passId} ${variant}] 图 ${full.width}x${full.height} ` +
        `头(${Math.round(face.x)},${Math.round(face.y)}) 头高${Math.round(face.headH)} ` +
        `x占比${(face.x / full.width).toFixed(2)} y占比${(face.y / full.height).toFixed(2)} ` +
        `头顶${Math.round(face.top)} 脚底${Math.round(face.bottom)} -> 窗 ${spec.left},${spec.top} ${spec.width}x${spec.height}${padTop ? ` +padTop=${padTop}` : ''}`,
    );
  }

  if (!AVATARS_ONLY) {
    for (const size of SIZES) {
      let pipe = sharp(srcPath).extract({
        left: spec.left,
        top: spec.top,
        width: spec.width,
        height: spec.height,
      });
      if (padTop > 0 || padBottom > 0) {
        pipe = pipe.ensureAlpha().extend({
          top: padTop,
          bottom: padBottom,
          left: 0,
          right: 0,
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        });
      }
      await pipe
        // 取整后比例可能差一两像素，用 cover 补齐，不会拉伸变形
        .resize({ width: size.width, height: size.height, fit: 'cover', position: 'north' })
        .webp({ quality: size.dir === ART ? 72 : 80, effort: 6 })
        .toFile(join(size.dir, `${passId}.webp`));
    }
  }
  if (!CARDS_ONLY && (!AVATARS_ONLY || variant === 'elite1' || !elite1Operators.has(operatorOf.get(passId)))) {
    await sharp(srcPath)
      .extract(avatarSpec)
      .resize({ width: AVATAR_SIZE, height: AVATAR_SIZE, fit: 'cover', position: 'centre' })
      .webp({ quality: 80, effort: 6 })
      .toFile(join(AVATAR, `${passId}.webp`));
  }
}

const DEBUG = new Set(
  (process.argv.find((a) => a.startsWith('--debug='))?.split('=')[1] ?? '').split(',').filter(Boolean),
);

/** --inspect=id1,id2 或 --inspect=all：只输出「原图+当前裁切框」对照图，不写 webp */
const INSPECT = (process.argv.find((a) => a.startsWith('--inspect='))?.split('=')[1] ?? '')
  .split(',')
  .filter(Boolean);

const REPORT = [];
async function writeInspect(outPath, list) {
  // --cell=1000 出单张大图：小人物/复杂构图在 470px 三联格里根本看不清头在哪
  const CELL = Number(process.argv.find((a) => a.startsWith('--cell='))?.split('=')[1] ?? 470);
  const LABEL = 30;
  const COLS = CELL > 600 ? 1 : Math.min(3, Math.max(1, list.length));
  const rows = Math.ceil(list.length / COLS);
  const comps = [];
  for (const [i, id] of list.entries()) {
    const file = `${id}.png`;
    if (!pngs.includes(file)) continue;
    const { full, face, spec } = await frameOf(join(SRC, file), variantOf.get(id), id);
    // 底图按 fit:inside 缩放进 CELL 正方形，叠加层必须用同一个缩放比例和居中偏移，
    // 否则长宽比不为 1 的原图上红框会整体放大/偏移，判读出来的锚点是错的。
    const s2 = Math.min(CELL / full.width, CELL / full.height);
    const offX = (CELL - full.width * s2) / 2;
    const offY = (CELL - full.height * s2) / 2;
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const x = col * (CELL + 8);
    const y = row * (CELL + LABEL + 8);
    comps.push({
      input: await sharp(join(SRC, file)).resize({ width: CELL, height: CELL, fit: 'inside', background: { r: 12, g: 15, b: 20, alpha: 1 } }).flatten().png().toBuffer(),
      left: x,
      top: y,
    });
    const cx = ((spec.left + spec.width / 2) / full.width).toFixed(2);
    const tp = (spec.top / full.height).toFixed(2);
    const hh = (spec.height / full.height).toFixed(2);
    const grid = [];
    for (let g = 1; g < 10; g++) {
      const gx = offX + full.width * s2 * (g / 10);
      const gy = offY + full.height * s2 * (g / 10);
      grid.push(
        `<line x1="${gx.toFixed(1)}" y1="${offY.toFixed(1)}" x2="${gx.toFixed(1)}" y2="${(offY + full.height * s2).toFixed(1)}" stroke="#5d7794" stroke-width="0.6" opacity="0.55"/>`,
        `<line x1="${offX.toFixed(1)}" y1="${gy.toFixed(1)}" x2="${(offX + full.width * s2).toFixed(1)}" y2="${gy.toFixed(1)}" stroke="#5d7794" stroke-width="0.6" opacity="0.55"/>`,
      );
      if (g % 2 === 0) {
        grid.push(
          `<text x="${(gx + 2).toFixed(1)}" y="${(offY + 12).toFixed(1)}" fill="#ffe600" font-size="11" font-family="monospace">x${g}</text>`,
          `<text x="${(offX + 2).toFixed(1)}" y="${(gy - 2).toFixed(1)}" fill="#ffe600" font-size="11" font-family="monospace">y${g}</text>`,
        );
      }
    }
    comps.push({
      input: Buffer.from(
        `<svg width="${CELL}" height="${CELL + LABEL}">` +
        grid.join('') +
        `<rect x="${(offX).toFixed(1)}" y="${(offY).toFixed(1)}" width="${(full.width * s2).toFixed(1)}" height="${(full.height * s2).toFixed(1)}" fill="none" stroke="#39506e" stroke-width="1"/>` +
        `<rect x="${(spec.left * s2 + offX).toFixed(1)}" y="${(spec.top * s2 + offY).toFixed(1)}" width="${(spec.width * s2).toFixed(1)}" height="${(spec.height * s2).toFixed(1)}" fill="none" stroke="#ff2d55" stroke-width="2.5"/>` +
        `<line x1="${((spec.left + spec.width / 2) * s2 + offX).toFixed(1)}" y1="0" x2="${((spec.left + spec.width / 2) * s2 + offX).toFixed(1)}" y2="${CELL}" stroke="#ffe600" stroke-width="1" stroke-dasharray="5 5"/>` +
        `<circle cx="${(face.x * s2 + offX).toFixed(1)}" cy="${(face.y * s2 + offY).toFixed(1)}" r="5" fill="none" stroke="#00e676" stroke-width="2"/>` +
        `<rect x="0" y="${CELL}" width="${CELL}" height="${LABEL}" fill="#0c0f14"/>` +
        `<text x="3" y="${CELL + 12}" fill="#fff" font-size="13" font-family="monospace">${id} ${operatorOf.get(id) ?? ''} ${full.width}x${full.height} x=${cx} top=${tp} h=${hh}</text>` +
        `<text x="3" y="${CELL + 26}" fill="#9fb0c8" font-size="12" font-family="monospace">绿圈=识别到的脸 红框=当前裁切 黄线=卡片中轴</text>` +
        `</svg>`,
      ),
      left: x,
      top: y,
    });
  }
  await sharp({ create: { width: COLS * (CELL + 8), height: rows * (CELL + LABEL + 8), channels: 3, background: '#0c0f14' } })
    .composite(comps)
    .png()
    .toFile(outPath);
  console.log(`对照图：${outPath}（${list.length} 张）`);
}

let only = process.argv.find((a) => a.startsWith('--only='))?.split('=')[1]?.split(',');
const onlyFile = process.argv.find((a) => a.startsWith('--only-file='))?.slice('--only-file='.length);
if (onlyFile) {
  const raw = await readFile(onlyFile, 'utf8');
  only = JSON.parse(raw);
}
const onlyMissing = process.argv.includes('--missing');
const REPORT_ONLY = process.argv.includes('--report-only');
const AVATARS_ONLY = process.argv.includes('--avatars-only');
const CARDS_ONLY = process.argv.includes('--cards-only');
const DUMP_SPECS = process.argv.find((a) => a.startsWith('--dump-specs='))?.slice('--dump-specs='.length);
const INSPECT_OUT = process.argv.find((a) => a.startsWith('--inspect-out='))?.slice('--inspect-out='.length);
const SPECS_DUMP = {};

const OVERRIDES_PATH = join(ROOT, 'scripts', 'crop-overrides.json');
let OVERRIDES = {};
try {
  OVERRIDES = JSON.parse(await readFile(OVERRIDES_PATH, 'utf8'));
  console.log(`例外表：${Object.keys(OVERRIDES).length} 条人工锚点`);
} catch {
  console.log('例外表：scripts/crop-overrides.json 不存在，全部走自动识别');
}

const AVATAR_OVERRIDES_PATH = join(ROOT, 'scripts', 'avatar-overrides.json');
let AVATAR_OVERRIDES = {};
try {
  AVATAR_OVERRIDES = JSON.parse(await readFile(AVATAR_OVERRIDES_PATH, 'utf8'));
  const count = Object.keys(AVATAR_OVERRIDES).filter((k) => !k.startsWith('_')).length;
  console.log(`头像例外表：${count} 条人工锚点`);
} catch {
  /* 可选文件，不存在则全部走自动头像裁切 */
}

const { tasks } = JSON.parse(await readFile(join(SRC, 'resolved.json'), 'utf8'));
const fileId = (task) => (task.file ?? `${task.passId}.png`).replace(/\.png$/, '');
const variantOf = new Map(tasks.map((t) => [fileId(t), t.variant]));
const operatorOf = new Map(tasks.map((t) => [fileId(t), t.operator]));
const elite1Operators = new Set(tasks.filter((t) => t.variant === 'elite1').map((t) => t.operator));

await mkdir(THUMB, { recursive: true });
await mkdir(ART, { recursive: true });
await mkdir(AVATAR, { recursive: true });

const pngs = (await readdir(SRC))
  .filter((f) => f.endsWith('.png'))
  .filter((f) => !only || only.includes(f.replace(/\.png$/, '')));

  if (INSPECT.length) {
    const outPath = INSPECT_OUT || join(tmpdir(), 'inspect.png');
    await writeInspect(outPath, INSPECT[0] === 'all' ? pngs.map((f) => f.replace(/\.png$/, '')) : INSPECT);
    process.exit(0);
  }

let done = 0;
let skipped = 0;
const failed = [];
let cursor = 0;

async function processFile(file) {
  const passId = file.replace(/\.png$/, '');
  const variant = variantOf.get(passId);
  if (!variant) {
    skipped += 1;
    return;
  }
  if (AVATARS_ONLY && variant !== 'elite1' && elite1Operators.has(operatorOf.get(passId))) {
    skipped += 1;
    return;
  }
  if (
    onlyMissing &&
    (AVATARS_ONLY
      ? await exists(join(AVATAR, `${passId}.webp`))
      : CARDS_ONLY
        ? (await exists(join(THUMB, `${passId}.webp`))) && (await exists(join(ART, `${passId}.webp`)))
        : (await exists(join(THUMB, `${passId}.webp`))) &&
          (await exists(join(ART, `${passId}.webp`))) &&
          (await exists(join(AVATAR, `${passId}.webp`))))
  ) {
    skipped += 1;
    return;
  }
  try {
    if (DUMP_SPECS) {
      const { full, spec, avatarSpec, diag } = await frameOf(join(SRC, file), variant, passId);
      SPECS_DUMP[passId] = {
        variant,
        operator: operatorOf.get(passId),
        full,
        spec,
        avatarSpec,
        overridden: Boolean(OVERRIDES[passId]),
        faceFound: diag.faceFound,
      };
    } else if (REPORT_ONLY) {
      const { full, face, spec, diag } = await frameOf(join(SRC, file), variant, passId);
      REPORT.push({
        passId,
        variant,
        overridden: Boolean(OVERRIDES[passId]),
        xRatio: +(face.x / full.width).toFixed(3),
        yRatio: +(face.y / full.height).toFixed(3),
        headRatio: +(face.headH / full.height).toFixed(3),
        cardHeadX: +((face.x - spec.left) / spec.width).toFixed(3),
        cardHeadY: +((face.top - spec.top) / spec.height).toFixed(3),
        cardHeadH: +(face.headH / spec.height).toFixed(3),
        cardBottom: +((spec.top + spec.height) / full.height).toFixed(3),
        ...diag,
      });
    } else {
      await crop(join(SRC, file), variant, passId);
    }
    done += 1;
    if (done % 100 === 0) console.log(`  已处理 ${done}/${pngs.length}`);
  } catch (error) {
    failed.push(`${file} -> ${error.message}`);
  }
}

await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    while (cursor < pngs.length) {
      const file = pngs[cursor];
      cursor += 1;
      await processFile(file);
    }
  }),
);

if (DUMP_SPECS) {
  await mkdir(dirname(DUMP_SPECS), { recursive: true });
  await writeFile(DUMP_SPECS, JSON.stringify(SPECS_DUMP, null, 2));
  console.log(`已导出 ${Object.keys(SPECS_DUMP).length} 条裁切参数 -> ${DUMP_SPECS}`);
  process.exit(0);
}

if (REPORT.length && !AVATARS_ONLY && !only) {
  await writeFile(join(SRC, 'crop-report.json'), JSON.stringify(REPORT, null, 2));
  const suspects = REPORT.filter((r) => !r.overridden && (!r.faceFound || r.axisPrior < 0.5));
  console.log(`识别报告：${REPORT.length} 条，可疑 ${suspects.length} 条 -> assets-src/passes/crop-report.json`);
}

console.log(`\n生成 ${done} 组（${AVATARS_ONLY ? '正方形头像' : CARDS_ONLY ? '22:45 竖版卡面' : '22:45 竖版 + 正方形头像'}），跳过 ${skipped} 组，失败 ${failed.length} 个。`);
console.log('输出：public/assets/passes/thumbs（列表）、/art（详情）与 /avatars（干员头像）');
if (failed.length) for (const line of failed.slice(0, 20)) console.log('  - ' + line);
