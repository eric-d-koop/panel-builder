import type { Block, Project, Term, TermMap, Endpoint } from './schema';
import geometry from '../../../data/panel-geometry.json';
import blocksJson from '../../../data/blocks.json';
import { BlockSchema } from './schema';
import { powerOf, powerTerminals, layoutPower } from './power';

export const GEO = geometry;
export const BLOCKS: Block[] = (blocksJson as unknown[]).map((b) => BlockSchema.parse(b));
export const block = (id: string) => BLOCKS.find((b) => b.id === id)!;

export const PW = geometry.enclosure.dimensionsMm.w; // 362
export const PH = geometry.enclosure.dimensionsMm.h; // 1067
export const RAIL = geometry.rails[0];
export const RC = RAIL.x + RAIL.w / 2;
export const VB = { x: -230, y: -20, w: 850, h: 1110 };
export const PLUG = 24, OUT_W = 114, OUT_H = 12, EP_W = 170, COL_GAP = 8;
export const HUB_W = 174.9, HUB_H = 126;
export const powerLength = (P: Project) => layoutPower(powerOf(P)).length;
/** The DIN rail is shown (and ordered) only once something mounts on it. */
export const hasRail = (P: Project) => hubIds(P).length > 0 || powerLength(P) > 0;
export const COL_L = -EP_W - 30, COL_R = PW + 30;
export const isHub = (dev: string) => /^hub\d+$/.test(dev);
/** Door Hubs on this panel, in number order. */
export const hubIds = (P: Project) => Object.keys(P.pos).filter(isHub).sort((a, b) => +a.slice(3) - +b.slice(3));

export const COLORS: [string, string][] = [
  ['Red', '#d62d20'], ['Black', '#1b1b1b'], ['White', '#f4f4f4'], ['Green', '#1e9e4a'], ['Blue', '#1f6fd1'],
  ['Brown', '#7a4a24'], ['Purple', '#7b3fc4'],
];
export const MANUAL = ['Black', 'Red', 'Brown', 'Blue', 'Green', 'White'];
export const colorHex = (n: string) => (COLORS.find((c) => c[0] === n) || COLORS[1])[1];

export const DOOR_T = ['Power + (continuous)', 'Power − (continuous)', 'Trigger in 1 (+24V)', 'Trigger in 2', 'Reader (PoE)'];
export const epLeft = (e: Endpoint) => e.x + EP_W / 2 < PW / 2;
/** A door's terminals, top to bottom. Keys never change; the two power terminals can be switched off. */
export const doorRows = (e: Endpoint) => DOOR_T.map((name, i) => ({ key: 'd' + i, name: i === 2 && e.triggerPower === false ? 'Trigger in 1' : name })).filter((r) => e.continuous !== false || (r.key !== 'd0' && r.key !== 'd1'));
export const epH = (e: Endpoint) => (e.type === 'outlet' ? OUT_H : e.type === 'door' ? 14 + doorRows(e).length * 11 : 25);
export const hubName = (id: string) => 'Door Hub ' + id.slice(3);
export const epType = (P: Project, dev: string) => P.eps.find((x) => x.id === dev)?.type ?? null;

/** Terminal registry in enclosure millimetres, built from block definitions. */
export function terms(P: Project): TermMap {
  const T: TermMap = {};
  const add = (dev: string, devName: string, key: string, name: string, x: number, y: number) => {
    T[dev + ':' + key] = { id: dev + ':' + key, dev, devName, key, name, x, y } as Term;
  };
  const hub = block('ua-hub-door');
  for (const h of hubIds(P)) {
    const X0 = RC - HUB_W / 2, Y0 = P.pos[h];
    for (const t of hub.terminals) add(h, hubName(h), t.key, t.name, X0 + t.x, Y0 + t.y);
  }
  for (const t of powerTerminals(powerOf(P))) add('pwr', powerOf(P).items.some((i) => i.part === 'ups') ? 'TRIO UPS assembly' : 'Power assembly', t.key, t.name, RC + t.x, P.pos.pwr + t.y);
  for (const e of P.eps) {
    if (e.type === 'outlet') { add(e.id, e.name, 'r0', 'Receptacle 1', e.x + 34, e.y); add(e.id, e.name, 'r1', 'Receptacle 2', e.x + 80, e.y); continue; }
    const px = epLeft(e) ? e.x + EP_W - 4 : e.x + 4;
    if (e.type === 'door') doorRows(e).forEach((r, i) => add(e.id, e.name, r.key, r.name, px, e.y + 14 + (i + 0.5) * 11));
    else add(e.id, e.name, 'port', '', px, e.y + 14 + 5.5); // a generic switch: its one connection is unnamed
  }
  return T;
}

export const isCord = (P: Project, w: { a: string; b: string }, T: TermMap) =>
  [T[w.a], T[w.b]].some((t) => t && ((t.dev === 'pwr' && /(^|-)ac$/.test(t.key)) || epType(P, t.dev) === 'outlet'));
export const isNet = (P: Project, w: { a: string; b: string }, T: TermMap) =>
  [T[w.a], T[w.b]].some((t) => t && (epType(P, t.dev) === 'net' || /PoE/.test(t.name)));

/** "Device · terminal", or just the device when its connection has no name. */
export const termText = (t: { devName: string; name: string }, sep = ' · ') => [t.devName, t.name].filter(Boolean).join(sep);

/** Colour rules (spec 5.2): AC always black, network always purple, else limited palette; legacy -> white. */
export function wireColor(P: Project, w: { a: string; b: string; color: string }, T: TermMap): string {
  if (isCord(P, w, T)) return 'Black';
  if (isNet(P, w, T)) return 'Purple';
  return MANUAL.includes(w.color) ? w.color : 'White';
}

export function autoColor(P: Project, a: string, b: string): string {
  const T = terms(P), n = [T[a], T[b]].map((t) => (t ? t.name : '')).join(' | ');
  if (/AC in|receptacle/i.test(n)) return 'Black';
  if (/PoE/.test(n) || [T[a], T[b]].some((t) => t && epType(P, t.dev) === 'net')) return 'Purple';
  if (/Trigger in 2/.test(n)) return 'Brown';
  if (/TRG|Trigger in 1/.test(n)) return 'Blue';
  if (/NO\b|NC\b/.test(n) && !/COM/.test(n)) return 'White';
  if (/−|0V/.test(n)) return 'Black';
  return 'Red';
}

/** Endpoint columns: snap to side column, stack with an 8 mm gap. */
export function alignEps(P: Project, moved?: Endpoint) {
  for (const left of [true, false]) {
    const g = P.eps.filter((e) => e.type !== 'outlet' && epLeft(e) === left);
    g.forEach((e) => { e.x = left ? COL_L : COL_R; });
    g.sort((a, b) => (a.y - b.y) || (a === moved ? -1 : b === moved ? 1 : 0));
    let y = -Infinity;
    for (const e of g) { e.y = Math.round(Math.max(e.y, y, 0)); y = e.y + epH(e) + COL_GAP; }
  }
}
