import { z } from 'zod';

/**
 * Configurable power assembly: an ordered list of DIN parts plus plug-in bridges.
 * Terminal keys never depend on position: terminal blocks carry a permanent number `t` (keys k{2t}, k{2t+1}),
 * so reordering parts can never move a wire to a different terminal.
 */
export const KINDS = ['bracket', 'battery', 'ups', 'psu', 'fuse', 'terminal', 'cover'] as const;
export type Kind = (typeof KINDS)[number];

export const PowerItemSchema = z.object({
  id: z.string(),
  part: z.string(), // catalog id, or 'custom'
  t: z.number().int().min(0).optional(),
  label: z.string().optional(),
  fuse: z.boolean().optional(), // fuse terminal has a fuse inserted (default true)
  custom: z.object({ kind: z.enum(['psu', 'terminal', 'fuse', 'bracket', 'cover']), manufacturer: z.string(), pn: z.string(), desc: z.string(), width: z.number().positive().max(300) }).optional(),
});
export const BridgeSchema = z.object({ a: z.string(), b: z.string(), part: z.enum(['red', 'gray']) });
export const PowerSchema = z.object({ items: z.array(PowerItemSchema), bridges: z.array(BridgeSchema), next: z.number().int() });
export type PowerItem = z.infer<typeof PowerItemSchema>;
export type PowerConfig = z.infer<typeof PowerSchema>;

export interface Part { kind: Kind; name: string; width: number; manufacturer: string; pn: string; desc: string; color?: 'bk' | 'og'; label?: string }
const PX = 'Phoenix Contact';
/** Only parts with part numbers from the project data. Anything else is entered as a custom part. */
export const CATALOG: Record<string, Part> = {
  ups: { kind: 'ups', name: 'TRIO3 UPS 24 V 5 A', width: 68, manufacturer: PX, pn: '1359613', desc: 'TRIO3-UPS/1AC/24DC/5 UPS with power supply' },
  battery: { kind: 'battery', name: 'TRIO battery 1.2 Ah', width: 52, manufacturer: PX, pn: '1394729', desc: 'TRIO-BAT/PB/24DC/1.2AH battery module' },
  fuse: { kind: 'fuse', name: 'Fuse terminal UT 4-HESI', width: 6.2, manufacturer: PX, pn: '3046032', desc: 'UT 4-HESI (5X20) fuse terminal block', label: 'F' },
  bk: { kind: 'terminal', name: 'Feed-through UT 4 black', width: 6.2, manufacturer: PX, pn: '3045143', desc: 'UT 4 BK feed-through terminal', color: 'bk', label: '0V' },
  og: { kind: 'terminal', name: 'Feed-through UT 4 orange', width: 6.2, manufacturer: PX, pn: '3045101', desc: 'UT 4 OG feed-through terminal', color: 'og', label: 'TRG' },
  cover: { kind: 'cover', name: 'End cover D-UT 2,5/10', width: 2.2, manufacturer: PX, pn: '3047028', desc: 'D-UT 2,5/10 end cover' },
  bracket: { kind: 'bracket', name: 'End bracket CLIPFIX 35-5', width: 5.15, manufacturer: PX, pn: '3022276', desc: 'CLIPFIX 35-5 end bracket' },
};
export const FUSE_PART = { manufacturer: 'Littelfuse', pn: '0477002.MXP', desc: 'Fuse 5 x 20 mm ceramic, 2 A slow-blow (Digi-Key F2987-ND)' };
/** Plug-in bridges by colour and number of positions (6.2 mm pitch). */
export const BRIDGE_PARTS = {
  red: { 2: '3030336', 3: '3030242', 4: '3030255' },
  gray: { 2: '3032237', 3: '3032240', 4: '3032279' },
} as const;
export const MAX_BRIDGE = 4;
export const bridgePart = (color: 'red' | 'gray', positions: number) => {
  const n = positions as 2 | 3 | 4;
  return { manufacturer: PX, pn: BRIDGE_PARTS[color][n], desc: `FBS ${n}-6${color === 'gray' ? ' GY' : ''} plug-in bridge, ${color}` };
};
/** The items a bridge covers, in rail order (empty if its ends are no longer a valid run). */
export function bridgeRun(c: PowerConfig, b: { a: string; b: string }): PowerItem[] {
  const i = c.items.findIndex((x) => x.id === b.a), j = c.items.findIndex((x) => x.id === b.b);
  const run = i >= 0 && j > i ? c.items.slice(i, j + 1) : [];
  return run.length >= 2 && run.length <= MAX_BRIDGE && run.every((x) => isStrip(partOf(x).kind)) ? run : [];
}

