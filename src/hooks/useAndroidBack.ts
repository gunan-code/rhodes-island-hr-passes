import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { useNavigate } from 'react-router-dom';
import { consumeBack } from '@/lib/backStack';

/**
 * 原生端的返回键与系统左边缘滑动返回走同一个 backButton 事件：
 * 弹层开着先关弹层；没有弹层时，还有上一级就回退路由，回到根页面才退出应用。
 */
export function useAndroidBack() {
  const navigate = useNavigate();

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const handle = App.addListener('backButton', () => {
      if (consumeBack()) return;
      // react-router 把历史栈下标写在 history.state.idx 上
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (idx > 0) navigate(-1);
      else void App.exitApp();
    });
    return () => {
      void handle.then((r) => r.remove());
    };
  }, [navigate]);
}
