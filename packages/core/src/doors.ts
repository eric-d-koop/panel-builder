import type { Project, Endpoint } from './schema';
import { HUB_H, COL_L, COL_R, hubIds, powerLength, epH, epLeft, alignEps } from './model';
import { panelGeo, type PanelSize } from './panel';
import { RAIL_GAP, underHubs, powerIsDocked } from './rail';
import { emptyPower, powerOf } from './power';
import type { Wire } from './schema';

/** A new panel: enclosure and wire duct, plus the two by-others receptacles at the bottom. */
export const emptyProject = (size: PanelSize = '42'): Project => {
  const geo = panelGeo({ size });
  return {
    v: 1, size, pos: { pwr: geo.powerY }, labels: {}, wires: [], n: 1, tidy: true, power: emptyPower(),
    eps: [
      { id: 'out1', type: 'outlet', name: 'Panel duplex 1', x: 23, y: geo.outletY, v2: true },
      { id: 'out2', type: 'outlet', name: 'Panel duplex 2', x: 225, y: geo.outletY, v2: true },
    ],
  };
};

/** The hub paired with a door. Older projects have no link, so door1 pairs with hub1, door2 with hub2. */
export function hubOfDoor(P: Project, door: Endpoint): string | null {
  const id = door.hub ?? (/^door(\d+)$/.test(door.id) ? 'hub' + door.id.slice(4) : null);
  return id && id in P.pos ? id : null;
}

const GAP = RAIL_GAP;
/** First free position on the rail for a hub, top down. Null when it does not fit. */
export function freeHubSlot(P: Project): number | null {
  const taken = hubIds(P).map((h) => [P.pos[h], P.pos[h] + HUB_H]);
  const len = powerLength(P);
  if (len) taken.push([P.pos.pwr, P.pos.pwr + len]);
  const { rail } = panelGeo(P);
  for (let y = 105; y + HUB_H <= rail.y + rail.h; y += 0.5)
    if (taken.every(([a, b]) => y + HUB_H + GAP <= a || y >= b + GAP)) return y;
  return null;
}

/** Adds a door and its Door Hub together (1:1). Returns null, changing nothing, if the panel cannot take another. */
export function addDoor(P: Project): string | null {
  // new doors join the column the others are in
  const column = P.eps.some((e) => e.type === 'door' && epLeft(e)) ? COL_L : COL_R;
  const geo = panelGeo(P);
  if (geo.size === '28' && hubIds(P).length >= geo.maxDoors) return null;
  // when the power assembly is following the hubs, the new hub goes under the last one and the assembly moves down
  let y: number | null = null;
  const len = powerLength(P);
  if (len && powerIsDocked(P)) {
    const at = underHubs(P) ?? 105, below = at + HUB_H + GAP;
    if (below + len <= geo.rail.y + geo.rail.h) { y = at; P.pos.pwr = below; }
  }
  y ??= freeHubSlot(P);
  if (y === null) return null;
  let h = 1; while (`hub${h}` in P.pos) h++;
  const id = 'ep' + P.n++;
  const endY = Math.min(geo.vb.y + geo.vb.h - 70, P.eps.filter((e) => e.type !== 'outlet' && !epLeft(e)).reduce((m, e) => Math.max(m, e.y + epH(e)), 100) + 14);
  P.pos['hub' + h] = y;
  P.eps.push({ id, type: 'door', name: 'Door ' + h, x: column, y: endY, hub: 'hub' + h });
  if (column === COL_L) placeDoors(P); else alignEps(P);
  return id;
}

/** Removes an endpoint; a door takes its hub with it. Their wires and labels go too. */
export function removeEndpoint(P: Project, id: string) {
  const e = P.eps.find((x) => x.id === id); if (!e) return;
  const gone = [id];
  const hub = e.type === 'door' ? hubOfDoor(P, e) : null;
  if (hub) {
    const follow = powerLength(P) > 0 && powerIsDocked(P);
    gone.push(hub); delete P.pos[hub];
    const y = underHubs(P);
    if (follow && y !== null) P.pos.pwr = y;
  }
  const hit = (ref: string) => gone.includes(ref.split(':')[0]);
  P.eps = P.eps.filter((x) => x.id !== id);
  P.wires = P.wires.filter((w) => !hit(w.a) && !hit(w.b));
  for (const k of Object.keys(P.labels)) if (hit(k)) delete P.labels[k];
  if (e.type === 'door') dropUnneededSupply(P);
}

/** A door needs the panel's supply for continuous power or for a powered trigger. Hubs run on PoE. */
export const doorNeedsPower = (e: Endpoint) => e.continuous !== false || e.triggerPower !== false;

const KIT = ['bracket', 'battery', 'ups', 'fuse', 'bk', 'og', 'cover'];
/**
 * Takes the UPS kit off the panel when there are doors and none of them needs power. An assembly with custom parts is
 * left alone. Returns hand-made wires that went with it.
 */
export function dropUnneededSupply(P: Project): Wire[] {
  const doors = P.eps.filter((e) => e.type === 'door'), items = powerOf(P).items;
  if (!doors.length || doors.some(doorNeedsPower) || !items.length || !items.every((i) => KIT.includes(i.part))) return [];
  const on = P.wires.filter((w) => w.a.startsWith('pwr:') || w.b.startsWith('pwr:'));
  const usual = (a: string, b: string) => (/^pwr:(bt\d|bat[+-])$/.test(a) && /^pwr:(bt\d|bat[+-])$/.test(b)) || (a === 'pwr:ac' && /^out\d+:/.test(b))
    || (/^pwr:k\d+$/.test(a) && (/^pwr:s[0-3]$/.test(b) || /^hub\d+:t[01]$/.test(b) || doors.some((d) => b.startsWith(d.id + ':'))));
  const custom = on.filter((w) => !usual(w.a, w.b) && !usual(w.b, w.a));
  P.wires = P.wires.filter((w) => !on.includes(w));
  for (const k of Object.keys(P.labels)) if (k.startsWith('pwr:')) delete P.labels[k];
  P.power = emptyPower();
  return custom;
}

/**
 * Puts every door box beside what it connects to: doors needing power stack beside the power assembly (never below
 * the wire duct), doors that need none sit beside their own hub. Each box stays in the column it is in.
 */
export function placeDoors(P: Project) {
  const geo = panelGeo(P), GAPY = 23, length = powerLength(P);
  const doors = P.eps.filter((e) => e.type === 'door').sort((a, b) => +(hubOfDoor(P, a)?.slice(3) ?? 99) - +(hubOfDoor(P, b)?.slice(3) ?? 99));
  for (const left of [true, false]) {
    const here = doors.filter((e) => epLeft(e) === left);
    const bySupply = here.filter((e) => !hubOfDoor(P, e) || (length > 0 && doorNeedsPower(e)));
    // 73 keeps the trigger terminals within the duct beside the top hub
    for (const e of here) if (!bySupply.includes(e)) e.y = Math.max(73, P.pos[hubOfDoor(P, e)!] - epH(e) + 4);
    if (!bySupply.length) continue;
    const stack = bySupply.reduce((m, e) => m + epH(e), 0) + (bySupply.length - 1) * GAPY;
    const middle = length ? P.pos.pwr + length / 2 : geo.h / 2;
    let y = Math.round(Math.min(middle - stack / 2, geo.ductBottom - 8 - stack));
    for (const e of bySupply) { e.y = y; y += epH(e) + GAPY; }
  }
  alignEps(P);
}