export function partOf(i: PowerItem): Part {
  if (i.part !== 'custom') return CATALOG[i.part] ?? CATALOG.bracket;
  const c = i.custom!;
  return { kind: c.kind, name: c.desc || c.pn, width: c.width, manufacturer: c.manufacturer, pn: c.pn, desc: c.desc, color: 'bk', label: c.kind === 'fuse' ? 'F' : '' };
}
export const isStrip = (k: Kind) => k === 'fuse' || k === 'terminal';

/** The reference assembly. Used when a project has no `power` of its own. */
export function standardPower(): PowerConfig {
  const strip = ['fuse', 'fuse', 'bk', 'bk', 'og', 'og'].map((part, t) => ({ id: 'x' + t, part, t }));
  return {
    items: [{ id: 'b1', part: 'bracket' }, { id: 'bat', part: 'battery' }, { id: 'ups', part: 'ups' }, ...strip, { id: 'c1', part: 'cover' }, { id: 'b2', part: 'bracket' }],
    bridges: [{ a: 'x0', b: 'x1', part: 'red' }, { a: 'x2', b: 'x3', part: 'gray' }],
    next: 6,
  };
}
export const emptyPower = (): PowerConfig => ({ items: [], bridges: [], next: 0 });
export const powerOf = (p: { power?: PowerConfig }): PowerConfig => p.power ?? standardPower();

export interface Placed { item: PowerItem; part: Part; start: number; end: number; no?: number; label: string }
const START = 1.25; // the first part's offset from the assembly origin (matches the reference drawing)
export function layoutPower(c: PowerConfig): { placed: Placed[]; length: number } {
  let y = START, no = 0, fuses = 0;
  const placed = c.items.map((item): Placed => {
    const part = partOf(item), start = y; y = +(y + part.width).toFixed(3);
    if (part.kind === 'fuse') fuses++;
    const auto = part.kind === 'fuse' ? 'F' + fuses : part.label ?? '';
    return { item, part, start, end: y, no: isStrip(part.kind) ? ++no : undefined, label: item.label ?? auto };
  });
  return { placed, length: c.items.length ? y : 0 };
}

export interface PowerTerm { key: string; name: string; group: string; role: '+24' | '0V' | 'signal' | 'ac' | 'battery'; x: number; y: number }
/** Terminals in the assembly frame: x from the rail centre line, y down from the assembly origin. */
export function powerTerminals(c: PowerConfig): PowerTerm[] {
  const out: PowerTerm[] = [];
  const add = (key: string, name: string, group: string, role: PowerTerm['role'], x: number, y: number) => out.push({ key, name, group, role, x, y: +y.toFixed(3) });
  for (const p of layoutPower(c).placed) {
    const s = p.start;
    if (p.part.kind === 'battery') {
      add('bat+', 'Battery +', 'battery_connector', 'battery', -68.3, s + 21);
      add('bat-', 'Battery −', 'battery_connector', 'battery', -68.3, s + 31);
    } else if (p.part.kind === 'ups') {
      add('ac', 'AC in (L / N / PE)', 'ups_ac_in', 'ac', -39.6, s + 25.6);
      add('bt0', '4.1 Bat +', 'ups_battery', 'battery', -39.25, s + 51.6);
      add('bt1', '4.2 Bat −', 'ups_battery', 'battery', -47.75, s + 51.6);
      const names = ['2.1 Out +', '2.2 Out +', '2.3 Out −', '2.4 Out −', '3.1 DC OK', '3.2 Bat-Mode', '3.3 Bat-Service', '3.4 Alarm', '3.5 Ready', '3.6 Bat-Start', '3.7 Remote', '3.8 Temp', '3.9 Temp'];
      const xs = [55.94, 50.22, 44.5, 38.78, 33.06, 27.34, 21.62, 15.9, 10.18];
      names.forEach((n, i) => add('s' + i, n, i < 4 ? 'ups_output' : 'ups_signal', i < 2 ? '+24' : i < 4 ? '0V' : 'signal', xs[i < 9 ? i : i - 9], s + (i < 9 ? 51.6 : 58.9)));
    } else if (p.part.kind === 'psu') {
      // custom power supply: generic AC input and two + / two − outputs
      const id = p.item.id;
      add(`${id}-ac`, 'AC in (L / N / PE)', 'ups_ac_in', 'ac', -18, s + p.part.width / 2);
      ['+ 1', '+ 2', '− 1', '− 2'].forEach((n, i) => add(`${id}-o${i}`, `Out ${n}`, 'ups_output', i < 2 ? '+24' : '0V', 24 - i * 6, s + p.part.width / 2));
    } else if (isStrip(p.part.kind)) {
      const t = p.item.t ?? 0, y = s + p.part.width / 2, fuse = p.part.kind === 'fuse', n = p.no!, lab = p.label || 'Terminal';
      const group = fuse ? p.label : p.part.color === 'og' || /trg/i.test(lab) ? `TRG_${n}` : /0\s*v|−|neg/i.test(lab) ? `0V_${n}` : `T_${n}`;
      const role: PowerTerm['role'] = fuse ? '+24' : group.startsWith('0V') ? '0V' : 'signal';
      add('k' + 2 * t, `${n} · ${lab} ${fuse ? 'in' : 'A'}`, group, role, fuse ? 22 : 16.6, y);
      add('k' + (2 * t + 1), `${n} · ${lab} ${fuse ? 'out' : 'B'}`, group, role, fuse ? -10 : -13, y);
    }
  }
  return out;
}

