/**
 * Conversation Virtualizer Hook
 *
 * Shared TanStack Virtual configuration for the conversation list.
 * Owns the virtualizer instance, measurement, and imperative scroll helpers.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {
  useVirtualizer,
  elementScroll as defaultElementScroll,
  measureElement as defaultMeasureElement,
} from '@tanstack/react-virtual';
import type { Virtualizer, VirtualItem } from '@tanstack/react-virtual';

import {
  type ConversationRow,
  SIZE_ESTIMATE_PX,
  estimateSizeForRow,
  findPreviousUserMessageIndex,
} from './conversation-row-model';
import {
  NEAR_BOTTOM_THRESHOLD_PX,
  isNearBottom,
  shouldReleaseBottomLock,
} from './conversation-scroll-commands';

// TanStack Virtual's ScrollBehavior ('auto' | 'smooth' | 'instant') shadows
// the DOM ScrollBehavior. Use a narrow type to avoid TS2322 mismatches.
type ScrollToOptionsBehavior = 'auto' | 'smooth';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Number of items to render beyond the visible area in each direction. */
const OVERSCAN = 8;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ConversationVirtualizerOptions {
  /** The semantic row model driving the list (virtualized head only). */
  rows: ConversationRow[];

  /**
   * Total number of conversation rows (virtualized + unvirtualized tail).
   * The bottom-lock correction must fire when ANY row is added — including
   * unvirtualized tail rows that don't change `rows.length` or `totalSize`.
   * Without this, streaming entries appended to the tail silently grow the
   * scroll container while the correction never fires.
   */
  totalRowCount: number;

  /** Ref to the scrollable container element. */
  scrollContainerRef: RefObject<HTMLDivElement | null>;

  /** Ref to the virtualized rows wrapper so scrollMargin / offsetTop is accounted for. */
  listContainerRef?: RefObject<HTMLDivElement | null>;

  /** Ref to the unvirtualized tail rows wrapper so ResizeObserver can maintain bottom lock when tail content (e.g. Lexical/Markdown) expands asynchronously. */
  tailContainerRef?: RefObject<HTMLDivElement | null>;

  /**
   * Called when the at-bottom state changes. Shells use this to show/hide
   * the scroll-to-bottom affordance.
   */
  onAtBottomChange?: (atBottom: boolean) => void;

  shouldSuppressSizeAdjustment?: () => boolean;
}

export interface ConversationVirtualizerResult {
  /** The TanStack Virtual virtualizer instance. */
  virtualizer: Virtualizer<HTMLDivElement, Element>;

  /** Virtual items currently in the render window (including overscan). */
  virtualItems: VirtualItem[];

  /** Total pixel size of all items (for the scroll spacer). */
  totalSize: number;

  /**
   * Ref callback for row DOM elements. Attach to each rendered row's
   * container element alongside `data-index={virtualItem.index}`.
   * TanStack Virtual uses this to measure real DOM heights and attach
   * a ResizeObserver for automatic re-measurement on size changes.
   */
  measureElement: (node: Element | null) => void;

  /** Scroll to the absolute bottom of the list. */
  scrollToBottom: (behavior?: ScrollToOptionsBehavior) => void;

  /** Scroll to a specific row index. */
  scrollToIndex: (
    index: number,
    options?: {
      align?: 'start' | 'center' | 'end';
      behavior?: ScrollToOptionsBehavior;
    }
  ) => void;

  /**
   * Scroll to the previous user message relative to the first visible item.
   * Returns true if a target was found and scrolled to, false otherwise.
   */
  scrollToPreviousUserMessage: () => boolean;

  /**
   * Whether the scroll container is currently near the bottom.
   * Reactive — updates via scroll event listener, not just point-in-time.
   */
  isAtBottom: boolean;

  /** Point-in-time check (non-reactive). Reads DOM directly. */
  checkIsAtBottom: () => boolean;

  /**
   * Release the bottom-lock. Call when navigating away from the
   * bottom (e.g., scrollToPreviousUserMessage).
   */
  releaseBottomLock: () => void;

  /**
   * Synchronously set scrollTop and sync TanStack Virtual's internal offset
   * and range without starting a 5-second scrollState reconciliation loop.
   */
  setScrollTopImmediate: (nextScrollTop: number) => number;

