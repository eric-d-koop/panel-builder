import { describe, it, expect } from 'vitest';
import { ProjectSchema, wizardProject, setDoorOptions, removeEndpoint, layoutPower, computeBom, terms, validate, doorKey, routes, wiresOverForeignTerminals, buildSheets, epH, panelGeo, type Project } from '../src/index';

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
  it.each([['42', 1], ['28', 2], ['42', 4]] as const)('%s inch, %i gate(s) needing nothing: no power supply, strip, AC cord or Detail A', (size, doors) => {
    const p = wizardProject({ size, doors, continuous: Array(doors).fill(false), triggerPower: Array(doors).fill(false) });
    expect(p.power!.items).toEqual([]);
    expect(p.wires).toHaveLength(doors * 4); // network, reader, and the two trigger wires per door
    expect(p.wires.some((w) => (w.a + w.b).includes('pwr:'))).toBe(false);
    const pns = computeBom(p).map((r) => r.pn);
    for (const pn of ['1359613', '1394729', '3046032', '0477002.MXP', '3045143', '3045101', '3047028', '3022276']) expect(pns).not.toContain(pn);
    expect(pns).toContain('0801733'); // hubs still need the rail
    expect(validate(p)).toEqual([]);
    const sheets = buildSheets(p, '2026-01-01');
    expect(sheets.map((s) => s.file)).toEqual(['lv-panel-1-wiring.png', 'lv-panel-2-layout.png', 'lv-panel-4-bom.png', 'lv-panel-5-dimensions.png']);
    for (const s of sheets) expect(s.inner).not.toMatch(/NaN|undefined/);
  });
  it('the supply goes when the last need goes, and comes back wired', () => {
    const p = wizardProject({ size: '42', doors: 1 }), original = pairs(p);
    setDoorOptions(p, 'door1', { continuous: false });
    expect(p.power!.items.length).toBeGreaterThan(0); // trigger still needs it
    expect(setDoorOptions(p, 'door1', { triggerPower: false })).toEqual([]);
    expect(p.power!.items).toEqual([]);
    expect(pairs(p)).toEqual(pairs(wizardProject({ size: '42', doors: 1, continuous: [false], triggerPower: [false] })));
    setDoorOptions(p, 'door1', { triggerPower: true }); setDoorOptions(p, 'door1', { continuous: true });
    expect(pairs(p)).toEqual(original);
    expect(p.pos.pwr).toBeCloseTo(p.pos.hub1 + 126 + 25, 3);
  });
  it('removing the only powered door takes the supply with it', () => {
    const p = wizardProject({ size: '42', doors: 2, continuous: [true, false], triggerPower: [true, false] });
    removeEndpoint(p, 'door1');
    expect(p.power!.items).toEqual([]);
    expect(p.wires.some((w) => (w.a + w.b).includes('pwr:'))).toBe(false);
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

describe('door boxes sit beside what they connect to', () => {
  const box = (p: Project, n: number) => p.eps.find((e) => e.id === 'door' + n)!;
  const beside = (p: Project, n: number) => Math.abs(box(p, n).y + epH(box(p, n)) - 4 - p.pos['hub' + n]);
  it('strike beside the power supply, gate beside its hub', () => {
    const p = wizardProject({ size: '42', doors: 2, continuous: [false, false], triggerPower: [true, false] });
    expect(beside(p, 2)).toBeLessThan(1);
    expect(box(p, 2).y).toBeLessThan(box(p, 1).y);
    const mid = box(p, 1).y + epH(box(p, 1)) / 2;
    expect(Math.abs(mid - (p.pos.pwr + layoutPower(p.power!).length / 2))).toBeLessThan(1);
  });
  it.each([['28', 2], ['42', 4]] as const)('%s inch, %i gates: each beside its own hub, nothing overlapping', (size, doors) => {
    const p = wizardProject({ size, doors, continuous: Array(doors).fill(false), triggerPower: Array(doors).fill(false) });
    const left = p.eps.filter((e) => e.type !== 'outlet').sort((a, b) => a.y - b.y);
    for (let i = 1; i < left.length; i++) expect(left[i].y).toBeGreaterThanOrEqual(left[i - 1].y + epH(left[i - 1]));
    for (let n = 2; n <= doors; n++) expect(beside(p, n), 'door ' + n).toBeLessThan(1);
    expect(wiresOverForeignTerminals(p, terms(p), routes(p, terms(p)))).toEqual([]);
  });
  it('moves when its needs change', () => {
    const p = wizardProject({ size: '42', doors: 3 }), before = box(p, 2).y;
    setDoorOptions(p, 'door2', { continuous: false }); setDoorOptions(p, 'door2', { triggerPower: false });
    expect(beside(p, 2)).toBeLessThan(1); expect(box(p, 2).y).toBeLessThan(before);
    setDoorOptions(p, 'door2', { triggerPower: true });
    expect(box(p, 2).y).toBeGreaterThan(p.pos.hub3);
  });
});
