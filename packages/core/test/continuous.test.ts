import { describe, it, expect } from 'vitest';
import { ProjectSchema, wizardProject, setContinuousPower, terms, validate, doorKey, routes, wiresOverForeignTerminals, epH, panelGeo, type Project } from '../src/index';

const door = (p: Project, n: number) => p.eps.find((e) => e.id === 'door' + n)!;
const rules = (p: Project) => validate(p).map((i) => i.rule);

describe('door continuous power toggle', () => {
  it('off removes Power +/- terminals and only their wires; the box shrinks', () => {
    const p = wizardProject({ size: '42', doors: 2 }), tall = epH(door(p, 1));
    setContinuousPower(p, 'door1', false);
    expect(terms(p)['door1:d0']).toBeUndefined(); expect(terms(p)['door1:d1']).toBeUndefined();
    expect(Object.keys(terms(p)).filter((k) => k.startsWith('door1:'))).toEqual(['door1:d2', 'door1:d3', 'door1:d4']);
    expect(p.wires).toHaveLength(19);
    expect(p.wires.some((w) => /door1:d[01]$/.test(w.a) || /door1:d[01]$/.test(w.b))).toBe(false);
    expect(epH(door(p, 1))).toBe(tall - 22);
    expect(terms(p)['door2:d0']).toBeDefined();
    expect(doorKey(p).map((d) => d.nos)).toEqual([[1, 3, 5], [2, 4, 6]]); // the fuse still feeds this door's lock relay
    expect(validate(p)).toEqual([]);
    expect(ProjectSchema.parse(JSON.parse(JSON.stringify(p))).eps.find((e) => e.id === 'door1')!.continuous).toBe(false);
  });
  it('turning it back on restores the terminals', () => {
    const p = wizardProject({ size: '42', doors: 1 }); setContinuousPower(p, 'door1', false); setContinuousPower(p, 'door1', true);
    expect(terms(p)['door1:d0']).toBeDefined(); expect(door(p, 1).continuous).toBeUndefined();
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
