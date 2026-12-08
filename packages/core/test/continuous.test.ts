import { describe, it, expect } from 'vitest';
import { ProjectSchema, wizardProject, setDoorOptions, layoutPower, computeBom, terms, validate, doorKey, routes, wiresOverForeignTerminals, buildSheets, epH, panelGeo, type Project } from '../src/index';

const door = (p: Project, n: number) => p.eps.find((e) => e.id === 'door' + n)!;
const rules = (p: Project) => validate(p).map((i) => i.rule);

describe('door continuous power toggle', () => {
  it('off removes Power +/- terminals and only their wires; the box shrinks', () => {
    const p = wizardProject({ size: '42', doors: 2 }), tall = epH(door(p, 1));
    setDoorOptions(p, 'door1', { continuous: false });
    expect(terms(p)['door1:d0']).toBeUndefined(); expect(terms(p)['door1:d1']).toBeUndefined();
    expect(Object.keys(terms(p)).filter((k) => k.startsWith('door1:'))).toEqual(['door1:d2', 'door1:d3', 'door1:d4']);
    expect(p.wires).toHaveLength(19);
    expect(p.wires.some((w) => /door1:d[01]$/.test(w.a) || /door1:d[01]$/.test(w.b))).toBe(false);
    expect(epH(door(p, 1))).toBe(tall - 22);
    expect(terms(p)['door2:d0']).toBeDefined();
    expect(doorKey(p).map((d) => d.nos)).toEqual([[1, 4, 7], [2, 3, 5, 6, 8]]); // door 1 keeps only its trigger fuse
    expect(validate(p)).toEqual([]);
    expect(ProjectSchema.parse(JSON.parse(JSON.stringify(p))).eps.find((e) => e.id === 'door1')!.continuous).toBe(false);
  });
  it('turning it back on restores the terminals', () => {
    const p = wizardProject({ size: '42', doors: 1 }); setDoorOptions(p, 'door1', { continuous: false }); setDoorOptions(p, 'door1', { continuous: true });
    expect(terms(p)['door1:d0']).toBeDefined(); expect(door(p, 1).continuous).toBeUndefined();
    expect(p.wires).toHaveLength(13); // and it is wired again
  });
  it.each([['28', 2], ['42', 4]] as const)('wizard, %s inch %i doors without continuous power: wired, tidy and clean', (size, doors) => {
    const p = wizardProject({ size, doors, continuous: Array(doors).fill(false) }), T = terms(p);
    expect(p.wires).toHaveLength(doors * 6 + 5);
    for (const w of p.wires) { expect(T[w.a], w.a).toBeDefined(); expect(T[w.b], w.b).toBeDefined(); }
    expect(validate(p)).toEqual([]);
    expect(wiresOverForeignTerminals(p, T, routes(p, T))).toEqual([]);
    expect(Math.max(...p.eps.filter((e) => e.type === 'door').map((e) => e.y + epH(e)))).toBeLessThanOrEqual(panelGeo(p).ductBottom);
  });
  it('without continuous power the load counts against the hub relay, fuse and UPS', () => {
    const p = wizardProject({ size: '42', doors: 2, continuous: [false, true] });
    door(p, 1).loadAmps = 1.5; expect(rules(p)).toEqual(['relay-overload']);
    door(p, 1).loadAmps = 2.5; expect(rules(p).sort()).toEqual(['fuse-overload', 'relay-overload']);
    door(p, 1).loadAmps = 6; expect(rules(p)).toContain('ups-overload');
  });
});

describe('door terminal names', () => {
  it('reads trigger in 1 (+24V) and trigger in 2', () => {
    const T = terms(wizardProject({ size: '42', doors: 1 }));
    expect([T['door1:d2'].name, T['door1:d3'].name]).toEqual(['Trigger in 1 (+24V)', 'Trigger in 2']);
  });
});

const strip = (p: Project) => ['fuse', 'bk', 'og'].map((id) => p.power!.items.filter((i) => i.part === id).length);
const pairs = (p: Project) => p.wires.map((w) => [w.a, w.b].sort().join(' ~ ')).sort();

describe('trigger needs power', () => {
  it.each([
    [true, true, [4, 4, 2]], [true, false, [3, 3, 1]], [false, true, [3, 3, 2]], [false, false, [2, 2, 1]],
  ] as const)('door 1 continuous=%s trigger=%s sizes the strip', (continuous, triggerPower, want) => {
    const p = wizardProject({ size: '42', doors: 2, continuous: [continuous, true], triggerPower: [triggerPower, true] });
    expect(strip(p)).toEqual(want);
    expect(validate(p)).toEqual([]);
    const T = terms(p); for (const w of p.wires) { expect(T[w.a], w.a).toBeDefined(); expect(T[w.b], w.b).toBeDefined(); }
    expect(wiresOverForeignTerminals(p, T, routes(p, T))).toEqual([]);
  });
  it('a dry trigger goes straight to the hub NO and COM, with no +24V in its name', () => {
    const p = wizardProject({ size: '42', doors: 2, triggerPower: [false, true] });
    expect(pairs(p)).toContain('door1:d2 ~ hub1:t0'); expect(pairs(p)).toContain('door1:d3 ~ hub1:t1');
    expect(terms(p)['door1:d2'].name).toBe('Trigger in 1'); expect(terms(p)['door2:d2'].name).toBe('Trigger in 1 (+24V)');
    expect(p.wires.filter((w) => w.a.startsWith('hub1:') || w.b.startsWith('hub1:')).some((w) => (w.a + w.b).includes('pwr:'))).toBe(false);
  });
  it('all doors dry and unpowered: no strip, no fuses or jumpers, UPS still there', () => {
    const p = wizardProject({ size: '28', doors: 2, continuous: [false, false], triggerPower: [false, false] });
    expect(strip(p)).toEqual([0, 0, 0]);
    const pns = computeBom(p).map((r) => r.pn);
    for (const pn of ['3046032', '0477002.MXP', '3045143', '3045101', '3047028', '3030336']) expect(pns).not.toContain(pn);
    expect(pns).toContain('1359613'); expect(validate(p)).toEqual([]);
    for (const s of buildSheets(p, '2026-01-01')) expect(s.inner).not.toMatch(/NaN|undefined/);
  });
  it('changing it in the editor gives the same wiring and strip as the wizard, and back again', () => {
    const p = wizardProject({ size: '42', doors: 2 }), original = pairs(p);
    expect(setDoorOptions(p, 'door1', { triggerPower: false })).toEqual([]);
    const built = wizardProject({ size: '42', doors: 2, triggerPower: [false, true] });
    expect(strip(p)).toEqual(strip(built)); expect(pairs(p)).toEqual(pairs(built));
    setDoorOptions(p, 'door1', { triggerPower: true });
    expect(pairs(p)).toEqual(original); expect(strip(p)).toEqual([4, 4, 2]);
    expect(layoutPower(p.power!).length).toBeCloseTo(layoutPower(wizardProject({ size: '42', doors: 2 }).power!).length, 3);
  });
  it('reports hand-made wires it has to remove, and keeps chosen colours', () => {
    const p = wizardProject({ size: '42', doors: 2 });
    p.wires.find((w) => w.a === 'door2:d3')!.color = 'Green';
    p.wires.push({ id: 'mine', a: 'pwr:s4', b: 'pwr:k5', color: 'White' });
    const lost = setDoorOptions(p, 'door1', { triggerPower: false });
    expect(lost.map((w) => w.id)).toEqual(['mine']);
    expect(p.wires.find((w) => w.a === 'door2:d3')!.color).toBe('Green');
  });
});
