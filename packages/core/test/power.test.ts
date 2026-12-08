import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ProjectSchema, standardPower, emptyPower, powerTerminals, layoutPower, addItem, removeItem, moveItem, setBridge, orphanedByPower, computeBom, terms, validate, buildSheets, doorKey, block, alignEps, type Project, type PowerConfig } from '../src/index';
const P = (power?: PowerConfig): Project => { const p = ProjectSchema.parse(JSON.parse(readFileSync('data/reference-project.json', 'utf8'))); alignEps(p); if (power) p.power = power; return p; };
const build = (...parts: string[]) => parts.reduce((c, id) => addItem(c, id), emptyPower());

describe('configurable power assembly', () => {
  it('standard kit reproduces the reference terminals exactly', () => {
    const want = block('phoenix-power-assembly').terminals, got = powerTerminals(standardPower());
    expect(got.map((t) => t.key).sort()).toEqual(want.map((t) => t.key).sort());
    for (const w of want) { const g = got.find((t) => t.key === w.key)!; expect([g.name, g.group, g.x, g.y], w.key).toEqual([w.name, w.group, w.x, w.y]); }
    expect(layoutPower(standardPower()).length).toBeCloseTo(170.95, 5);
  });
  it('an empty assembly has no terminals and no power BOM lines', () => {
    expect(powerTerminals(emptyPower())).toEqual([]);
    const p = P(emptyPower()); p.wires = [];
    expect(computeBom(p).map((r) => r.pn)).toEqual(['EN4280', '364450-04', 'EN4260', 'G3X3WH6', 'C3WH6', '0801733', 'UA-Hub-Door']); // hubs keep the rail
    for (const s of buildSheets(p, '2026-01-01')) expect(s.inner).not.toMatch(/NaN|undefined/);
  });
  it('BOM follows the parts: quantities, fuses and jumpers', () => {
    let c = build('bracket', 'fuse', 'fuse', 'fuse', 'bk', 'cover', 'bracket');
    const ids = c.items.filter((i) => i.part === 'fuse').map((i) => i.id);
    c = setBridge(c, ids[0], ids[1], 'red');
    c.items.find((i) => i.id === ids[2])!.fuse = false;
    const p = P(c); p.wires = [];
    const q = (pn: string) => computeBom(p).find((r) => r.pn === pn)?.qty ?? 0;
    expect([q('3046032'), q('0477002.MXP'), q('3045143'), q('3030336'), q('3022276'), q('1359613')]).toEqual([3, 2, 1, 1, 2, 0]);
    expect(validate(p).map((i) => i.rule)).toContain('fuse-missing');
  });
  it('reordering never moves a wire: keys stay with their block', () => {
    const c = standardPower(), moved = moveItem(c, 'x3', 1);
    const at = (cfg: PowerConfig, key: string) => powerTerminals(cfg).find((t) => t.key === key)!;
    expect(at(moved, 'k6').y).toBeCloseTo(at(c, 'k6').y + 6.2, 5);
    expect(orphanedByPower(P().wires, moved)).toEqual([]);
  });
  it('removing a terminal lists its wires and never reuses its keys', () => {
    const c = removeItem(standardPower(), 'x5'); // 6th block: k10, k11
    expect(orphanedByPower(P().wires, c).sort()).toEqual(['w19', 'w20']);
    const again = addItem(c, 'og');
    expect(powerTerminals(again).some((t) => t.key === 'k10' || t.key === 'k11')).toBe(false);
    expect(again.items.slice(-2).map((i) => i.part)).toEqual(['cover', 'bracket']); // new block goes before the end hardware
  });
  it('jumpers only join neighbouring terminals and drop when separated', () => {
    expect(setBridge(standardPower(), 'x4', 'ups', 'red').bridges).toHaveLength(2);
    expect(moveItem(standardPower(), 'x1', 1).bridges.map((b) => b.part)).toEqual([]);
  });
  it('only one UPS; a custom supply gets its own terminals and BOM line', () => {
    expect(addItem(standardPower(), 'ups').items).toHaveLength(standardPower().items.length);
    const c = addItem(emptyPower(), 'custom', { kind: 'psu', manufacturer: 'Acme', pn: 'PS-1', desc: '24 V supply', width: 60 });
    const p = P(c); p.wires = [];
    expect(Object.keys(terms(p)).filter((k) => k.startsWith('pwr:'))).toHaveLength(5);
    expect(computeBom(p).find((r) => r.pn === 'PS-1')?.qty).toBe(1);
    expect(validate(p).map((i) => i.rule)).toContain('ups-ac-unwired');
  });
  it('door key on Detail A comes from the wiring', () => {
    expect(doorKey(P()).map((d) => d.nos)).toEqual([[1, 3, 5], [2, 4, 6]]);
  });
  it('configuration survives schema validation (so the server keeps it)', () => {
    const p = P(build('fuse')); expect(ProjectSchema.parse(JSON.parse(JSON.stringify(p))).power).toEqual(p.power);
  });
});
