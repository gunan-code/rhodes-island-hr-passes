import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { ThemeMode, ViewMode } from '@/types';
import { useStore } from '@/store/useStore';
import { useRows } from '@/hooks/useRows';
import { overall } from '@/lib/stats';
import { FLAVOR, IS_LITE } from '@/lib/flavor';
import { copyText } from '@/lib/clipboard';
import { readAgreement } from '@/lib/agreementStore';
import {
  APP_NAME,
  APP_VERSION,
  AUTHOR,
  AUTHOR_LINKS,
  AUTHOR_TITLE,
  COPYRIGHT_LINE,
  GITHUB_ISSUES_URL,
} from '@/data/about';
import { AGREEMENT_EFFECTIVE, AGREEMENT_TITLE, AGREEMENT_VERSION } from '@/data/agreement';
import { AgreementText } from '@/components/AgreementText';
import { Chip, SectionHeader, Sheet, cx } from '@/components/ui';
import {
  IconChevronRight,
  IconCopy,
  IconDoc,
  IconDownload,
  IconExternal,
  IconTrash,
  IconUpload,
} from '@/components/icons';

const THEMES: { key: ThemeMode; label: string; swatch: string }[] = [
  { key: 'dark', label: '深色', swatch: '#F7D51D' },
  { key: 'abyss', label: '罗德岛', swatch: '#4FD1E8' },
  { key: 'reunion', label: '整合', swatch: '#EB693C' },
  { key: 'light', label: '浅色', swatch: '#1550A0' },
  { key: 'jieyuan', label: '界园', swatch: 'linear-gradient(135deg,#EE98B2 0 50%,#8DCBC0 50% 100%)' },
  { key: 'rhine', label: '莱茵', swatch: 'linear-gradient(135deg,#9ABA24 0 50%,#F0F5E2 50% 100%)' },
  { key: 'system', label: '跟随系统', swatch: 'linear-gradient(135deg,#F7D51D 0 50%,#DDE0E4 50% 100%)' },
];

const VIEWS: { key: ViewMode; label: string }[] = [
  { key: 'series', label: '按系列' },
  { key: 'operator', label: '按干员' },
  { key: 'avatar', label: '按头像平铺' },
  { key: 'variant', label: '按款式平铺' },
];

// 原生端交给 Capacitor 的 launchIntent 调起系统浏览器；
// 网页端才需要 target=_blank，否则会把应用页面替换掉。
const isNative = Capacitor.isNativePlatform();

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-linesoft py-2.5 last:border-b-0">
      <span className="text-[13px] text-muted">{label}</span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function BlockTitle({ zh, en }: { zh: string; en: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <p className="text-[13px] font-semibold">{zh}</p>
      <p className="ak-label">{en}</p>
    </div>
  );
}

