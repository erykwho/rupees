"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, WifiOff } from "lucide-react";
import { useNetworkStatus } from "@/components/network-status-provider";
import {
  PULL_REFRESH_HOLD_DISTANCE,
  PULL_THRESHOLD,
  calculatePullDistance,
  classifyInitialPullMove,
  getPullPhase,
  getPullProgress,
  isAtPageTop,
} from "@/lib/pull-to-refresh";
import {
  runPullToRefreshHandlers,
  withSafetyTimeout,
} from "@/lib/pull-to-refresh-bus";
import { cn } from "@/lib/utils";

interface PullToRefreshProps {
  children: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

function hasScrollableParentNotAtTop(target: EventTarget | null): boolean {
  let current: Element | null =
    target instanceof Element
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;

  while (
    current &&
    current !== document.body &&
    current !== document.documentElement
  ) {
    const style = window.getComputedStyle(current);
    const overflowY = style.overflowY;
    const isScrollable = overflowY === "auto" || overflowY === "scroll";
    if (isScrollable && current.scrollTop > 0) {
      return true;
    }
    current = current.parentElement;
  }

  return false;
}

export function PullToRefresh({
  children,
  disabled = false,
  className,
}: PullToRefreshProps) {
  const { isOffline } = useNetworkStatus();
  const router = useRouter();
  const [isRouterRefreshPending, startRefreshTransition] = useTransition();
  const routerRefreshWaitersRef = useRef<Array<() => void>>([]);
  const containerRef = useRef<HTMLDivElement>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [offlineFeedback, setOfflineFeedback] = useState(false);

  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const trackingRef = useRef(false);
  const pullingRef = useRef(false);
  const distanceRef = useRef(0);
  const crossedThresholdRef = useRef(false);
  const refreshingRef = useRef(false);
  const disabledRef = useRef(disabled);
  const offlineRef = useRef(isOffline);

  useEffect(() => {
    offlineRef.current = isOffline;
  }, [isOffline]);

  // Resolve pending soft-refresh waiters once the router transition commits.
  // (Only resolves promises; the resulting state updates run asynchronously.)
  useEffect(() => {
    if (isRouterRefreshPending) return;
    const waiters = routerRefreshWaitersRef.current;
    if (waiters.length === 0) return;
    routerRefreshWaitersRef.current = [];
    waiters.forEach((resolve) => resolve());
  }, [isRouterRefreshPending]);

  /**
   * Soft refresh: re-renders server components via router.refresh() inside a
   * transition (keeping client state and scroll) in parallel with any handlers
   * registered by views, capped by a 12s safety timeout.
   */
  const runSoftRefreshRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    runSoftRefreshRef.current = async () => {
      const routerDone = new Promise<void>((resolve) => {
        routerRefreshWaitersRef.current.push(resolve);
      });
      startRefreshTransition(() => {
        router.refresh();
      });
      await withSafetyTimeout(
        Promise.all([routerDone, runPullToRefreshHandlers()])
      );
    };
  }, [router]);

  useEffect(() => {
    disabledRef.current = disabled;
    if (disabled) {
      trackingRef.current = false;
      pullingRef.current = false;
      distanceRef.current = 0;
    }
  }, [disabled]);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) {
      return;
    }

    let reloadTimeout: number | undefined;

    function resetDrag() {
      trackingRef.current = false;
      pullingRef.current = false;
      crossedThresholdRef.current = false;
      distanceRef.current = 0;
      setIsDragging(false);
      setPullDistance(0);
    }

    function handleTouchStart(event: TouchEvent) {
      if (
        disabledRef.current ||
        refreshingRef.current ||
        event.touches.length !== 1
      ) {
        return;
      }

      if (!isAtPageTop(window.scrollY)) {
        return;
      }

      if (document.body.style.overflow === "hidden") {
        return;
      }

      if (document.documentElement.dataset.dragReordering === "true") {
        return;
      }

      if (hasScrollableParentNotAtTop(event.target)) {
        return;
      }

      const touch = event.touches[0];
      startXRef.current = touch.clientX;
      startYRef.current = touch.clientY;
      trackingRef.current = true;
      pullingRef.current = false;
      crossedThresholdRef.current = false;
      distanceRef.current = 0;
    }

    function handleTouchMove(event: TouchEvent) {
      if (
        !trackingRef.current ||
        disabledRef.current ||
        refreshingRef.current
      ) {
        return;
      }

      if (
        event.defaultPrevented ||
        document.documentElement.dataset.dragReordering === "true"
      ) {
        resetDrag();
        return;
      }

      if (event.touches.length !== 1) {
        resetDrag();
        return;
      }

      const touch = event.touches[0];
      const deltaX = touch.clientX - startXRef.current;
      const deltaY = touch.clientY - startYRef.current;

      if (!pullingRef.current) {
        const decision = classifyInitialPullMove(
          deltaX,
          deltaY,
          window.scrollY
        );
        if (decision === "cancel") {
          trackingRef.current = false;
          return;
        }
        if (decision === "wait") {
          return;
        }
      }

      const nextDistance = calculatePullDistance(deltaY);
      if (nextDistance <= 0) {
        if (pullingRef.current) {
          distanceRef.current = 0;
          setPullDistance(0);
        }
        return;
      }

      if (event.cancelable) {
        event.preventDefault();
      }

      if (!pullingRef.current) {
        pullingRef.current = true;
        setIsDragging(true);
      }

      if (nextDistance >= PULL_THRESHOLD && !crossedThresholdRef.current) {
        crossedThresholdRef.current = true;
        if (typeof navigator !== "undefined" && "vibrate" in navigator) {
          navigator.vibrate(10);
        }
      } else if (nextDistance < PULL_THRESHOLD) {
        crossedThresholdRef.current = false;
      }

      distanceRef.current = nextDistance;
      setPullDistance(nextDistance);
    }

    function handleTouchEnd() {
      if (!trackingRef.current && !pullingRef.current) {
        return;
      }

      const shouldRefresh =
        pullingRef.current &&
        distanceRef.current >= PULL_THRESHOLD &&
        !disabledRef.current &&
        !refreshingRef.current;

      if (shouldRefresh) {
        if (
          offlineRef.current ||
          (typeof navigator !== "undefined" && navigator.onLine === false)
        ) {
          trackingRef.current = false;
          pullingRef.current = false;
          crossedThresholdRef.current = false;
          distanceRef.current = PULL_REFRESH_HOLD_DISTANCE;
          setIsDragging(false);
          setOfflineFeedback(true);
          setPullDistance(PULL_REFRESH_HOLD_DISTANCE);

          reloadTimeout = window.setTimeout(() => {
            setOfflineFeedback(false);
            setPullDistance(0);
            distanceRef.current = 0;
          }, 1400);
          return;
        }

        trackingRef.current = false;
        pullingRef.current = false;
        refreshingRef.current = true;
        distanceRef.current = PULL_REFRESH_HOLD_DISTANCE;
        setIsDragging(false);
        setIsRefreshing(true);
        setPullDistance(PULL_REFRESH_HOLD_DISTANCE);

        void runSoftRefreshRef.current().finally(() => {
          refreshingRef.current = false;
          distanceRef.current = 0;
          setIsRefreshing(false);
          setPullDistance(0);
        });
      } else {
        resetDrag();
      }
    }

    element.addEventListener("touchstart", handleTouchStart, { passive: true });
    element.addEventListener("touchmove", handleTouchMove, { passive: false });
    element.addEventListener("touchend", handleTouchEnd, { passive: true });
    element.addEventListener("touchcancel", handleTouchEnd, { passive: true });

    return () => {
      if (reloadTimeout !== undefined) {
        window.clearTimeout(reloadTimeout);
      }
      element.removeEventListener("touchstart", handleTouchStart);
      element.removeEventListener("touchmove", handleTouchMove);
      element.removeEventListener("touchend", handleTouchEnd);
      element.removeEventListener("touchcancel", handleTouchEnd);
    };
  }, []);

  const effectiveDistance = disabled && !isRefreshing ? 0 : pullDistance;
  const phase = getPullPhase(effectiveDistance, isRefreshing);
  const progress = getPullProgress(effectiveDistance);
  const showIndicator = phase !== "idle" || offlineFeedback;

  const label = offlineFeedback
    ? "Sem internet — dados locais mantidos"
    : phase === "refreshing"
      ? "Atualizando..."
      : phase === "ready"
        ? isOffline
          ? "Sem conexão no momento"
          : "Solte para atualizar"
        : "Puxe para atualizar";

  return (
    <div
      ref={containerRef}
      data-pull-to-refresh="true"
      className={cn("relative flex flex-1 flex-col", className)}
    >
      {/* Floating Pull-to-Refresh indicator */}
      <div
        aria-live="polite"
        className={cn(
          "pointer-events-none fixed inset-x-0 top-[calc(4rem+env(safe-area-inset-top))] z-20 flex justify-center lg:hidden",
          !isDragging && "transition-all duration-200 ease-out"
        )}
        style={{
          opacity: showIndicator ? Math.max(0.25, offlineFeedback ? 1 : progress) : 0,
          transform: showIndicator
            ? `translateY(${Math.max(0, effectiveDistance - 44)}px) scale(${0.92 + (offlineFeedback ? 1 : progress) * 0.08})`
            : "translateY(-16px) scale(0.9)",
        }}
      >
        <div
          className={cn(
            "flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-md backdrop-blur-md transition-colors",
            offlineFeedback
              ? "border-amber-200 bg-amber-50/95 text-amber-800 dark:border-amber-800 dark:bg-amber-950/95 dark:text-amber-200"
              : phase === "ready" || phase === "refreshing"
                ? "border-brand-200 bg-brand-50/95 text-brand-700 dark:border-brand-800 dark:bg-brand-950/95 dark:text-brand-300"
                : "border-slate-200/90 bg-white/95 text-slate-600 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-300"
          )}
        >
          {offlineFeedback ? (
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <RefreshCw
              className={cn(
                "h-3.5 w-3.5 shrink-0",
                phase === "refreshing" && "animate-spin"
              )}
              style={
                phase !== "refreshing"
                  ? { transform: `rotate(${Math.round(progress * 270)}deg)` }
                  : undefined
              }
            />
          )}
          <span>{label}</span>
        </div>
      </div>

      {/* Content shifted smoothly during the gesture */}
      <div
        className={cn(
          "flex flex-1 flex-col",
          !isDragging && "transition-transform duration-200 ease-out"
        )}
        style={
          effectiveDistance > 0
            ? { transform: `translateY(${effectiveDistance}px)` }
            : undefined
        }
      >
        {children}
      </div>
    </div>
  );
}
