import { memo, useCallback, useMemo } from 'react';
import type { Row } from '@/lib/stats';
import { copiesOf, effectiveImage } from '@/lib/stats';
import { useStore } from '@/store/useStore';
import { badgeStyle } from '@/lib/badge';
import { avatarSources, listSources } from '@/lib/art';
import { useArtImage } from '@/hooks/useArtImage';
import { cx } from './ui';
import { IconCheck, IconHeart, IconLock, IconStar } from './icons';

/** 正方形干员大头头像：自动优先加载裁切好的 avatars/*.webp，无图时显示首字占位 */
export const OperatorAvatar = memo(function OperatorAvatar({
  src,
  name,
  dimmed,
  className,
}: {
  src: string | null;
  name: string;
  dimmed?: boolean;
  className?: string;
}) {
  const sources = useMemo(() => avatarSources(src), [src]);
  const art = useArtImage(sources);
  const ok = art.state === 'ok' && Boolean(art.src);

  return (
    <div
      className={cx(
        'relative aspect-square w-full overflow-hidden bg-surface2',
        className,
      )}
    >
      {art.src && art.state !== 'error' && (
        <img
          key={art.retryKey}
          src={art.src}
          alt={name}
          loading="lazy"
          decoding="async"
          onLoad={art.onLoad}
          onError={art.onError}
          className={cx(
            'h-full w-full object-cover object-top transition-opacity duration-200',
            art.state === 'loading' ? 'opacity-0' : dimmed ? 'opacity-45' : 'opacity-100',
          )}
        />
      )}
      {art.state === 'loading' && <div className="absolute inset-0 bg-linesoft/70" />}
      {!ok && art.state !== 'loading' && (
        <span
          className={cx(
            'ak-hazard-dim flex h-full w-full items-center justify-center text-base font-semibold text-muted',
            dimmed && 'opacity-60',
          )}
        >
          {name.slice(0, 1) || '?'}
        </span>
      )}
    </div>
  );
});

export function Stars({ rarity }: { rarity: number | null | undefined }) {
  if (!rarity) return null;
  return (
    <span className="inline-flex items-center gap-[1px] text-warn" aria-label={`${rarity} 星`}>
      {Array.from({ length: Math.min(rarity, 6) }).map((_, i) => (
        <IconStar key={i} width={9} height={9} fill="currentColor" stroke="none" />
      ))}
    </span>
  );
}

/** 已收集但缺素材时的文字卡 */
function TextCard({
  row,
  tone,
  failed,
  dimmed,
}: {
  row: Row;
  tone: string;
  failed?: boolean;
  /** 未收集时压暗一档，和半透明立绘一个意思 */
  dimmed?: boolean;
}) {
  const { pass, operator, series } = row;
  return (
    <div className={cx('absolute inset-0 bg-gradient-to-br p-2', tone, dimmed && 'opacity-45')}>
      <span className="ak-scan pointer-events-none absolute inset-0" />
      <div className="relative flex h-full flex-col justify-end gap-1 bg-black/45 p-2">
        <p className="truncate text-[13px] font-semibold text-white">
          {operator?.name ?? '未知干员'}
        </p>
        <p className="truncate text-[11px] text-white/85">
          {series ? `${series.code} ${series.name}` : '期数待核实'}
        </p>
        <p className="truncate text-[10px] text-white/70">{pass.variantLabel}</p>
        <p className="text-[11px] text-white/85">{failed ? '图片加载失败' : '暂无图片'}</p>
        <p className="ak-label !text-white/60">{failed ? 'ART LOAD FAILED' : 'NO ARTWORK'}</p>
      </div>
    </div>
  );
}