  /**
   * Return the current virtual start offset (relative to the virtualized list
   * wrapper) for `index` after ensuring measurements are up to date.
   */
  getRowStartOffset: (index: number) => number | null;

  /** Whether TanStack Virtual has unapplied measurements waiting for next render. */
  hasPendingMeasurements: () => boolean;

  /**
   * Look up the ConversationRow index for a given virtual item.
   * Since our virtualizer uses identity mapping (no lane reordering),
   * this is simply `virtualItem.index`.
   */
  rowIndexForVirtualItem: (item: VirtualItem) => number;

  /**
   * Look up the ConversationRow for a given virtual item.
   * Returns undefined if the index is out of bounds.
   */
  rowForVirtualItem: (item: VirtualItem) => ConversationRow | undefined;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

interface VirtualizerInternals {
  scrollState: unknown;
  rafId: number | null;
  scrollAdjustments: number;
  itemSizeCache: Map<string | number | bigint, number>;
  scrollOffset: number | null;
  measurementsCache: Array<VirtualItem>;
  pendingMeasuredCacheIndexes: number[];
  targetWindow: (Window & typeof globalThis) | null;
}

function cancelVirtualizerScrollReconcile(
  virtualizer: Virtualizer<HTMLDivElement, Element>
): void {
  const internal = virtualizer as unknown as VirtualizerInternals;
  internal.scrollState = null;
  if (internal.rafId != null) {
    internal.targetWindow?.cancelAnimationFrame(internal.rafId);
    internal.rafId = null;
  }
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/**
 * Configure and return a TanStack Virtual virtualizer for the conversation list.
 *
 * This hook is the single source of virtualizer configuration. It is consumed
 * by `ConversationListContainer` and must not be duplicated across shells.
 */
export function useConversationVirtualizer({
  rows,
  totalRowCount,
  scrollContainerRef,
  listContainerRef,
  tailContainerRef,
  onAtBottomChange,
  shouldSuppressSizeAdjustment,
}: ConversationVirtualizerOptions): ConversationVirtualizerResult {
  const bottomLockedRef = useRef(false);
  const smoothScrollDeadlineRef = useRef(0);
  const pendingSizeScrollDeltaRef = useRef(0);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  const isBottomScrollCorrectionActive = useCallback(
    () => bottomLockedRef.current,
    []
  );

  // -------------------------------------------------------------------------
  // Virtualizer instance
  // -------------------------------------------------------------------------

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: (index) => {
      const row = rows[index];
      if (!row) return SIZE_ESTIMATE_PX.medium;
      const containerWidth = scrollContainerRef.current?.clientWidth ?? null;
      return estimateSizeForRow(row, containerWidth);
    },
    getItemKey: (index) => {
      const row = rows[index];
      return row ? row.semanticKey : index;
    },
    overscan: OVERSCAN,
    measureElement: defaultMeasureElement,
    scrollToFn: (offset, options, instance) => {
      if (options.adjustments !== undefined) {
        if (options.adjustments !== 0) {
          const internal = instance as unknown as VirtualizerInternals;
          internal.scrollAdjustments = 0;
          pendingSizeScrollDeltaRef.current += options.adjustments;
        }
        return;
      }
      pendingSizeScrollDeltaRef.current = 0;
      defaultElementScroll(offset, options, instance);
    },
    useAnimationFrameWithResizeObserver: false,
    onChange: () => {
      if (!bottomLockedRef.current) return;
      requestAnimationFrame(() => {
        const el = scrollContainerRef.current;
        if (
          el &&
          bottomLockedRef.current &&
          performance.now() >= smoothScrollDeadlineRef.current
        ) {
          el.scrollTop = el.scrollHeight - el.clientHeight;
        }
      });
    },
  });

  // -------------------------------------------------------------------------
  // shouldAdjustScrollPositionOnItemSizeChange
  //
  // Preserve the reader's position only when a row fully above the viewport
  // changes size. Mid-list flicker happens when we compensate for rows that
  // are still visible or below the viewport, because those corrections can
  // move the render window and trigger another measurement pass.
  // -------------------------------------------------------------------------