/* ---------- editing (pure; each returns a new config) ---------- */
const copy = (c: PowerConfig): PowerConfig => JSON.parse(JSON.stringify(c));
/** One UPS and one battery per assembly: their terminal keys are fixed. */
export const canAdd = (c: PowerConfig, part: string) => !((part === 'ups' || part === 'battery') && c.items.some((i) => i.part === part));
export function addItem(c: PowerConfig, part: string, custom?: PowerItem['custom']): PowerConfig {
  if (!canAdd(c, part)) return c;
  const n = copy(c), item: PowerItem = { id: 'p' + n.next, part, ...(custom ? { custom } : {}) };
  const kind = partOf(item).kind;
  if (isStrip(kind)) item.t = Math.max(-1, ...n.items.map((i) => i.t ?? -1), n.next - 1) + 1; // never reuse a number
  n.next = Math.max(n.next + 1, (item.t ?? 0) + 1);
  // keep a trailing end bracket / end cover at the end
  let at = n.items.length;
  const tail = (i: PowerItem) => ['bracket', 'cover'].includes(partOf(i).kind);
  if (kind !== 'bracket') while (at > 1 && tail(n.items[at - 1]) && !(kind === 'cover' && partOf(n.items[at - 1]).kind === 'cover')) at--;
  n.items.splice(at, 0, item);
  return n;
}
export function removeItem(c: PowerConfig, id: string): PowerConfig {
  const n = copy(c);
  // removing any terminal under a bridge removes that bridge: it would be the wrong length
  n.bridges = n.bridges.filter((q) => !bridgeRun(c, q).some((x) => x.id === id));
  n.items = n.items.filter((i) => i.id !== id); return pruneBridges(n);
}
export function moveItem(c: PowerConfig, id: string, by: -1 | 1): PowerConfig {
  const n = copy(c), i = n.items.findIndex((x) => x.id === id), j = i + by;
  if (i < 0 || j < 0 || j >= n.items.length) return c;
  // a move that changes what sits under a bridge removes that bridge
  const before = n.bridges.map((q) => bridgeRun(n, q).map((x) => x.id).join());
  [n.items[i], n.items[j]] = [n.items[j], n.items[i]];
  n.bridges = n.bridges.filter((q, k) => bridgeRun(n, q).map((x) => x.id).join() === before[k]);
  return n;
}
/** A bridge covers 2 to 4 terminals that sit next to each other, none of them already bridged. */
export function canBridge(c: PowerConfig, a: string, b: string) {
  const ids = bridgeRun(c, { a, b }).map((x) => x.id);
  return ids.length > 0 && !c.bridges.some((q) => bridgeRun(c, q).some((x) => ids.includes(x.id)));
}
/** Drop bridges whose run was broken by a move or removal. */
export const pruneBridges = (c: PowerConfig): PowerConfig => ({ ...c, bridges: c.bridges.filter((q) => bridgeRun(c, q).length > 0) });
export function setBridge(c: PowerConfig, a: string, b: string, part: 'red' | 'gray' | null): PowerConfig {
  const n = copy(c); n.bridges = n.bridges.filter((q) => q.a !== a);
  if (part && canBridge(n, a, b)) n.bridges.push({ a, b, part });
  return n;
}
/** Wires attached to terminals that a new config no longer has. */
export function orphanedByPower(wires: { id: string; a: string; b: string }[], next: PowerConfig): string[] {
  const keys = new Set(powerTerminals(next).map((t) => 'pwr:' + t.key));
  return wires.filter((w) => [w.a, w.b].some((r) => r.startsWith('pwr:') && !keys.has(r))).map((w) => w.id);
}