export const PassCard = memo(function PassCard({
  row,
  onOpen,
  ignoreLock,
}: {
  row: Row;
  onOpen: (row: Row) => void;
  /** 自定义页等独立场景：不看收集状态，卡面直接完整显示 */
  ignoreLock?: boolean;
}) {
  const { pass, operator, status } = row;
  const variant = badgeStyle(pass.variantType);
  const rawSrc = effectiveImage(row);
  const copies = copiesOf(status);
  const collected = copies > 0;
  // 未收集也加载立绘：卡面要半透明露出来，而不是留剪影
  const sources = useMemo(() => listSources(rawSrc), [rawSrc]);
  const art = useArtImage(sources);
  const hasArt = art.state === 'ok' && !!art.src;
  const faceUnlocked = ignoreLock || collected;
  const handleOpen = useCallback(() => onOpen(row), [onOpen, row]);

  return (
    <button
      type="button"
      onClick={handleOpen}
      className={cx(
        'card-cv relative flex w-full flex-col overflow-hidden border text-left transition-colors',
        faceUnlocked
          ? 'border-line bg-card shadow-soft'
          : 'border-linesoft bg-card/40',
      )}
    >
      <div className="relative aspect-[22/45] w-full overflow-hidden bg-surface2">
        {art.src && art.state !== 'error' && (
          <img
            key={art.retryKey}
            src={art.src}
            alt={`${operator?.name ?? '未知干员'} ${pass.variantLabel}`}
            loading="lazy"
            decoding="async"
            onLoad={art.onLoad}
            onError={art.onError}
            className={cx(
              'h-full w-full object-cover transition-opacity duration-200',
              art.state === 'loading' ? 'opacity-0' : faceUnlocked ? 'opacity-100' : 'opacity-35',
            )}
          />
        )}
        {art.state === 'loading' && <div className="absolute inset-0 bg-linesoft/70" />}

        {/* 未收集：半透明卡面 + 锁角标 */}
        {!faceUnlocked && hasArt && (
          <>
            <span className="ak-scan pointer-events-none absolute inset-0 opacity-60" />
            <span className="absolute right-0 top-0 flex items-center gap-1 bg-black/70 px-1 py-[2px] text-muted">
              <IconLock width={10} height={10} strokeWidth={2} />
              <span className="ak-label !tracking-wide !text-[8px]">LOCKED</span>
            </span>
          </>
        )}

        {/* 没有立绘时用系列名 + 干员名当卡面；未收集压暗一档 */}
        {!hasArt && art.state !== 'loading' && (
          <TextCard
            row={row}
            tone={variant.gradient}
            dimmed={!faceUnlocked}
            failed={art.state === 'error' && !!rawSrc}
          />
        )}

        {faceUnlocked && hasArt && pass.variantType === 'elite1' && (
          <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-neutral-500/35" />
        )}

        {/* 解锁后压一条扫描线，卡面更像游戏里的凭证 */}
        {faceUnlocked && hasArt && (
          <span className="ak-scan pointer-events-none absolute inset-0 opacity-45" />
        )}

        {collected && (
          <span className="absolute right-0 top-0 flex items-stretch">
            {copies > 1 && (
              <span className="ak-num bg-black/70 px-1 text-[10px] leading-[17px] text-white">
                ×{copies}
              </span>
            )}
            <span className="flex items-center bg-jade px-1 py-[2px] text-onaccent">
              <IconCheck width={11} height={11} strokeWidth={3} />
            </span>
          </span>
        )}
        {status.favorite && (
          <IconHeart
            width={14}
            height={14}
            className="absolute left-1.5 top-1.5 text-danger drop-shadow"
            fill="currentColor"
            stroke="none"
          />
        )}
      </div>

      <div className="min-w-0 border-t border-linesoft px-2 py-1.5">
        <p
          className={cx(
            'truncate text-[13px] font-medium',
            faceUnlocked ? 'text-ink' : 'text-muted',
          )}
        >
          {operator?.name ?? '未知干员'}
        </p>
        <div className="mt-0.5 flex items-center gap-1">
          <Stars rarity={operator?.rarity} />
          <span className={cx('chip !px-1.5 !py-0 !text-[10px] !leading-[16px]', variant.soft)}>
            {pass.variantLabel}
          </span>
          {!pass.seriesId && (
            <span className="chip !px-1.5 !py-0 !text-[10px] !leading-[16px] bg-warn/15 text-warn">
              期数待核实
            </span>
          )}
        </div>
      </div>
    </button>
  );
});

export function PassGrid({ rows, onOpen }: { rows: Row[]; onOpen: (row: Row) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
      {rows.map((row) => (
        <PassCard key={row.pass.id} row={row} onOpen={onOpen} />
      ))}
    </div>
  );
}

