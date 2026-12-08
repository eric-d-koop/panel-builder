import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ProjectSchema, wizardProject, wizardPower, standardPower, validate, computeBom, terms, routes, wiresOverForeignTerminals, buildSheets, doorKey, hubIds, addDoor, panelGeo, layoutPower, emptyProject, epH, HUB_H, type PanelSize } from '../src/index';

const ref = () => ProjectSchema.parse(JSON.parse(readFileSync('data/reference-project.json', 'utf8')));
const pairs = (w: { a: string; b: string }[]) => w.map((x) => [x.a, x.b].sort().join(' ~ ')).sort();
const cases: [PanelSize, number][] = [['28', 1], ['28', 2], ['42', 1], ['42', 2], ['42', 3], ['42', 4]];

describe('wizard', () => {
  it('2 doors reproduces the reference project wiring and parts', () => {
    const p = wizardProject({ size: '42', doors: 2 });
    expect(pairs(p.wires)).toEqual(pairs(ref().wires));
    expect(computeBom(p).map((r) => [r.pn, r.qty])).toEqual(computeBom(ref()).map((r) => [r.pn, r.qty]));
    expect(wizardPower(2).items.map((i) => [i.part, i.t])).toEqual(standardPower().items.map((i) => [i.part, i.t]));
  });
  it.each(cases)('%s inch, %i door(s): complete, clean, on the rail, nothing crossing a terminal', (size, doors) => {
    const p = ProjectSchema.parse(wizardProject({ size, doors })), T = terms(p), geo = panelGeo(p);
    expect(p.wires).toHaveLength(doors * 8 + 5);
    for (const w of p.wires) { expect(T[w.a], w.a).toBeDefined(); expect(T[w.b], w.b).toBeDefined(); }
    expect(validate(p)).toEqual([]);
    for (const e of p.eps) { expect(e.y, e.name).toBeGreaterThanOrEqual(geo.vb.y); expect(e.y + epH(e), e.name).toBeLessThanOrEqual(geo.vb.y + geo.vb.h); }
    expect(hubIds(p)).toHaveLength(doors);
    expect(p.pos['hub' + doors] + HUB_H).toBeLessThan(p.pos.pwr);
    expect(p.pos.pwr + layoutPower(p.power!).length).toBeLessThanOrEqual(geo.ductBottom);
    expect(wiresOverForeignTerminals(p, T, routes(p, T))).toEqual([]);
    for (const s of buildSheets(p, '2026-01-01')) expect(s.inner).not.toMatch(/NaN|undefined|>\?</);
    expect(doorKey(p).map((d) => d.nos)).toEqual(Array.from({ length: doors }, (_, i) => [i + 1, doors + i + 1, 2 * doors + i + 1]));
  });
  it.each([[1, null, null], [2, '3030336', '3032237'], [3, '3030242', '3032240'], [4, '3030255', '3032279']] as const)('%i door(s): all fuses and all negatives jumpered with the right part', (doors, red, gray) => {
    const bom = computeBom(wizardProject({ size: '42', doors }));
    const bridges = bom.filter((r) => r.desc.startsWith('FBS'));
    expect(bridges.map((r) => r.pn)).toEqual(red ? [red, gray] : []);
    expect(bom.find((r) => r.pn === '0477002.MXP')!.qty).toBe(doors);
  });
  it.each(cases)('%s inch, %i door(s): trigger wires are brown, none are white', (size, doors) => {
    const p = wizardProject({ size, doors });
    const trg = p.wires.filter((w) => /TRG/.test(terms(p)[w.a].name + terms(p)[w.b].name));
    expect(trg).toHaveLength(doors * 2);
    expect(trg.every((w) => w.color === 'Brown')).toBe(true);
    expect(p.wires.some((w) => w.color === 'White')).toBe(false);
  });
  it('28 inch: EN2800 parts, one duct stick, 2 doors maximum', () => {
    const p = wizardProject({ size: '28', doors: 2 }), bom = computeBom(p);
    expect(bom.slice(0, 5).map((r) => [r.pn, r.qty])).toEqual([['EN2800', 1], ['364450-03', 1], ['EN2860', 1], ['G3X3WH6', 1], ['C3WH6', 1]]);
    expect(() => wizardProject({ size: '28', doors: 3 })).toThrow(/1 to 2 doors/);
    expect(addDoor(p)).toBeNull();
    const e = emptyProject('28'); addDoor(e); addDoor(e); expect(addDoor(e)).toBeNull();
  });
});
