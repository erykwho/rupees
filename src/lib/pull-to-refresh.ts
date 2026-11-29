export const PULL_DEAD_ZONE = 8;
export const PULL_THRESHOLD = 68;
export const PULL_MAX_DISTANCE = 104;
export const PULL_REFRESH_HOLD_DISTANCE = 56;
export const PULL_TOP_SCROLL_TOLERANCE = 1;
export const PULL_UPWARD_CANCEL_THRESHOLD = -2;

export type PullPhase = "idle" | "pulling" | "ready" | "refreshing";
export type InitialPullMoveDecision = "wait" | "pull" | "cancel";

/**
 * Checks whether the viewport is effectively scrolled to the top, tolerating
 * subpixel scroll offsets on high-DPI mobile screens and negative elastic bounce.
 */
export function isAtPageTop(scrollY: number): boolean {
  return Number.isFinite(scrollY) && scrollY <= PULL_TOP_SCROLL_TOLERANCE;
}

/**
 * Classifies touch movement before pull-to-refresh engages so tiny finger jitter
 * inside the dead zone does not abort a valid downward pull, while genuine upward
 * scrolling or horizontal swiping cancels immediately.
 */
export function classifyInitialPullMove(
  deltaX: number,
  deltaY: number,
  scrollY: number
): InitialPullMoveDecision {
  if (
    !Number.isFinite(deltaX) ||
    !Number.isFinite(deltaY) ||
    !Number.isFinite(scrollY)
  ) {
    return "cancel";
  }

  if (!isAtPageTop(scrollY)) {
    return "cancel";
  }

  if (deltaY < PULL_UPWARD_CANCEL_THRESHOLD) {
    return "cancel";
  }

  const absX = Math.abs(deltaX);
  const absY = Math.abs(deltaY);

  if (absX > PULL_DEAD_ZONE && absX > absY) {
    return "cancel";
  }

  if (deltaY <= PULL_DEAD_ZONE) {
    return "wait";
  }

  if (absX > absY) {
    return "cancel";
  }

  return "pull";
}

/**
 * Converte o deslocamento bruto do dedo (deltaY em px) em uma distância visual
 * amortecida com curva elástica (rubber-band), respeitando a dead-zone e o limite máximo.
 */
export function calculatePullDistance(rawDeltaY: number): number {
  if (!Number.isFinite(rawDeltaY) || rawDeltaY <= PULL_DEAD_ZONE) {
    return 0;
  }

  const effectiveDelta = rawDeltaY - PULL_DEAD_ZONE;
  const damped = PULL_MAX_DISTANCE * (1 - Math.exp(-effectiveDelta / 140));
  return Math.min(PULL_MAX_DISTANCE, Math.max(0, damped));
}

/**
 * Retorna a fase atual do gesto de Pull-to-Refresh.
 */
export function getPullPhase(distance: number, isRefreshing: boolean): PullPhase {
  if (isRefreshing) {
    return "refreshing";
  }
  if (distance >= PULL_THRESHOLD) {
    return "ready";
  }
  if (distance > 0) {
    return "pulling";
  }
  return "idle";
}

/**
 * Progresso normalizado [0, 1] até o limiar de atualização.
 */
export function getPullProgress(distance: number): number {
  if (!Number.isFinite(distance) || distance <= 0) {
    return 0;
  }
  return Math.min(1, distance / PULL_THRESHOLD);
}