/** 列表版通行证：干员 / 星级 / 职业 / 阵营 / 款式 / 状态一屏可见 */
export const PassListRow = memo(function PassListRow({
  row,
  showSeries,
  onOpen,
  onToggle,
}: {
  row: Row;
  showSeries?: boolean;
  onOpen: (row: Row) => void;
  onToggle: (row: Row) => void;
}) {
  const { pass, operator, status, series } = row;
  const variant = badgeStyle(pass.variantType);
  const hideMeta = useStore((s) => s.settings.hideMeta);
  const rawSrc = effectiveImage(row);
  const copies = copiesOf(status);
  const collected = copies > 0;
  const sources = useMemo(() => listSources(rawSrc), [rawSrc]);
  const art = useArtImage(sources);
  const handleOpen = useCallback(() => onOpen(row), [onOpen, row]);
  const handleToggle = useCallback(() => onToggle(row), [onToggle, row]);

  return (
    <li className="panel row-cv flex items-center gap-3 p-2.5">
      <button
        type="button"
        onClick={handleOpen}
        className="relative aspect-[22/45] w-11 shrink-0 overflow-hidden border border-line bg-surface2"
        aria-label={`查看 ${operator?.name ?? '未知干员'} ${pass.variantLabel}`}
      >
        {art.src && art.state !== 'error' && (
          <img
            key={art.retryKey}
            src={art.src}
            alt=""
            loading="lazy"
            decoding="async"
            onLoad={art.onLoad}
            onError={art.onError}
            className={cx(
              'h-full w-full object-cover transition-opacity duration-300',
              art.state === 'loading' ? 'opacity-0' : collected ? 'opacity-100' : 'opacity-40',
            )}
          />
        )}
        {collected && art.state === 'ok' && art.src && pass.variantType === 'elite1' && (
          <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-neutral-500/35" />
        )}
        {!collected && art.state === 'ok' && art.src && (
          <span className="absolute bottom-0 right-0 bg-black/70 p-[2px] text-muted">
            <IconLock width={9} height={9} strokeWidth={2} />
          </span>
        )}
        {!collected && !rawSrc && (
          <span className="ak-hazard-dim absolute inset-0 flex items-center justify-center text-muted">
            <IconLock width={17} height={17} strokeWidth={1.3} className="opacity-60" />
          </span>
        )}
        {collected && art.state !== 'ok' && art.state !== 'loading' && (
          <span className={cx('flex h-full w-full items-end bg-gradient-to-br', variant.gradient)}>
            <span className="w-full bg-black/45 py-[2px] text-center text-[8px] text-white">
              {art.state === 'error' && rawSrc ? '加载失败' : '待补充'}
              <span className="block font-tech text-[7px] leading-tight text-white/60">
                {art.state === 'error' && rawSrc ? 'LOAD FAILED' : 'NO ART'}
              </span>
            </span>
          </span>
        )}
      </button>

      <button type="button" onClick={handleOpen} className="min-w-0 flex-1 text-left">
        <div className="flex items-center gap-1.5">
          <span
            className={cx('truncate text-sm font-medium', !collected && 'text-muted')}
          >
            {operator?.name ?? '未知干员'}
          </span>
          <Stars rarity={operator?.rarity} />
          <span className={cx('chip !px-1.5 !py-0 !text-[10px] !leading-[16px]', variant.soft)}>
            {pass.variantLabel}
          </span>
          {!pass.seriesId && (
            <span className="chip !px-1.5 !py-0 !text-[10px] !leading-[16px] bg-warn/15 text-warn">
              期数待核实
            </span>
          )}
        </div>
        {(!hideMeta || (showSeries && series)) && (
          <p className="mt-0.5 truncate text-[11px] text-muted">
            {!hideMeta && `${operator?.className ?? '未知职业'} · ${operator?.faction ?? '未知阵营'}`}
            {showSeries && series ? `${hideMeta ? '' : ' · '}${series.code}` : ''}
          </p>
        )}
      </button>

      {collected && (
        <span className="chip !px-1.5 !py-0 !text-[10px] !leading-[16px] ak-num shrink-0 bg-jade/15 text-jade">
          ×{copies}
        </span>
      )}
      <button
        type="button"
        onClick={handleToggle}
        className={cx(
          'btn shrink-0 !px-2.5 !py-1 text-xs',
          collected ? 'btn-ghost text-muted' : 'btn-primary',
        )}
      >
        {collected ? <IconCheck width={14} height={14} /> : null}
        {collected ? '已收集' : '收集'}
      </button>
    </li>
  );
});
