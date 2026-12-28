import { useEffect, useState } from 'react';
import { useStore } from '@/store/useStore';

/** localStorage 恢复完成前显示加载态，避免进度闪烁 */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(() => useStore.persist?.hasHydrated() ?? true);

  useEffect(() => {
    if (hydrated) return;
    setHydrated(useStore.persist.hasHydrated());
    return useStore.persist.onFinishHydration(() => setHydrated(true));
  }, [hydrated]);

  return hydrated;
}