  useEffect(() => {
    virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (
      item,
      _delta,
      instance
    ) => {
      const scrollElement = scrollContainerRef.current;
      const viewportHeight =
        scrollElement?.clientHeight ?? instance.scrollRect?.height ?? 0;
      const baseScrollOffset =
        instance.scrollOffset ?? scrollElement?.scrollTop ?? 0;
      const listOffsetTop = listContainerRef?.current?.offsetTop ?? 0;
      const relativeScrollOffset = Math.max(
        0,
        baseScrollOffset - listOffsetTop
      );
      const totalScrollableSize =
        scrollElement?.scrollHeight ?? instance.getTotalSize();
      const remainingDistance =
        totalScrollableSize - (baseScrollOffset + viewportHeight);
      const isItemAboveViewportTop = item.start < relativeScrollOffset;
      const isBottomLocked = bottomLockedRef.current;

      const shouldAdjust =
        !isBottomLocked &&
        !shouldSuppressSizeAdjustment?.() &&
        isItemAboveViewportTop &&
        remainingDistance > NEAR_BOTTOM_THRESHOLD_PX;

      return shouldAdjust;
    };

    return () => {
      virtualizer.shouldAdjustScrollPositionOnItemSizeChange = undefined;
    };
  }, [
    listContainerRef,
    scrollContainerRef,
    shouldSuppressSizeAdjustment,
    virtualizer,
  ]);

  // -------------------------------------------------------------------------
  // Reactive isAtBottom state
  // -------------------------------------------------------------------------

  const [isAtBottomState, setIsAtBottomState] = useState(true);
  const onAtBottomChangeRef = useRef(onAtBottomChange);
  onAtBottomChangeRef.current = onAtBottomChange;
  const lastAtBottomRef = useRef(true);

  const syncIsAtBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    const nextValue = isBottomScrollCorrectionActive()
      ? true
      : el
        ? isNearBottom(el.scrollTop, el.clientHeight, el.scrollHeight)
        : true;

    if (nextValue !== lastAtBottomRef.current) {
      lastAtBottomRef.current = nextValue;
      setIsAtBottomState(nextValue);
      onAtBottomChangeRef.current?.(nextValue);
      return;
    }

