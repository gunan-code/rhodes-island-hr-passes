import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UNKNOWN_SERIES_ID, type Series } from '@/types';
import { useStore } from '@/store/useStore';
import type { Row } from '@/lib/stats';
import { copiesOf, effectiveImage, EMPTY_STATUS } from '@/lib/stats';
import { CAN_EDIT_DATA, IS_LITE } from '@/lib/flavor';
import { deleteUserArt, pickAndStoreImage } from '@/lib/userImage';
import { badgeStyle } from '@/lib/badge';
import { listSources } from '@/lib/art';
import { useArtImage } from '@/hooks/useArtImage';
import { Stars } from './PassCard';
import { ArtViewer } from './ArtViewer';
import { cx, Sheet } from './ui';
import { IconCheck, IconChevronRight, IconHeart, IconUpload } from './icons';

export function PassSheet({ row, onClose }: { row: Row | null; onClose: () => void }) {
  return row ? <PassSheetBody key={row.pass.id} row={row} onClose={onClose} /> : null;
}

function PassSheetBody({ row, onClose }: { row: Row; onClose: () => void }) {
  const navigate = useNavigate();
  const seriesList = useStore((s) => s.catalog.series);
  const setCount = useStore((s) => s.setCount);
  const bumpCount = useStore((s) => s.bumpCount);
  const toggleFavorite = useStore((s) => s.toggleFavorite);
  const setNote = useStore((s) => s.setNote);
  const setImage = useStore((s) => s.setImage);
  const setSeriesOwner = useStore((s) => s.setSeriesOwner);
  const setVariant = useStore((s) => s.setVariant);
  const hideMeta = useStore((s) => s.settings.hideMeta);

  const passId = row.pass.id;
  // row 是打开弹窗时的快照，这里订阅最新目录、修正与用户态，避免按钮状态不同步
  const status = useStore((s) => s.statuses[passId] ?? EMPTY_STATUS);
  const copies = copiesOf(status);
  const basePass = useStore((s) => s.catalog.passes.find((p) => p.id === passId)) ?? row.pass;
  const override = useStore((s) => s.overrides[passId]);
  const pass = override ? { ...basePass, ...override } : basePass;
  const [note, setNoteDraft] = useState(() => status.note ?? '');
  const [image, setImageDraft] = useState(() => effectiveImage({ ...row, pass, status }) ?? '');
  const [imageMsg, setImageMsg] = useState('');
  const [viewingArt, setViewingArt] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pickSession = useRef(0);
  const noteDraftRef = useRef({ value: note, saved: note, dirty: false });
  const noteTimer = useRef<number | undefined>(undefined);
  const imageEditing = useRef(false);
  const series = useStore((s) => s.catalog.series.find((x) => x.id === pass.seriesId));
  const allPasses = useStore((s) => s.catalog.passes);
  const variantOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of allPasses) if (!map.has(p.variantType)) map.set(p.variantType, p.variantLabel);
    return map;
  }, [allPasses]);

  const flushNote = useCallback(() => {
    window.clearTimeout(noteTimer.current);
    const draft = noteDraftRef.current;
    if (!draft.dirty) return;
    draft.dirty = false;
    if ((useStore.getState().statuses[passId]?.note ?? '') !== draft.saved) return;
    draft.saved = draft.value;
    setNote(passId, draft.value);
  }, [passId, setNote]);

  useEffect(() => {
    const unsubscribe = useStore.subscribe((state, previous) => {
      const nextStatus = state.statuses[passId];
      const previousStatus = previous.statuses[passId];
      const nextNote = nextStatus?.note ?? '';
      const statusesChanged = state.statuses !== previous.statuses;
      const cleared = statusesChanged && !nextStatus &&
        (Boolean(previousStatus) || Object.keys(state.statuses).length === 0);
      const replaced = state.catalog !== previous.catalog ||
        (statusesChanged && (state.settings !== previous.settings || state.overrides !== previous.overrides));
      if (cleared || replaced || (!imageEditing.current && nextStatus?.image !== previousStatus?.image)) {
        pickSession.current += 1;
        setImageDraft(nextStatus?.image === undefined
          ? state.catalog.passes.find((p) => p.id === passId)?.image ?? '' : nextStatus.image ?? '');
      }
      if (!cleared && !replaced && nextNote === (previousStatus?.note ?? '')) return;
      // 重置或导入优先于待提交草稿，避免卸载时把旧备注写回。
      window.clearTimeout(noteTimer.current);
      noteDraftRef.current = { value: nextNote, saved: nextNote, dirty: false };
      setNoteDraft(nextNote);
    });
    return () => {
      pickSession.current += 1;
      unsubscribe();
      flushNote();
    };
  }, [passId, flushNote]);

  const { operator } = row;
  const variant = badgeStyle(pass.variantType);
  const art = useArtImage(listSources(image || null));
  const ownerOptions: Series[] = seriesList;
  // 无图版不打包目录素材，目录里登记的路径等同没有图，上传控件按空显示
  const draftImage = IS_LITE && image.startsWith('/assets/passes/') ? '' : image;

  const editNote = (value: string) => {
    setNoteDraft(value);
    const draft = noteDraftRef.current;
    draft.value = value;
    draft.dirty = value !== draft.saved;
    window.clearTimeout(noteTimer.current);
    if (draft.dirty) noteTimer.current = window.setTimeout(flushNote, 400);
  };

  const onPickImage = async (file: File | undefined) => {
    if (!file) return;
    const session = ++pickSession.current;
    try {
      const stored = await pickAndStoreImage(pass.id, file);
      // 关闭、清空、导入或后一次选图优先；这里只回收从未提交的文件。
      if (session !== pickSession.current) {
        void deleteUserArt(stored);
        return;
      }
      if (!stored) {
        setImageMsg('这张图片读不出来（格式不支持），换一张试试。');
        return;
      }
      setImageDraft(stored);
      setImage(pass.id, stored);
      setImageMsg('');
    } catch {
      if (session === pickSession.current) setImageMsg('图片保存失败，请检查存储空间后重试。');
    }
  };

  const clearImage = () => {
    pickSession.current += 1;
    setImageDraft('');
    setImage(pass.id, null);
    setImageMsg('');
  };

  return (
    <>
    <Sheet open title={operator?.name ?? '未知干员'} en="PASS DETAIL" onClose={onClose}>
      <div className="space-y-3">
        <div className="flex gap-3">
          <button
            type="button"
            aria-label="查看大图"
            onClick={() => setViewingArt(true)}
            className="relative aspect-[22/45] w-24 shrink-0 overflow-hidden border border-line bg-surface2"
          >
            {art.src && art.state !== 'error' ? (
              <>
                <img
                  key={art.retryKey}
                  src={art.src}
                  alt={operator?.name ?? ''}
                  decoding="async"
                  onLoad={art.onLoad}
                  onError={art.onError}
                  className="h-full w-full object-cover"
                />
                {art.state === 'ok' && pass.variantType === 'elite1' && (
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-neutral-500/35" />
                )}
              </>
            ) : (
              <div className={cx('flex h-full w-full items-end bg-gradient-to-br', variant.gradient)}>
                <p className="w-full bg-black/45 px-1 py-1 text-center text-[10px] text-white">
                  {art.state === 'error' ? '素材加载失败' : '暂无立绘 · 待补充'}
                </p>
              </div>
            )}
          </button>

          <div className="min-w-0 flex-1 space-y-1.5 text-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={cx('chip', variant.soft)}>{pass.variantLabel}</span>
              {!pass.seriesId && <span className="chip bg-warn/15 text-warn">期数待核实</span>}
              {operator?.rarity == null && (
                <span className="chip bg-warn/15 text-warn">资料待核实</span>
              )}
            </div>
            <p className="truncate text-muted">
              {series ? (series.parentId ? series.name : `${series.code} · ${series.name}`) : '期数待核实'}
            </p>
            <div className="flex items-center gap-2">
              <Stars rarity={operator?.rarity} />
              {!hideMeta && (
                <span className="text-xs text-muted">
                  {operator?.className ?? '未知职业'} · {operator?.faction ?? '未知阵营'}
                </span>
              )}
            </div>
            {status.unlocked && status.unlockedAt && (
              <p className="text-[11px] text-muted">
                收集于 {new Date(status.unlockedAt).toLocaleDateString('zh-CN')}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 border border-line bg-surface2 px-3 py-2">
          <button
            type="button"
            aria-label="减少一份"
            disabled={copies === 0}
            onClick={() => bumpCount(pass.id, -1)}
            className="btn btn-ghost !px-3 !py-1 text-lg leading-6 disabled:opacity-30"
          >
            −
          </button>
          <div className="min-w-0 flex-1 text-center">
            <p className="ak-num text-xl font-semibold leading-6 text-accent">{copies}</p>
            <p className="ak-label mt-0.5">{copies > 0 ? `持有 ${copies} 份` : '未收集'}</p>
          </div>
          <button
            type="button"
            aria-label="增加一份"
            onClick={() => bumpCount(pass.id, 1)}
            className="btn bg-accent !px-3 !py-1 text-lg leading-6 text-onaccent"
          >
            +
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setCount(pass.id, copies > 0 ? 0 : 1)}
            className={copies > 0 ? 'btn-ghost' : 'btn-primary'}
          >
            <IconCheck width={16} height={16} />
            {copies > 0 ? '取消收集' : '标记已收集'}
          </button>
          <button
            type="button"
            onClick={() => toggleFavorite(pass.id)}
            className={cx('btn', status.favorite ? 'bg-danger text-onaccent' : 'btn-ghost')}
          >
            <IconHeart width={16} height={16} />
            {status.favorite ? '已收藏' : '收藏'}
          </button>
        </div>

        <div>
          <label className="mb-1 block text-xs text-muted" htmlFor={`note-${pass.id}`}>
            备注
          </label>
          <textarea
            id={`note-${pass.id}`}
            className="field min-h-[68px] resize-y"
            placeholder="购买渠道、成色、序号…"
            value={note}
            onChange={(e) => editNote(e.target.value)}
            onBlur={flushNote}
          />
        </div>

        {IS_LITE && (
          <div>
            <label className="mb-1 block text-xs text-muted">
              素材图片（从相册选择，只保存在这台设备上）
            </label>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void onPickImage(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <div className="flex gap-2">
              <button
                type="button"
                className="btn-ghost flex-1"
                onClick={() => fileRef.current?.click()}
              >
                <IconUpload width={15} height={15} />
                {draftImage ? '更换素材图片' : '上传素材图片'}
              </button>
              {draftImage && (
                <button type="button" className="btn-ghost shrink-0" onClick={clearImage}>
                  清除
                </button>
              )}
            </div>
            {imageMsg && (
              <p className="mt-1 border-l-2 border-warn bg-warn/10 px-2 py-1 text-[11px] text-warn">
                {imageMsg}
              </p>
            )}
          </div>
        )}

        {!hideMeta && CAN_EDIT_DATA && (
          <>
            {!IS_LITE && (
              <div>
                <label className="mb-1 block text-xs text-muted" htmlFor={`img-${pass.id}`}>
                  本地素材路径（如 /assets/passes/normal_01_amiya_elite2.png）
                </label>
                <div className="flex gap-2">
                  <input
                    id={`img-${pass.id}`}
                    className="field"
                    placeholder="留空表示暂无立绘"
                    value={image}
                    onFocus={() => {
                      imageEditing.current = true;
                    }}
                    onChange={(e) => {
                      setImageDraft(e.target.value);
                    }}
                    onBlur={(e) => {
                      imageEditing.current = false;
                      const trimmed = e.target.value.trim();
                      setImage(pass.id, trimmed || null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    }}
                  />
                  <button
                    type="button"
                    className="btn-ghost shrink-0"
                    onClick={() => {
                      imageEditing.current = false;
                      setImageDraft('');
                      setImage(pass.id, null);
                    }}
                  >
                    清除
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-muted">
                  仅登记你自己放入 public/assets/ 的文件路径，应用不会抓取官方素材。
                </p>
                {pass.image && !pass.imageVerified && (
                  <p className="mt-1 border-l-2 border-warn bg-warn/10 px-2 py-1 text-[11px] text-warn">
                    该素材路径尚未校验：请确认与「{series?.code ?? '待核实'} + {operator?.name} +{' '}
                    {pass.variantLabel}」严格对应。
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs text-muted" htmlFor={`series-${pass.id}`}>
                所属系列（不确定的选择「待核实」）
              </label>
              <select
                id={`series-${pass.id}`}
                className="field"
                value={pass.seriesId ?? UNKNOWN_SERIES_ID}
                onChange={(e) =>
                  setSeriesOwner(pass.id, e.target.value === UNKNOWN_SERIES_ID ? null : e.target.value)
                }
              >
                <option value={UNKNOWN_SERIES_ID}>待核实</option>
                {ownerOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-muted" htmlFor={`variant-${pass.id}`}>
                款式（原文未逐条标注，按实物确认）
              </label>
              <select
                id={`variant-${pass.id}`}
                className="field"
                value={pass.variantType}
                onChange={(e) => {
                  const type = e.target.value;
                  setVariant(pass.id, type, variantOptions.get(type) ?? type);
                }}
              >
                {[...variantOptions].map(([type, label]) => (
                  <option key={type} value={type}>
                    {label || type}
                  </option>
                ))}
                {!variantOptions.has(pass.variantType) && (
                  <option value={pass.variantType}>{pass.variantLabel || pass.variantType}</option>
                )}
              </select>
            </div>
          </>
        )}

        <div className="flex gap-2">
          {operator && (
            <button
              type="button"
              className="btn-ghost flex-1"
              onClick={() => {
                onClose();
                navigate(`/operator/${operator.id}`);
              }}
            >
              查看干员
              <IconChevronRight width={16} height={16} />
            </button>
          )}
          {series && (
            <button
              type="button"
              className="btn-ghost flex-1"
              onClick={() => {
                onClose();
                navigate(`/series/${series?.id}`);
              }}
            >
              查看系列
              <IconChevronRight width={16} height={16} />
            </button>
          )}
        </div>
      </div>
    </Sheet>
    {viewingArt && (
      <ArtViewer
        src={image || null}
        title={`${operator?.name ?? '未知干员'} · ${pass.variantLabel}`}
        onClose={() => setViewingArt(false)}
      />
    )}
    </>
  );
}
