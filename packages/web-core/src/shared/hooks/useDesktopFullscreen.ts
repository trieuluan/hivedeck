import { useEffect, useState } from 'react';
import { getDesktopBridge, isDesktopMac } from '@/shared/lib/platform';

export function useDesktopFullscreen(): boolean {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge || !isDesktopMac()) return;

    let cancelled = false;
    void bridge.isWindowFullscreen().then((fs) => {
      if (!cancelled) setIsFullscreen(Boolean(fs));
    });

    const unsubscribe = bridge.onFullscreenChanged((fs) => {
      if (!cancelled) setIsFullscreen(Boolean(fs));
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return isFullscreen;
}
