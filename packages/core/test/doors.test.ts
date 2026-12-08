import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ProjectSchema, emptyProject, addDoor, removeEndpoint, hubIds, hubOfDoor, computeBom, terms, buildSheets, standardPower, powerLength, HUB_H, RAIL, validate } from '../src/index';
const ref = () => ProjectSchema.parse(JSON.parse(readFileSync('data/reference-project.json', 'utf8')));
const hubQty = (p: ReturnType<typeof emptyProject>) => computeBom(p).find((r) => r.pn === 'UA-Hub-Door')?.qty ?? 0;

describe('empty panel and door/hub pairing', () => {
  it('a new panel has no hubs, power parts, doors or wires, and still exports', () => {
    const p = emptyProject();
    expect(hubIds(p)).toEqual([]); expect(p.wires).toEqual([]);
    expect(Object.keys(terms(p)).filter((k) => !k.startsWith('out'))).toEqual([]);
    expect(computeBom(p).map((r) => r.pn)).toEqual(['EN4280', '364450-04', 'EN4260', 'G3X3WH6', 'C3WH6']); // no DIN rail until something mounts on it
    const withDoor = emptyProject(); addDoor(withDoor); expect(computeBom(withDoor).map((r) => r.pn)).toContain('0801733');
    expect(validate(p)).toEqual([]);
    for (const s of buildSheets(p, '2026-01-01')) expect(s.inner).not.toMatch(/NaN|undefined/);
  });
  it('adds one hub per door without overlapping, until the rail is full', () => {
    const p = emptyProject(); p.power = standardPower();
    let n = 0; while (addDoor(p)) n++;
    expect(n).toBeGreaterThanOrEqual(4);
    expect(hubIds(p)).toHaveLength(n); expect(p.eps.filter((e) => e.type === 'door')).toHaveLength(n); expect(hubQty(p)).toBe(n);
    const spans = [...hubIds(p).map((h) => [p.pos[h], p.pos[h] + HUB_H]), [p.pos.pwr, p.pos.pwr + powerLength(p)]].sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < spans.length; i++) expect(spans[i][0]).toBeGreaterThan(spans[i - 1][1]);
    expect(spans[spans.length - 1][1]).toBeLessThanOrEqual(RAIL.y + RAIL.h);
    expect(ProjectSchema.parse(JSON.parse(JSON.stringify(p))).eps.find((e) => e.type === 'door')!.hub).toBe('hub1'); // survives the server
  });
  it('removing a door removes its hub and their wires, in older projects too', () => {
    const p = ref();
    expect(hubOfDoor(p, p.eps.find((e) => e.id === 'door2')!)).toBe('hub2');
    removeEndpoint(p, 'door2');
    expect(hubIds(p)).toEqual(['hub1']); expect(hubQty(p)).toBe(1);
    expect(p.wires.some((w) => /^(door2|hub2):/.test(w.a) || /^(door2|hub2):/.test(w.b))).toBe(false);
    addDoor(p); expect(hubIds(p)).toEqual(['hub1', 'hub2']);
  });
});
