import type { Project, Wire, Endpoint } from './schema';
import { powerOf, layoutPower, partOf, isStrip, bridgeRun, powerTerminals, MAX_BRIDGE, type PowerItem } from './power';
import { terms, autoColor, alignEps } from './model';
import { hubOfDoor, dropUnneededSupply, doorNeedsPower, placeDoors } from './doors';
import { railSlot, underHubs } from './rail';
import { panelGeo } from './panel';

export const needsContinuous = (e: Endpoint) => e.continuous !== false;
export const needsTriggerPower = (e: Endpoint) => e.triggerPower !== false;

const STRIP_PARTS = ['fuse', 'bk', 'og'];
const END_HARDWARE = ['cover', 'bracket'];

/**
 * Standard power and lock wiring for the given doors, sizing the terminal strip to what they need:
 *  - its own fused output (same 2 A fuse) for each power need: F1P = door 1 continuous power, F1T = its trigger
 *  - its own 0 V terminal for each of those: 0V1P pairs with F1P, 0V1T with F1T
 *  - a TRG terminal for each powered trigger
 *  - a dry trigger goes straight to the hub's LOCK dry NO / COM
 * Without the UPS on the rail only the dry-trigger wiring can be made. Network, reader, battery and AC wiring
 * are left alone. Returns hand-made wires that had to be removed.
 */
export function wireDoors(P: Project, doorIds: string[]): Wire[] {
  const doors = P.eps.filter((e) => e.type === 'door' && doorIds.includes(e.id) && hubOfDoor(P, e))
    .sort((a, b) => +hubOfDoor(P, a)!.slice(3) - +hubOfDoor(P, b)!.slice(3));
  const cfg = powerOf(P), hasUps = cfg.items.some((i) => i.part === 'ups');
  const powered = hasUps ? doors.filter(needsTriggerPower) : [];
  const fuses = hasUps ? doors.flatMap((d) => {
    const n = hubOfDoor(P, d)!.slice(3);
    return [...(needsContinuous(d) ? [{ door: d.id, use: 'P', label: `F${n}P` }] : []), ...(needsTriggerPower(d) ? [{ door: d.id, use: 'T', label: `F${n}T` }] : [])];
  }) : [];

  // wires this function owns
  const doorRef = new Set(doors.flatMap((d) => ['d0', 'd1', 'd2', 'd3'].map((k) => `${d.id}:${k}`)));
  const hubRef = new Set(doors.flatMap((d) => ['t0', 't1'].map((k) => `${hubOfDoor(P, d)}:${k}`)));
  const oldBlocks = hasUps ? cfg.items.filter((i) => STRIP_PARTS.includes(i.part)) : [];
  const stripRef = new Set(oldBlocks.flatMap((i) => [`pwr:k${2 * i.t!}`, `pwr:k${2 * i.t! + 1}`]));
  const owned = (r: string) => doorRef.has(r) || hubRef.has(r) || stripRef.has(r);
  const supplyOut = (r: string) => /^pwr:s[0-3]$/.test(r);
  const standard = (w: Wire) => [[w.a, w.b], [w.b, w.a]].some(([x, y]) =>
    (doorRef.has(x) && (stripRef.has(y) || hubRef.has(y))) || (hubRef.has(x) && stripRef.has(y)) || (stripRef.has(x) && supplyOut(y)));
  const removed = P.wires.filter((w) => owned(w.a) || owned(w.b));
  P.wires = P.wires.filter((w) => !removed.includes(w));
  const custom = removed.filter((w) => !standard(w));

  // rebuild the strip, keeping every other part where it is
  let blocks: { fuse: PowerItem[]; bk: PowerItem[]; og: PowerItem[] } = { fuse: [], bk: [], og: [] };
  if (hasUps) {
    const kept = cfg.items.filter((i) => !STRIP_PARTS.includes(i.part));
    let cut = kept.length;
    while (cut > 0 && END_HARDWARE.includes(kept[cut - 1].part)) cut--;
    const head = kept.slice(0, cut), tail = kept.slice(cut);
    let t = Math.max(-1, ...kept.map((i) => i.t ?? -1)) + 1, n = 0;
    const used = new Set(kept.map((i) => i.id));
    const make = (part: string, count: number) => Array.from({ length: count }, (): PowerItem => { while (used.has('c' + n)) n++; const id = 'c' + n++; return { id, part, t: t++ }; });
    blocks = { fuse: make('fuse', fuses.length).map((b, i) => ({ ...b, label: fuses[i].label })), bk: make('bk', fuses.length).map((b, i) => ({ ...b, label: '0V' + fuses[i].label.slice(1) })), og: make('og', powered.length) };
    const added = [...blocks.fuse, ...blocks.bk, ...blocks.og];
    const anyStrip = added.length > 0 || head.some((i) => isStrip(partOf(i).kind));
    const end = tail.filter((i) => i.part !== 'cover');
    if (anyStrip) { while (used.has('c' + n)) n++; end.unshift(tail.find((i) => i.part === 'cover') ?? { id: 'c' + n++, part: 'cover' }); }
    const next = { items: [...head, ...added, ...end], bridges: cfg.bridges, next: Math.max(cfg.next, t, n) };
    next.bridges = cfg.bridges.filter((b) => { const run = bridgeRun(cfg, b); return run.length > 0 && run.every((i) => kept.includes(i)); });
    for (const [list, color] of [[blocks.fuse, 'red'], [blocks.bk, 'gray']] as const)
      for (let i = 0; i < list.length; i += MAX_BRIDGE) { const run = list.slice(i, i + MAX_BRIDGE); if (run.length > 1) next.bridges.push({ a: run[0].id, b: run[run.length - 1].id, part: color }); }
    P.power = next;
    const keys = new Set(powerTerminals(next).map((x) => 'pwr:' + x.key));
    for (const k of Object.keys(P.labels)) if (k.startsWith('pwr:') && !keys.has(k)) delete P.labels[k];
    // a longer strip moves up if needed, so its terminals stay beside the wire duct
    const length = layoutPower(next).length;
    if (length) P.pos.pwr = railSlot(P, 'pwr', Math.min(P.pos.pwr, panelGeo(P).ductBottom - 8 - length), length) ?? P.pos.pwr;
  }
  alignEps(P);

  const pairs: [string, string][] = [];
  const screw = (b: PowerItem, side: 0 | 1) => `pwr:k${2 * b.t! + side}`; // 0 = supply side, 1 = field side
  for (const d of doors) {
    const hub = hubOfDoor(P, d)!, g = powered.indexOf(d);
    if (fuses.some((f) => f.door === d.id)) {
      const at = (use: string) => fuses.findIndex((f) => f.door === d.id && f.use === use);
      const fused = (use: string) => screw(blocks.fuse[at(use)], 1), neg = (use: string) => screw(blocks.bk[at(use)], 1);
      if (needsContinuous(d)) pairs.push([fused('P'), `${d.id}:d0`], [`${d.id}:d1`, neg('P')]);
      if (g >= 0) pairs.push([`${d.id}:d3`, neg('T')], [fused('T'), `${hub}:t1`], [screw(blocks.og[g], 0), `${hub}:t0`], [`${d.id}:d2`, screw(blocks.og[g], 1)]);
    }
    if (!needsTriggerPower(d)) pairs.push([`${d.id}:d2`, `${hub}:t0`], [`${d.id}:d3`, `${hub}:t1`]);
  }
  // each group of up to four jumpered terminals takes its own UPS output; a third group links on from the one before
  for (const [list, first] of [[blocks.fuse, 0], [blocks.bk, 2]] as const)
    for (let i = 0; i * MAX_BRIDGE < list.length; i++) pairs.push([i < 2 ? `pwr:s${first + i}` : screw(list[(i - 1) * MAX_BRIDGE], 0), screw(list[i * MAX_BRIDGE], 0)]);

  const T = terms(P);
  for (const [a, b] of pairs) {
    if (!T[a] || !T[b]) continue;
    const mine = (r: string) => doorRef.has(r) || hubRef.has(r);
    // keep a colour the user had chosen for the same field or hub terminal
    const before = removed.find((w) => [a, b].filter(mine).some((r) => w.a === r || w.b === r) && !custom.includes(w));
    const lockFeed = [a, b].some((r) => /^hub\d+:t1$/.test(r)) && [a, b].some((r) => r.startsWith('pwr:'));
    P.wires.push({ id: 'w' + P.n++, a, b, color: before?.color ?? (lockFeed ? 'Blue' : autoColor(P, a, b)) });
  }
  return custom;
}

