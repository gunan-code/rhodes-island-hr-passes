import { Link } from 'react-router-dom';
import { badgeStyle } from '@/lib/badge';
import type { Progress } from '@/lib/stats';
import { ProgressBar, cx } from './ui';
import { IconChevronRight } from './icons';

export interface ProgressItem {
  key: string;
  label: string;
  sublabel?: string;
  progress: Progress;
  /** 用于取色的类型键（系列类型 / 款式类型） */
  colorKey?: string;
  to?: string;
  onClick?: () => void;
}

export function ProgressList({ items, dense }: { items: ProgressItem[]; dense?: boolean }) {
  if (!items.length) {
    return <p className="px-1 py-4 text-center text-xs text-muted">暂无数据</p>;
  }
  return (
    <ul className={cx('space-y-1', dense && 'space-y-0.5')}>
      {items.map((item) => {
        const tone = item.colorKey ? badgeStyle(item.colorKey).dot : 'bg-accent';
        const inner = (
          <>
            {item.colorKey && <i className={cx('h-2 w-2 shrink-0 rounded-full', tone)} />}
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className={cx('truncate text-[13px]', dense && 'text-xs')}>{item.label}</span>
                <span className="shrink-0 text-[11px] tabular-nums text-muted">
                  {item.progress.owned}/{item.progress.total}
                  <span className="ml-1 opacity-70">{item.progress.percent}%</span>
                </span>
              </div>
              <ProgressBar value={item.progress.percent} className="mt-1" tone={tone} />
              {item.sublabel && !dense && (
                <p className="mt-1 truncate text-[11px] text-muted">{item.sublabel}</p>
              )}
            </div>
            {item.to && <IconChevronRight className="shrink-0 text-muted" width={16} height={16} />}
          </>
        );

        return (
          <li key={item.key}>
            {item.to ? (
              <Link
                to={item.to}
                className={cx(
                  'flex items-center gap-2 rounded-xl transition hover:bg-surface',
                  dense ? 'px-1.5 py-1' : 'px-2 py-1.5',
                )}
              >
                {inner}
              </Link>
            ) : (
              <button
                type="button"
                onClick={item.onClick}
                className={cx(
                  'flex w-full items-center gap-2 rounded-xl text-left transition hover:bg-surface',
                  dense ? 'px-1.5 py-1' : 'px-2 py-1.5',
                )}
              >
                {inner}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
