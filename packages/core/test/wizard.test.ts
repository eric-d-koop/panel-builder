import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ProjectSchema, wizardProject, validate, computeBom, terms, routes, wiresOverForeignTerminals, buildSheets, doorKey, hubIds, addDoor, panelGeo, layoutPower, emptyProject, powerTerminals, powerOf, epH, autoColor, HUB_H, type PanelSize } from '../src/index';

const ref = () => ProjectSchema.parse(JSON.parse(readFileSync('data/reference-project.json', 'utf8')));
const pairs = (w: { a: string; b: string }[]) => w.map((x) => [x.a, x.b].sort().join(' ~ ')).sort();
const cases: [PanelSize, number][] = [['28', 1], ['28', 2], ['42', 1], ['42', 2], ['42', 3], ['42', 4]];

describe('wizard', () => {
  it('2 doors follows the reference pattern, with a separate fuse for each power need', () => {
    const p = wizardProject({ size: '42', doors: 2 });
    const named = (q: typeof p) => {
      const group = new Map(powerTerminals(powerOf(q)).map((x) => ['pwr:' + x.key, x.group.replace(/_\d+$/, '').replace(/^F\d[PT]?$/, 'F').replace(/^0V.*/, '0V')]));
      return q.wires.map((w) => [w.a, w.b].map((r) => (r.startsWith('pwr:k') ? group.get(r)! : r.replace('out2:', 'out1:'))).sort().join(' ~ ')).sort();
    };
    const want = named(ref()), got = named(p);
    // same connections as the reference; only which fuse each one lands on differs
    expect(got).toEqual(want);
    expect(p.power!.items.filter((i) => i.part === 'fuse').map((i) => i.label)).toEqual(['F1P', 'F1T', 'F2P', 'F2T']);
    const group = new Map(powerTerminals(p.power!).map((x) => ['pwr:' + x.key, x.group]));
    const to = (r: string) => { const w = p.wires.find((x) => x.a === r || x.b === r)!; return group.get(w.a === r ? w.b : w.a); };
    expect([to('door1:d0'), to('hub1:t1'), to('door2:d0'), to('hub2:t1')]).toEqual(['F1P', 'F1T', 'F2P', 'F2T']);
    const q = (pn: string) => computeBom(p).find((r) => r.pn === pn)?.qty ?? 0;
    expect([q('3046032'), q('0477002.MXP'), q('3045143'), q('3045101'), q('3030255'), q('3032279')]).toEqual([4, 4, 4, 2, 1, 1]);
    expect(p.power!.items.filter((i) => i.part === 'bk').map((i) => i.label)).toEqual(['0V1P', '0V1T', '0V2P', '0V2T']);
  });
  it.each(cases)('%s inch, %i door(s): complete, clean, on the rail, nothing crossing a terminal', (size, doors) => {
    const p = ProjectSchema.parse(wizardProject({ size, doors })), T = terms(p), geo = panelGeo(p);
    expect(p.wires).toHaveLength(doors * 8 + 5 + (doors > 2 ? 2 : 0)); // 5+ fuses / commons need a second feed each
    for (const w of p.wires) { expect(T[w.a], w.a).toBeDefined(); expect(T[w.b], w.b).toBeDefined(); }
    expect(validate(p)).toEqual([]);
    // door boxes: inside the duct's height, and centred beside the power assembly when there is room
    const boxes = p.eps.filter((e) => e.type === 'door');
    expect(Math.max(...boxes.map((e) => e.y + epH(e)))).toBeLessThanOrEqual(geo.ductBottom);
    const mid = (boxes[0].y + boxes[boxes.length - 1].y + epH(boxes[boxes.length - 1])) / 2;
    expect(mid).toBeLessThanOrEqual(p.pos.pwr + layoutPower(p.power!).length / 2 + 1);
    for (const e of p.eps) { expect(e.y, e.name).toBeGreaterThanOrEqual(geo.vb.y); expect(e.y + epH(e), e.name).toBeLessThanOrEqual(geo.vb.y + geo.vb.h); }
    expect(hubIds(p)).toHaveLength(doors);
    expect(p.pos['hub' + doors] + HUB_H).toBeLessThan(p.pos.pwr);
    expect(p.pos.pwr + layoutPower(p.power!).length).toBeLessThanOrEqual(geo.ductBottom);
    expect(wiresOverForeignTerminals(p, T, routes(p, T))).toEqual([]);
    for (const s of buildSheets(p, '2026-01-01')) expect(s.inner).not.toMatch(/NaN|undefined|>\?</);
    expect(doorKey(p).map((d) => d.nos)).toEqual(Array.from({ length: doors }, (_, i) => [2 * i + 1, 2 * i + 2, 2 * doors + 2 * i + 1, 2 * doors + 2 * i + 2, 4 * doors + i + 1]));
  });
  it.each([[1, ['3030336'], ['3032237']], [2, ['3030255'], ['3032279']], [3, ['3030255', '3030336'], ['3032279', '3032237']], [4, ['3030255', '3030255'], ['3032279', '3032279']]] as const)('%i door(s): all fuses and negatives jumpered, one 2 A fuse per power need', (doors, red, gray) => {
    const p = wizardProject({ size: '42', doors }), bom = computeBom(p);
    expect(p.power!.bridges.filter((b) => b.part === 'red').length).toBe(red.length);
    for (const pn of new Set(red)) expect(bom.find((r) => r.pn === pn)!.qty).toBe(red.filter((x) => x === pn).length);
    for (const pn of new Set(gray)) expect(bom.find((r) => r.pn === pn)!.qty).toBe(gray.filter((x) => x === pn).length);
    expect(bom.find((r) => r.pn === '3045143')!.qty).toBe(doors * 2);
    const negFed = new Set(p.wires.filter((w) => /^pwr:s[23]$/.test(w.a)).map((w) => w.b));
    expect(negFed.size).toBe(gray.length);
    // no 0 V terminal is shared between two circuits
    const strip0V = p.wires.flatMap((w) => [w.a, w.b]).filter((r) => /^pwr:k/.test(r) && powerTerminals(p.power!).find((x) => 'pwr:' + x.key === r)!.role === '0V' && +r.slice(5) % 2 === 1);
    expect(new Set(strip0V).size).toBe(strip0V.length);
    expect(bom.find((r) => r.pn === '0477002.MXP')!.qty).toBe(doors * 2);
    // every jumpered group has a feed
    const fed = new Set(p.wires.filter((w) => /^pwr:s[01]$/.test(w.a)).map((w) => w.b));
    expect(fed.size).toBe(red.length);
  });
  it.each(cases)('%s inch, %i door(s): trigger wires are blue, none are white', (size, doors) => {
    const p = wizardProject({ size, doors });
    const trg = p.wires.filter((w) => /TRG/.test(terms(p)[w.a].name + terms(p)[w.b].name));
    expect(trg).toHaveLength(doors * 2);
    expect(trg.every((w) => w.color === 'Blue')).toBe(true);
    expect(p.wires.some((w) => w.color === 'White')).toBe(false);
  });
  it.each(cases)('%s inch, %i door(s): lock feeds blue; triggers stay right of the hubs; cord clears the door wiring', (size, doors) => {
    const p = wizardProject({ size, doors }), T = terms(p), R = routes(p, T);
    const com = p.wires.filter((w) => /^hub\d+:t1$/.test(w.b));
    expect(com.map((w) => w.color)).toEqual(Array(doors).fill('Blue'));
    for (const w of p.wires.filter((x) => /^hub\d+:t0$/.test(x.b))) {
      const xs = R[w.id].map((q) => q[0]);
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(T[w.b].x); // never goes left of the NO terminal
      expect(Math.min(...R[w.id].map((q) => q[1]))).toBeGreaterThan(84); // never up into the top duct
    }
    const cord = R[p.wires.find((w) => w.a === 'pwr:ac')!.id];
    const doorWires = p.wires.filter((w) => /^door\d/.test(w.a) || /^door\d/.test(w.b));
    const crosses = (a: number[], b: number[], c: number[], d: number[]) => {
      const side = (p1: number[], p2: number[], q: number[]) => Math.sign((p2[0] - p1[0]) * (q[1] - p1[1]) - (p2[1] - p1[1]) * (q[0] - p1[0]));
      return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
    };
    const hits = doorWires.filter((w) => R[w.id].slice(1).some((q, i) => cord.slice(1).some((r, j) => crosses(R[w.id][i], q, cord[j], r))));
    expect(hits.map((w) => w.id)).toEqual([]);
  });
  it.each(cases)('%s inch, %i door(s): trigger 1 is blue, trigger 2 brown, Power − black', (size, doors) => {
    const p = wizardProject({ size, doors });
    for (let i = 1; i <= doors; i++) {
      expect(p.wires.find((w) => w.a === `door${i}:d2`)!.color).toBe('Blue');
      expect(p.wires.find((w) => w.a === `door${i}:d3`)!.color).toBe('Brown');
      expect(p.wires.find((w) => w.a === `door${i}:d1`)!.color).toBe('Black');
    }
    expect(autoColor(p, 'pwr:k5', 'door1:d3')).toBe('Brown'); // either click order
  });
  it('28 inch: EN2800 parts, one duct stick, 2 doors maximum', () => {
    const p = wizardProject({ size: '28', doors: 2 }), bom = computeBom(p);
    expect(bom.slice(0, 5).map((r) => [r.pn, r.qty])).toEqual([['EN2800', 1], ['364450-03', 1], ['EN2860', 1], ['G3X3WH6', 1], ['C3WH6', 1]]);
    expect(() => wizardProject({ size: '28', doors: 3 })).toThrow(/1 to 2 doors/);
    expect(addDoor(p)).toBeNull();
    const e = emptyProject('28'); addDoor(e); addDoor(e); expect(addDoor(e)).toBeNull();
  });
});
