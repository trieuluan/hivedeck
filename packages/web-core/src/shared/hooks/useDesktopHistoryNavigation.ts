import { useCallback, useRef } from 'react';
import { useLocation } from '@tanstack/react-router';

export interface DesktopHistoryNavigationState {
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
}

/**
 * Tracks TanStack Router history index to drive desktop Back / Forward navigation buttons.
 */
export function useDesktopHistoryNavigation(): DesktopHistoryNavigationState {
  useLocation();
  const maxHistoryIndexRef = useRef<number>(0);

  const tsrIndex = (window.history.state as { __TSR_index?: unknown } | null)
    ?.__TSR_index;

  let canGoBack: boolean;
  let canGoForward: boolean;
  if (typeof tsrIndex === 'number') {
    if (tsrIndex > maxHistoryIndexRef.current) {
      maxHistoryIndexRef.current = tsrIndex;
    } else if (window.history.length - 1 <= tsrIndex) {
      maxHistoryIndexRef.current = tsrIndex;
    }
    canGoBack = tsrIndex > 0;
    canGoForward = tsrIndex < maxHistoryIndexRef.current;
  } else {
    canGoBack = window.history.length > 1;
    canGoForward = false;
  }

  const onGoBack = useCallback(() => {
    window.history.back();
  }, []);

  const onGoForward = useCallback(() => {
    window.history.forward();
  }, []);

  return {
    canGoBack,
    canGoForward,
    onGoBack,
    onGoForward,
  };
}
