# 啵柿的罗德岛人事部

《明日方舟》通行认证（通行证）离线收藏管理工具，支持 Web 端与 Android（Capacitor）本地运行。

> **纯离线 · 零网络权限 · 永久免费 · 无账号无广告**
> Android 端不申请 `INTERNET` 权限，所有收藏进度、备注、自定义痛板与用户自选图片仅保存在设备本地私有存储中。

---

## 主要功能

- **完整图鉴目录**：按常规期数（系列）、干员、正方形头像平铺、款式平铺 4 种视图浏览与记录收集状态，支持多维度排序与筛选。
- **精细立绘与头像裁切**：内置 `22:45` 竖版通行证比例裁切与 `200×200` 居中正方形干员头像裁切参数（[scripts/crop-overrides.json](scripts/crop-overrides.json)、[scripts/avatar-overrides.json](scripts/avatar-overrides.json)），并支持详情页点击放大与双指/缩放查看。
- **自定义痛板（陈列页）**：自由创建多页痛板、调整行列网格、勾选已收集通行证或自定义周边物品进行排布。
- **多套视觉主题**：内置深色、浅色、罗德岛、整合、界园、莱茵与跟随系统主题。
- **本地备份与迁移**：支持导出 / 导入含用户自定义图片的 JSON 完整快照，方便换机或长期留存。
- **双构建版本**：
  - `full`（有图版）：内置压缩裁切后的通行证缩略图、详情图与干员头像。
  - `lite`（无图版）：仅内置图鉴文字目录，不随包附带任何图片素材，可由用户自行从相册配图。

---

## 技术栈

- **前端**：React 18 + TypeScript + Vite 5 + Tailwind CSS + Zustand + React Router 6
- **移动端容器**：Capacitor 6（`@capacitor/android`、`@capacitor/app`、`@capacitor/filesystem`、`@capacitor/share`）
- **测试与校验**：Vitest + ESLint 9 + TypeScript `tsc --noEmit`
- **素材处理脚本**：Node.js + `sharp`

---

## 本地开发与构建

环境要求：**Node.js `>= 22.18`**、**pnpm**。

```bash
# 安装依赖
pnpm install

# 启动开发服务器
pnpm dev

# 类型检查 / 代码规范 / 单元测试
pnpm typecheck
pnpm lint
pnpm test

# 构建 Web 产物（有图版 / 无图版）
pnpm build:full
pnpm build:lite
```

### Android APK 打包

需要本机安装 **JDK 17+** 与 **Android SDK**。

1. 复制签名模板并填入你自己的密钥信息（`android/keystore.properties` 与 `*.keystore` 均已加入 `.gitignore`，不会进入版本库）：
   ```bash
   cp android/keystore.properties.example android/keystore.properties
   ```
2. 执行构建命令（成品将输出到 `release-apk/`）：
   ```bash
   # 完整版 Release APK
   pnpm apk:full

   # 无图版 Release APK
   pnpm apk:lite

   # 仅本地自测 Debug APK（先执行 pnpm sync:android 或 pnpm sync:android:lite）
   pnpm apk
   ```

> 提示：`scripts/patch-android-gradle.mjs` 默认会为国内网络环境配置 Gradle 与 Maven 镜像；如在海外环境或 CI 中构建，可设置环境变量 `NO_CN_MIRROR=1` 跳过镜像替换。

### 素材处理脚本（可选）

原始高分辨率 PNG 放在本地 `assets-src/passes/`（不随仓库提交）。如需从头重新拉取并裁切：

```bash
# 1. 从社区 Wiki 解析与下载原图（默认单线程 + 400ms 礼貌间隔，请勿调小间隔压垮社区站点）
node scripts/fetch-art.mjs resolve
node scripts/fetch-art.mjs download

# 2. 按人工核对锚点生成 22:45 竖版图与正方形头像
pnpm thumbs

# 仅重新生成竖版卡面（不覆盖已调好的正方形头像）
node scripts/build-thumbs.mjs --cards-only

# 仅重新生成正方形头像
node scripts/build-thumbs.mjs --avatars-only
```

---

## 开源许可与版权声明

- **源代码许可证**：本项目原创源代码采用 [GNU General Public License v3.0 (GPL-3.0)](LICENSE) 协议开源。基于本项目代码修改或再分发时，请遵守 GPL-3.0 条款，保持同样开源并保留原作者署名与许可声明。
- **第三方素材版权**：《明日方舟 / Arknights》及各联动作品的相关角色名称、立绘、形象与商标版权均归**上海鹰角网络科技有限公司（Hypergryph）**及各对应版权方所有。开源许可证**仅适用于本仓库原创源代码**，不涵盖上述任何官方或联动素材。
- **非盈利声明与下架通道**：本项目为粉丝个人开发的非盈利同人收藏工具，与官方无任何关联。若版权方认为本仓库或分发包中任何内容侵犯了您的合法权益，请通过本仓库 **GitHub Issues**（`https://github.com/gunan-code/rhodes-island-hr-passes/issues`）或应用内作者主页联系，核实后将第一时间删除相关内容。
