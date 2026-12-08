import type { Project } from './schema';
import { panelGeo } from './panel';
import { HUB_H, hubIds, powerLength } from './model';

/** Smallest clearance between two devices on the rail: room for the wiring channels above and below a hub. */
export const RAIL_GAP = 25;

/** The position directly under the last hub, or null when there are no hubs. */
export function underHubs(P: Project): number | null {
  const hubs = hubIds(P);
  return hubs.length ? Math.max(...hubs.map((h) => P.pos[h])) + HUB_H + RAIL_GAP : null;
}
/** True when the power assembly is following the hubs (directly under them, or there are none yet). */
export function powerIsDocked(P: Project): boolean {
  const y = underHubs(P);
  return y === null || Math.abs(P.pos.pwr - y) < 0.6;
}

/**
 * Where `dev` can sit: the position nearest `wanted` that stays on the rail and overlaps nothing else.
 * A drag therefore stops against its neighbour, or hops past it once there is room on the far side.
 * Returns null when a device of this length fits nowhere.
 */
export function railSlot(P: Project, dev: string, wanted: number, length: number): number | null {
  const { rail } = panelGeo(P), top = rail.y, bottom = rail.y + rail.h;
  const others = hubIds(P).filter((h) => h !== dev).map((h) => [P.pos[h], P.pos[h] + HUB_H]);
  const len = powerLength(P);
  if (dev !== 'pwr' && len) others.push([P.pos.pwr, P.pos.pwr + len]);
  others.sort((a, b) => a[0] - b[0]);

  // free stretches of rail, as the range of allowed top positions for this device
  const ranges: [number, number][] = [];
  let from = top;
  for (const [a, b] of others) { ranges.push([from, a - RAIL_GAP - length]); from = Math.max(from, b + RAIL_GAP); }
  ranges.push([from, bottom - length]);

  let best: number | null = null;
  for (const [lo, hi] of ranges) {
    if (hi < lo - 1e-6) continue;
    const y = Math.min(hi, Math.max(lo, wanted));
    if (best === null || Math.abs(y - wanted) < Math.abs(best - wanted)) best = y;
  }
  return best === null ? null : +best.toFixed(3);
}