/** The UPS and battery between end brackets; wireDoors adds the terminal strip the doors need. */
export const upsKit = () => ({ items: [{ id: 'b1', part: 'bracket' }, { id: 'bat', part: 'battery' }, { id: 'ups', part: 'ups' }, { id: 'b2', part: 'bracket' }], bridges: [], next: 0 });
/** Battery leads, and the AC cord to the right-hand outlet so it stays clear of the door wiring on the left. */
export function wireSupply(P: Project) {
  const T = terms(P);
  for (const [a, b] of [['pwr:bt0', 'pwr:bat+'], ['pwr:bt1', 'pwr:bat-'], ['pwr:ac', T['out2:r0'] ? 'out2:r0' : 'out1:r0']])
    if (T[a] && T[b] && !P.wires.some((w) => w.a === a || w.b === a)) P.wires.push({ id: 'w' + P.n++, a, b, color: autoColor(P, a, b) });
}

/** Doors that currently have power or lock wiring. */
export const wiredDoors = (P: Project) => P.eps.filter((e) => e.type === 'door' && P.wires.some((w) => [w.a, w.b].some((r) => {
  const [dev, key] = r.split(':');
  return (dev === e.id && /^d[0-3]$/.test(key)) || (dev === hubOfDoor(P, e) && /^t[01]$/.test(key));
}))).map((e) => e.id);

/**
 * Change a door's power options and re-wire to match. Wired doors (and this one) are re-wired together because they
 * share the terminal strip. Returns hand-made wires that were removed, so the editor can ask first.
 */
export function setDoorOptions(P: Project, id: string, o: { continuous?: boolean; triggerPower?: boolean }): Wire[] {
  const door = P.eps.find((e) => e.id === id && e.type === 'door'); if (!door) return [];
  const ids = [...new Set([...wiredDoors(P), id])];
  if (o.continuous !== undefined) { if (o.continuous) delete door.continuous; else door.continuous = false; }
  if (o.triggerPower !== undefined) { if (o.triggerPower) delete door.triggerPower; else door.triggerPower = false; }
  if (!needsContinuous(door)) for (const k of [`${id}:d0`, `${id}:d1`]) { P.wires = P.wires.filter((w) => w.a !== k && w.b !== k); delete P.labels[k]; }
  // the supply comes and goes with the need for it
  const lost = dropUnneededSupply(P);
  if (!powerOf(P).items.length && P.eps.some((e) => ids.includes(e.id) && doorNeedsPower(e))) {
    P.power = upsKit();
    P.pos.pwr = underHubs(P) ?? P.pos.pwr;
    const rest = wireDoors(P, ids);
    wireSupply(P);
    placeDoors(P);
    return [...lost, ...rest];
  }
  const rest = wireDoors(P, ids);
  placeDoors(P);
  return [...lost, ...rest];
}