    setIsAtBottomState((current) =>
      current === nextValue ? current : nextValue
    );
  }, [isBottomScrollCorrectionActive, scrollContainerRef]);

  const prevScrollTopRef = useRef(0);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    prevScrollTopRef.current = el.scrollTop;
    let prevScrollHeight = el.scrollHeight;

    let userScrollDeadline = 0;
    let isPointerDownOnScroller = false;
    let touchY = 0;
    const markUserScroll = () => {
      userScrollDeadline = performance.now() + 1000;
    };
    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY !== 0) {
        cancelVirtualizerScrollReconcile(virtualizer);
      }
      if (event.deltaY < 0) {
        markUserScroll();
        bottomLockedRef.current = false;
      }
    };
    const handleTouchStart = (event: TouchEvent) => {
      touchY = event.touches[0]?.clientY ?? 0;
    };
    const handleTouchMove = (event: TouchEvent) => {
      cancelVirtualizerScrollReconcile(virtualizer);
      if ((event.touches[0]?.clientY ?? touchY) > touchY) {
        markUserScroll();
        bottomLockedRef.current = false;
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest(
          'input, textarea, select, [contenteditable="true"]'
        )
      )
        return;
      if (
        ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(
          event.key
        ) ||
        event.key === ' '
      ) {
        cancelVirtualizerScrollReconcile(virtualizer);
      }
      if (
        ['ArrowUp', 'PageUp', 'Home'].includes(event.key) ||
        (event.key === ' ' && event.shiftKey)
      ) {
        markUserScroll();
        bottomLockedRef.current = false;
      }
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target === el) {
        cancelVirtualizerScrollReconcile(virtualizer);
        isPointerDownOnScroller = true;
        markUserScroll();
      }
    };
    const handlePointerUp = () => {
      isPointerDownOnScroller = false;
    };
    const handleScroll = () => {
      const currentScrollTop = el.scrollTop;
      const currentScrollHeight = el.scrollHeight;
      const guarded =
        performance.now() <= smoothScrollDeadlineRef.current ||
        Boolean(shouldSuppressSizeAdjustment?.());
      const userActive =
        isPointerDownOnScroller || performance.now() < userScrollDeadline;

      if (
        bottomLockedRef.current &&
        (shouldReleaseBottomLock(
          prevScrollTopRef.current,
          currentScrollTop,
          userActive,
          guarded
        ) ||
          (!guarded &&
            currentScrollTop < prevScrollTopRef.current - 5 &&
            currentScrollHeight >= prevScrollHeight - 1 &&
            !isNearBottom(
              currentScrollTop,
              el.clientHeight,
              currentScrollHeight
            )))
      ) {
        bottomLockedRef.current = false;
      }

      prevScrollTopRef.current = currentScrollTop;
      prevScrollHeight = currentScrollHeight;
      syncIsAtBottom();
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    el.addEventListener('wheel', handleWheel, { passive: true });
    el.addEventListener('touchstart', handleTouchStart, { passive: true });
    el.addEventListener('touchmove', handleTouchMove, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    el.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    handleScroll();

    return () => {
      el.removeEventListener('scroll', handleScroll);
      el.removeEventListener('wheel', handleWheel);
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('keydown', handleKeyDown);
      el.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [
    scrollContainerRef,
    shouldSuppressSizeAdjustment,
    syncIsAtBottom,
    virtualizer,
  ]);

  // -------------------------------------------------------------------------
  // Derived state
  // -------------------------------------------------------------------------

  const virtualItems = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();

  useLayoutEffect(() => {
    const pendingDelta = pendingSizeScrollDeltaRef.current;
    if (pendingDelta === 0) return;
    pendingSizeScrollDeltaRef.current = 0;

    const el = scrollContainerRef.current;
    if (!el || bottomLockedRef.current) return;

    const nextTop = Math.max(0, el.scrollTop + pendingDelta);
    el.scrollTop = nextTop;
    const actual = el.scrollTop;

    const internal = virtualizer as unknown as VirtualizerInternals;
    internal.scrollOffset = actual;
    internal.scrollAdjustments = 0;
    prevScrollTopRef.current = actual;
    virtualizer.calculateRange();
  });

  useLayoutEffect(() => {
    syncIsAtBottom();

    if (!bottomLockedRef.current) return;
    if (performance.now() < smoothScrollDeadlineRef.current) return;

    const el = scrollContainerRef.current;
    if (!el) return;

    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll > 0 && Math.abs(maxScroll - el.scrollTop) > 1) {
      el.scrollTop = maxScroll;
    }
  }, [
    rows.length,
    totalRowCount,
    totalSize,
    syncIsAtBottom,
    scrollContainerRef,
  ]);

  useEffect(() => {
    const tailEl = tailContainerRef?.current;
    if (!tailEl || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      syncIsAtBottom();
      if (!bottomLockedRef.current) return;
      if (performance.now() < smoothScrollDeadlineRef.current) return;

      const el = scrollContainerRef.current;
      if (!el) return;

      const maxScroll = el.scrollHeight - el.clientHeight;
      if (maxScroll > 0 && Math.abs(maxScroll - el.scrollTop) > 1) {
        el.scrollTop = maxScroll;
      }
    });

    observer.observe(tailEl);
    return () => observer.disconnect();
  }, [scrollContainerRef, syncIsAtBottom, tailContainerRef]);

  // -------------------------------------------------------------------------
  // Imperative helpers
  // -------------------------------------------------------------------------

  const scrollToBottom = useCallback(
    (behavior: ScrollToOptionsBehavior = 'smooth') => {
      const el = scrollContainerRef.current;
      if (!el) return;

      pendingSizeScrollDeltaRef.current = 0;
      bottomLockedRef.current = true;

      smoothScrollDeadlineRef.current =
        behavior === 'smooth' ? performance.now() + 500 : 0;

      if (behavior === 'smooth') {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      } else {
        el.scrollTop = el.scrollHeight - el.clientHeight;
      }
    },
    [scrollContainerRef, virtualizer]
  );

  const scrollToIndex = useCallback(
    (
      index: number,
      options?: {
        align?: 'start' | 'center' | 'end';
        behavior?: ScrollToOptionsBehavior;
      }
    ) => {
      if (bottomLockedRef.current) {
        bottomLockedRef.current = false;
      }

      virtualizer.scrollToIndex(index, {
        align: options?.align ?? 'start',
        behavior: options?.behavior ?? 'smooth',
      });
    },
    [virtualizer]
  );

  const scrollToPreviousUserMessage = useCallback((): boolean => {
    const scrollEl = scrollContainerRef.current;
    const items = virtualizer.getVirtualItems();
    if (items.length === 0 || rows.length === 0 || !scrollEl) return false;

    const firstVisibleIndex =
      virtualizer.getVirtualItemForOffset(scrollEl.scrollTop)?.index ??
      items[0].index;
    const targetIndex = findPreviousUserMessageIndex(rows, firstVisibleIndex);

    if (targetIndex < 0) return false;

    virtualizer.scrollToIndex(targetIndex, {
      align: 'start',
      behavior: 'smooth',
    });
    return true;
  }, [scrollContainerRef, virtualizer, rows]);

  const checkIsAtBottom = useCallback((): boolean => {
    const el = scrollContainerRef.current;
    if (!el) return true;
    return isNearBottom(el.scrollTop, el.clientHeight, el.scrollHeight);
  }, [scrollContainerRef]);

  const releaseBottomLock = useCallback(() => {
    cancelVirtualizerScrollReconcile(virtualizer);
    if (!bottomLockedRef.current) return;
    bottomLockedRef.current = false;
  }, [virtualizer]);

  const setScrollTopImmediate = useCallback(
    (nextScrollTop: number): number => {
      const el = scrollContainerRef.current;
      if (!el) return 0;

      pendingSizeScrollDeltaRef.current = 0;
      cancelVirtualizerScrollReconcile(virtualizer);
      const clamped = Math.max(0, nextScrollTop);
      el.scrollTop = clamped;
      const actual = el.scrollTop;

      const internal = virtualizer as unknown as VirtualizerInternals;
      internal.scrollOffset = actual;
      internal.scrollAdjustments = 0;
      prevScrollTopRef.current = actual;
      virtualizer.calculateRange();

      return actual;
    },
    [scrollContainerRef, virtualizer]
  );

  const getRowStartOffset = useCallback(
    (index: number): number | null => {
      if (index < 0 || index >= rowsRef.current.length) return null;
      virtualizer.getTotalSize();
      const item = virtualizer.measurementsCache[index];
      return item ? item.start : null;
    },
    [virtualizer]
  );

  const hasPendingMeasurements = useCallback((): boolean => {
    const internal = virtualizer as unknown as VirtualizerInternals;
    return internal.pendingMeasuredCacheIndexes.length > 0;
  }, [virtualizer]);

  // -------------------------------------------------------------------------
  // Row ↔ VirtualItem mapping
  // -------------------------------------------------------------------------

  const rowIndexForVirtualItem = useCallback(
    (item: VirtualItem): number => item.index,
    []
  );

  const rowForVirtualItem = useCallback(
    (item: VirtualItem): ConversationRow | undefined => rows[item.index],
    [rows]
  );

  const measureElement = useCallback(
    (node: Element | null) => {
      virtualizer.measureElement(node);
      if (!node || !virtualizer.isScrolling) return;

      const index = virtualizer.indexFromElement(node);
      if (index < 0) return;
      const row = rowsRef.current[index];
      if (!row) return;

      const internal = virtualizer as unknown as VirtualizerInternals;
      if (internal.itemSizeCache.has(row.semanticKey)) return;

      const height = (node as HTMLElement).offsetHeight;
      if (height > 0 && internal.measurementsCache[index]) {
        virtualizer.resizeItem(index, height);
      }
    },
    [virtualizer]
  );

  // -------------------------------------------------------------------------
  // Return
  // -------------------------------------------------------------------------

  return {
    virtualizer,
    virtualItems,
    totalSize,
    measureElement,
    scrollToBottom,
    scrollToIndex,
    scrollToPreviousUserMessage,
    isAtBottom: isAtBottomState,
    checkIsAtBottom,
    releaseBottomLock,
    setScrollTopImmediate,
    getRowStartOffset,
    hasPendingMeasurements,
    rowIndexForVirtualItem,
    rowForVirtualItem,
  };
}
