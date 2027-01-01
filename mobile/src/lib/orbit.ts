/** Индекс среди доступных вкладок. Входящие и выключенные модули сюда не попадают. */
export function wrap(index: number, count: number) {
  return count > 0 ? ((index % count) + count) % count : -1;
}

export const MAX_STEPS = 3;

export function swipeSteps(dx: number, vx: number, width: number) {
  if (width <= 0 || !Number.isFinite(dx + vx)) return 0;
  const travel = -dx / width;
  const velocity = Math.abs(vx) > 0.3 ? Math.max(-1, Math.min(1, -vx)) : 0;
  return Math.max(-MAX_STEPS, Math.min(MAX_STEPS, Math.round(travel + velocity * 0.8))) || 0;
}
