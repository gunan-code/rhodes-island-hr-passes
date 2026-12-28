import { useEffect, useRef, useState } from 'react';
import type { CustomItem } from '@/types';
import { useStore } from '@/store/useStore';
import { deleteUserArt, pickAndStoreImage } from '@/lib/userImage';
import { Sheet, cx } from './ui';
import { IconUpload } from './icons';

export interface CustomItemDraft {
  name: string;
  image: string | null;
  note: string;
}

/**
 * 自定义物品的编辑弹层，两种用法：
 *   新建：传 onSubmit，本地草稿，点「添加」一次性落地；
 *   编辑：传 item，改动即时写入 store，点「完成」关闭。
 * 自定义物品只挂在自定义页上，不进图鉴目录。
 */
export function CustomItemSheet({
  open,
  item,
  onSubmit,
  onClose,
}: {
  open: boolean;
  item?: CustomItem;
  onSubmit?: (draft: CustomItemDraft) => void;
  onClose: () => void;
}) {
  const updateCustomItem = useStore((s) => s.updateCustomItem);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const pickSession = useRef(0);
  const draftImage = useRef<string | null>(null);
  const nameRef = useRef(name);
  nameRef.current = name;
  const itemRef = useRef(item);
  itemRef.current = item;

  useEffect(() => {
    if (!open) return;
    setName(item?.name ?? '');
    setNote(item?.note ?? '');
    setImage(item?.image ?? null);
    setMsg('');
    return () => {
      pickSession.current += 1;
      const cur = itemRef.current;
      if (cur && nameRef.current !== cur.name && useStore.getState().customItems[cur.id]) {
        updateCustomItem(cur.id, { name: nameRef.current });
      }
      void deleteUserArt(draftImage.current);
      draftImage.current = null;
    };
  }, [open, item, updateCustomItem]);

  const patch = (p: Partial<CustomItemDraft>) => {
    if (item) updateCustomItem(item.id, p);
  };

  const onPick = async (file: File | undefined) => {
    if (!file) return;
    const session = ++pickSession.current;
    try {
      const stored = await pickAndStoreImage(`custom-${item?.id ?? 'new'}`, file);
      if (session !== pickSession.current || (item && !useStore.getState().customItems[item.id])) {
        void deleteUserArt(stored);
        return;
      }
      if (!stored) {
        setMsg('这张图片读不出来（格式不支持），换一张试试。');
        return;
      }
      // 已提交图片由 store 回收，组件只拥有新建物品的未提交草稿。
      if (!item) {
        void deleteUserArt(draftImage.current);
        draftImage.current = stored;
      }
      setImage(stored);
      patch({ image: stored });
      setMsg('');
    } catch {
      if (session === pickSession.current) setMsg('图片保存失败，请检查存储空间后重试。');
    }
  };

  const clearImage = () => {
    pickSession.current += 1;
    void deleteUserArt(draftImage.current);
    draftImage.current = null;
    setImage(null);
    patch({ image: null });
  };

  const close = () => {
    pickSession.current += 1;
    if (item && name !== item.name) updateCustomItem(item.id, { name });
    void deleteUserArt(draftImage.current);
    draftImage.current = null;
    onClose();
  };

  const submit = () => {
    if (!name.trim()) {
      setMsg('先给物品起个名字。');
      return;
    }
    if (!onSubmit) {
      close();
      return;
    }
    onSubmit({ name: name.trim(), image, note: note.trim() });
    draftImage.current = null;
    pickSession.current += 1;
    onClose();
  };

  return (
    <Sheet open={open} title={item ? '编辑自定义物品' : '添加自定义物品'} en="CUSTOM ITEM" onClose={close}>
      <div className="space-y-3">
        <div className="flex gap-3">
          <div className="relative aspect-[22/45] w-24 shrink-0 overflow-hidden border border-line bg-surface2">
            {image ? (
              <img src={image} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="ak-hazard-dim flex h-full w-full items-center justify-center px-1 text-center text-[10px] text-muted">
                暂无图片
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void onPick(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button type="button" className="btn-ghost w-full" onClick={() => fileRef.current?.click()}>
              <IconUpload width={15} height={15} />
              {image ? '更换图片' : '上传图片'}
            </button>
            {image && (
              <button type="button" className="btn-ghost w-full" onClick={clearImage}>
                清除图片
              </button>
            )}
            <p className="text-[11px] leading-5 text-muted">
              图片压缩后只保存在这台设备上，不会上传。
            </p>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs text-muted" htmlFor="custom-item-name">
            名称
          </label>
          <input
            id="custom-item-name"
            className="field"
            placeholder="比如：我推的签名板"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={(e) => patch({ name: e.target.value })}
          />
        </div>

        <div>
          <label className="mb-1 block text-xs text-muted" htmlFor="custom-item-note">
            备注
          </label>
          <textarea
            id="custom-item-note"
            className="field min-h-[68px] resize-y"
            placeholder="购买渠道、成色、来历…"
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              patch({ note: e.target.value });
            }}
          />
        </div>

        {msg && (
          <p className="border-l-2 border-warn bg-warn/10 px-2 py-1 text-[11px] text-warn">{msg}</p>
        )}

        <button
          type="button"
          className={cx('w-full', item ? 'btn-ghost' : 'btn-primary')}
          onClick={item ? close : submit}
        >
          {item ? '完成' : '添加到本页'}
        </button>
      </div>
    </Sheet>
  );
}
