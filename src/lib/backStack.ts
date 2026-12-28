import { useEffect, useRef } from 'react';

/**
 * 系统返回键的「先关弹层」栈。
 * 安卓用户对返回键的预期是逐层关闭：弹窗 -> 页面回退 -> 退出应用。
 * 弹层（Sheet、确认框）打开时把关闭回调压栈，backButton 先弹栈顶，
 * 栈空才轮到路由回退（见 hooks/useAndroidBack.ts）。
 */
const closers: (() => void)[] = [];

/** 有弹层开着就先关最上面一层；返回 true 表示这次返回已被消费 */
export const consumeBack = (): boolean => {
  const top = closers[closers.length - 1];
  if (!top) return false;
  top();
  return true;
};

/**
 * open 期间把 onClose 挂到返回键栈上。
 * onClose 用 ref 跟随最新渲染，注册的闭包本身稳定：
 * 否则每次父组件重渲染都会把回调重新压栈，多层弹层的先后顺序就被打乱了。
 */
export function useBackClose(open: boolean, onClose: () => void) {
  const ref = useRef(onClose);
  useEffect(() => {
    ref.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const fn = () => ref.current();
    closers.push(fn);
    return () => {
      const i = closers.lastIndexOf(fn);
      if (i >= 0) closers.splice(i, 1);
    };
  }, [open]);
}