export default function Settings() {
  const rows = useRows();
  const catalog = useStore((s) => s.catalog);
  const catalogSource = useStore((s) => s.catalogSource);
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const setView = useStore((s) => s.setView);
  const view = settings.defaultView;
  const importSnapshot = useStore((s) => s.importSnapshot);
  const exportSnapshot = useStore((s) => s.exportSnapshot);
  const resetProgress = useStore((s) => s.resetProgress);
  const resetAll = useStore((s) => s.resetAll);

  const fileRef = useRef<HTMLInputElement>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [exported, setExported] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [copyMsg, setCopyMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirming, setConfirming] = useState<'progress' | 'all' | null>(null);
  const [agreementOpen, setAgreementOpen] = useState(false);
  const progress = overall(rows);
  const agreement = readAgreement();

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  const flashCopy = useCallback((ok: boolean, message: string) => {
    setCopyMsg({ ok, message });
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopyMsg(null), 2600);
  }, []);

  const handleCopy = useCallback(async (value: string, label: string) => {
    const ok = await copyText(value);
    flashCopy(ok, ok ? `${label}已复制到剪贴板` : `复制失败，请长按${label}手动复制`);
  }, [flashCopy]);

  const runBackup = useCallback(async (action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFeedback(null);
    setExported('');
    try {
      await action();
    } catch (error) {
      setFeedback({ ok: false, message: error instanceof Error ? error.message : '备份操作失败，请重试。' });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  const applyImport = useCallback(async (raw: string) => {
    const result = await importSnapshot(raw);
    setFeedback(result);
    if (result.ok) setText('');
  }, [importSnapshot]);

  const onFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    await runBackup(async () => { await applyImport(await file.text()); });
  }, [applyImport, runBackup]);

  /**
   * 安卓 WebView 没有注册 DownloadListener，blob 下载会静默失败。
   * 原生端改成：写缓存文件 -> 调系统分享面板（可存到「文件」/网盘/发给自己的账号），
   * Filesystem 与 Share 都不需要网络或存储权限，「不申请任何权限」的协议承诺不变。
   * 分享被取消或不可用时退回文本框 + 复制全文。
   */
  const download = useCallback(async () => runBackup(async () => {
    const json = await exportSnapshot();
    const filename = `arknights-pass-${new Date().toISOString().slice(0, 10)}.json`;
    if (!isNative) {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      setExported(json);
      setFeedback({ ok: true, message: '已导出（含用户上传图片与进度，不含内置官方图片文件）。' });
      return;
    }
    const cacheName = 'arknights-pass-backup.json';
    try {
      const written = await Filesystem.writeFile({
        path: cacheName,
        data: json,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      await Share.share({
        title: '导出收集备份',
        text: '收集进度备份（含用户上传图片与进度，不含内置官方图片文件）',
        url: written.uri,
        dialogTitle: '保存或发送备份 JSON',
      });
      setFeedback({
        ok: true,
        message: '已调起系统分享面板：选「保存到设备」或发给自己的账号即完成备份。',
      });
    } catch {
      setExported(json);
      setFeedback({
        ok: true,
        message: '分享面板未调出（或已取消），备份内容已放在下方文本框，点「复制全文」手动保存。',
      });
    }
  }), [exportSnapshot, runBackup]);

  const generateJson = useCallback(async () => runBackup(async () => {
    setExported(await exportSnapshot());
    setFeedback({ ok: true, message: 'JSON 已生成，含用户上传图片与进度；请复制并保存。不含内置官方图片文件。' });
  }), [exportSnapshot, runBackup]);

  const confirmAction = useCallback(() => {
    if (busyRef.current) return;
    if (confirming === 'progress') resetProgress();
    if (confirming === 'all') resetAll();
    setFeedback({
      ok: true,
      message: confirming === 'progress' ? '收集进度已清空。' : '已恢复为内置目录。',
    });
    setConfirming(null);
  }, [confirming, resetProgress, resetAll]);
  const openAgreement = useCallback(() => setAgreementOpen(true), []);
  const closeAgreement = useCallback(() => setAgreementOpen(false), []);

  const stats = [
    { zh: '系列', en: 'SERIES', v: `${catalog.series.length}` },
    { zh: '干员', en: 'OPERATOR', v: `${catalog.operators.length}` },
    { zh: '通行证', en: 'PASSES', v: `${catalog.passes.length}` },
    { zh: '已收集', en: 'OWNED', v: `${progress.owned}` },
    { zh: '完成度', en: 'PROGRESS', v: `${progress.percent}%` },
    { zh: '期数待核实', en: 'UNVERIFIED', v: `${rows.filter((r) => !r.pass.seriesId).length}` },
  ];

  return (
    <div className="space-y-4">
      <SectionHeader title="设置" en="SYSTEM" hint="数据只保存在这台设备上，刷新不会丢" />

      <section className="panel p-3">
        <BlockTitle zh="当前数据" en="LOCAL DATA" />
        <p className="mt-1 text-[11px] text-muted">
          目录来源：{catalogSource === 'demo' ? '内置目录' : '已导入'}
        </p>
        {IS_LITE && (
          <p className="mt-1 text-[11px] text-muted">
            无图版：不内置素材，点开任意通行证详情可以上传自己的卡面图片。
          </p>
        )}
        <div className="mt-2 grid grid-cols-3 gap-px bg-line sm:grid-cols-6">
          {stats.map((item) => (
            <div key={item.en} className="bg-card px-2 py-2">
              <p className="ak-label truncate !tracking-wide">{item.en}</p>
              <p className="ak-num mt-0.5 text-[15px] font-semibold">{item.v}</p>
              <p className="mt-0.5 truncate text-[10px] text-muted">{item.zh}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="panel px-3 py-2">
        <div className="py-1.5">
          <BlockTitle zh="外观与默认值" en="PREFERENCES" />
        </div>
        <Row label="主题">
          {THEMES.map((t) => (
            <Chip
              key={t.key}
              active={settings.theme === t.key}
              onClick={() => patchSettings({ theme: t.key })}
            >
              <i
                aria-hidden
                className="h-2 w-2 shrink-0 rounded-full border border-black/20"
                style={{ background: t.swatch }}
              />
              {t.label}
            </Chip>
          ))}
        </Row>
        <Row label="图鉴默认视图">
          {VIEWS.map((v) => (
            <Chip key={v.key} active={view === v.key} onClick={() => setView(v.key)}>
              {v.label}
            </Chip>
          ))}
        </Row>
        <Row label="精简模式（隐藏职业 / 阵营，以及详情里的素材路径与归属设置）">
          <Chip active={!settings.hideMeta} onClick={() => patchSettings({ hideMeta: false })}>
            完整
          </Chip>
          <Chip active={settings.hideMeta} onClick={() => patchSettings({ hideMeta: true })}>
            精简
          </Chip>
        </Row>
      </section>

      {/* ── 关于作者 ─────────────────────────────── */}
      <section className="panel p-3">
        <BlockTitle zh="关于作者" en="AUTHOR" />
        <div className="mt-2.5 flex items-center gap-3 border border-line bg-surface2 px-3 py-2.5">
          <span className="relative flex h-12 w-12 shrink-0 items-center justify-center border border-accent/55 bg-accent/10">
            <span aria-hidden className="ak-hazard absolute right-0 top-0 h-2 w-2 opacity-70" />
            <span className="text-lg font-semibold text-accent">{AUTHOR.slice(0, 1)}</span>
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <p className="truncate text-[15px] font-semibold tracking-wide">{AUTHOR}</p>
              <p className="ak-label shrink-0">AUTHOR</p>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-muted">{AUTHOR_TITLE}</p>
          </div>
        </div>

        <div className="mt-2">
          {AUTHOR_LINKS.map((link) => (
            <a
              key={link.en}
              href={link.href}
              target={isNative ? undefined : '_blank'}
              rel="noreferrer noopener"
              className="flex items-center gap-3 border-b border-linesoft py-2.5 transition-colors active:bg-surface2"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center border border-line bg-surface2 text-[13px] font-semibold text-accent">
                {link.mono}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="truncate text-[13px] font-medium">{link.label}主页</span>
                  <span className="ak-label shrink-0">{link.en}</span>
                </span>
              </span>
              <IconExternal className="shrink-0 text-muted" width={16} height={16} />
            </a>
          ))}

          {/* 问题反馈：引导至 GitHub Issues（未填仓库地址时展示友好提示） */}
          <div className="flex items-center gap-3 py-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center border border-line bg-surface2 text-[12px] font-semibold text-muted">
              GH
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-baseline gap-2">
                <span className="truncate text-[13px] font-medium">问题反馈</span>
                <span className="ak-label shrink-0">GITHUB ISSUES</span>
              </p>
              <p className="mt-0.5 truncate text-[11px] text-muted">
                {GITHUB_ISSUES_URL || '请前往 GitHub 开源仓库 Issues 或上方作者主页反馈'}
              </p>
            </div>
            {GITHUB_ISSUES_URL && (
              <>
                <button
                  type="button"
                  onClick={() => void handleCopy(GITHUB_ISSUES_URL, '反馈链接')}
                  className="btn btn-ghost shrink-0 !px-2 !py-1.5 text-muted"
                  aria-label="复制反馈链接"
                >
                  <IconCopy width={15} height={15} />
                </button>
                <a
                  href={GITHUB_ISSUES_URL}
                  target={isNative ? undefined : '_blank'}
                  rel="noreferrer noopener"
                  className="btn btn-primary shrink-0 !px-2.5 !py-1.5 text-xs"
                >
                  前往
                </a>
              </>
            )}
          </div>
        </div>

        {copyMsg && (
          <p
            className={cx(
              'mt-1 border-l-2 px-2 py-1.5 text-[11px]',
              copyMsg.ok
                ? 'border-jade bg-jade/10 text-jade'
                : 'border-danger bg-danger/10 text-danger',
            )}
          >
            {copyMsg.message}
          </p>
        )}
      </section>

      {/* ── 法律与协议 ───────────────────────────── */}
      <section className="panel p-3">
        <BlockTitle zh="法律与协议" en="LEGAL" />
        <button
          type="button"
          onClick={openAgreement}
          className="mt-2 flex w-full items-center gap-3 border border-line bg-surface2 px-3 py-2.5 text-left transition-colors active:bg-cardhi"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center border border-line bg-card text-accent">
            <IconDoc width={16} height={16} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">{AGREEMENT_TITLE}</span>
            <span className="ak-label mt-0.5 block truncate">USER AGREEMENT · V{AGREEMENT_VERSION}</span>
          </span>
          <IconChevronRight className="shrink-0 text-muted" width={16} height={16} />
        </button>
        <p className="mt-2 text-[11px] leading-5 text-muted">
          {agreement
            ? `您已于 ${new Date(agreement.at).toLocaleString('zh-CN')} 同意版本 ${agreement.version} 的协议。生效日期 ${AGREEMENT_EFFECTIVE}。`
            : `当前协议版本 ${AGREEMENT_VERSION}，生效日期 ${AGREEMENT_EFFECTIVE}。`}
        </p>
      </section>

      {/* ── 导入 / 导出 ──────────────────────────── */}
      <section className="panel p-3">
        <BlockTitle zh="导入 / 导出" en="BACKUP" />
        <p className="mt-1 text-[11px] leading-5 text-muted">
          备份含用户上传图片、进度与自定义页；内置官方图只保留路径，不嵌入图片文件。
          旧的仅路径备份需在仍有原图的原设备重新导出，不能直接换机恢复图片。
        </p>
        <input
          ref={fileRef}
          disabled={busy}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => fileRef.current?.click()}>
            <IconUpload width={16} height={16} />
            选择 JSON 文件
          </button>
          <button type="button" className="btn-primary" disabled={busy} onClick={download}>
            <IconDownload width={16} height={16} />
            导出 JSON
          </button>
          <button type="button" className="btn-ghost" disabled={busy} onClick={generateJson}>
            生成 JSON 文本
          </button>
        </div>
        {busy && <p role="status" className="mt-2 text-xs text-muted">正在处理备份与图片，请稍候…</p>}
        <textarea
          className="field ak-num mt-2 min-h-[84px] !text-[11px]"
          placeholder="也可以把 JSON 粘贴到这里，再点「从文本导入」"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="button"
          className="btn-ghost mt-2 w-full"
          disabled={busy || !text.trim()}
          onClick={() => void runBackup(() => applyImport(text))}
        >
          从文本导入
        </button>

        {exported && (
          <div className="mt-3 border-t border-linesoft pt-3">
            <div className="flex items-center justify-between gap-2">
              <p className="ak-label">EXPORT PREVIEW</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn-ghost !px-2.5 !py-1 text-xs"
                  onClick={() => void handleCopy(exported, '备份内容')}
                >
                  <IconCopy width={14} height={14} />
                  复制全文
                </button>
                <button
                  type="button"
                  className="btn-ghost !px-2.5 !py-1 text-xs"
                  onClick={() => setExported('')}
                >
                  收起
                </button>
              </div>
            </div>
            <textarea
              readOnly
              className="field ak-num mt-2 min-h-[120px] !text-[11px]"
              value={exported}
              onFocus={(e) => e.target.select()}
            />
          </div>
        )}

        {feedback && (
          <p
            role="status"
            aria-live="polite"
            className={cx(
              'mt-2 border-l-2 px-3 py-2 text-[11px] leading-5',
              feedback.ok
                ? 'border-jade bg-jade/10 text-jade'
                : 'border-danger bg-danger/10 text-danger',
            )}
          >
            {feedback.message}
          </p>
        )}
      </section>

      {/* ── 危险操作 ─────────────────────────────── */}
      <section className="panel p-3">
        <div className="flex items-baseline gap-2">
          <p className="text-[13px] font-semibold text-danger">危险操作</p>
          <p className="ak-label !text-danger/70">DANGER ZONE</p>
        </div>
        <span aria-hidden className="ak-hazard mt-1.5 block h-[3px] w-full opacity-30" />
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button
            type="button"
            className={cx('btn', confirming === 'progress' ? 'btn-danger' : 'btn-ghost')}
            onClick={() => setConfirming(confirming === 'progress' ? null : 'progress')}
          >
            <IconTrash width={16} height={16} />
            {confirming === 'progress' ? '取消清空' : '清空收集进度'}
          </button>
          <button
            type="button"
            className={cx('btn', confirming === 'all' ? 'btn-danger' : 'btn-ghost')}
            onClick={() => setConfirming(confirming === 'all' ? null : 'all')}
          >
            <IconTrash width={16} height={16} />
            {confirming === 'all' ? '取消重置' : '重置为内置目录'}
          </button>
        </div>
        {confirming && (
          <div className="mt-3 space-y-2">
            {confirming === 'all' && (
              <p className="text-[11px] text-muted">自定义页与自定义物品不受影响。</p>
            )}
            <div className="flex items-center gap-2">
              <button type="button" className="btn-primary" disabled={busy} onClick={confirmAction}>
                确认执行
              </button>
              <button type="button" className="btn-ghost" onClick={() => setConfirming(null)}>
                取消
              </button>
            </div>
          </div>
        )}
        <p className="mt-2 text-[11px] leading-5 text-muted">
          「清空收集进度」会删掉全部收集 / 收藏 / 备注；「重置为内置目录」还会丢弃导入的目录与修正记录。两者都不可撤销。
        </p>
      </section>

      {/* ── 关于本应用 ───────────────────────────── */}
      <section className="panel p-3">
        <BlockTitle zh="关于本应用" en="ABOUT" />
        <div className="mt-2 grid grid-cols-3 gap-px bg-line">
          {[
            { en: 'NAME', v: APP_NAME },
            { en: 'VERSION', v: `v${APP_VERSION} · ${FLAVOR.toUpperCase()}` },
            { en: 'AUTHOR', v: AUTHOR },
          ].map((item) => (
            <div key={item.en} className="bg-card px-2 py-2">
              <p className="ak-label truncate !tracking-wide">{item.en}</p>
              <p className="mt-0.5 truncate text-[12px] font-medium">{item.v}</p>
            </div>
          ))}
        </div>
        <p className="mt-2.5 text-[11px] leading-5 text-muted">{COPYRIGHT_LINE}</p>
      </section>

      <Sheet
        open={agreementOpen}
        title={AGREEMENT_TITLE}
        en={`USER AGREEMENT · V${AGREEMENT_VERSION}`}
        onClose={closeAgreement}
      >
        <AgreementText />
      </Sheet>
    </div>
  );
}
