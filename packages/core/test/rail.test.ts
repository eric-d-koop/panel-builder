import { describe, it, expect } from 'vitest';
import { railSlot, wizardProject, addDoor, removeEndpoint, emptyProject, standardPower, powerLength, panelGeo, hubIds, HUB_H, RAIL_GAP, type Project } from '../src/index';

const spans = (p: Project) => [...hubIds(p).map((h) => [p.pos[h], p.pos[h] + HUB_H]), [p.pos.pwr, p.pos.pwr + powerLength(p)]].sort((a, b) => a[0] - b[0]);

describe('devices never overlap on the rail', () => {
  it.each([['42', 2], ['42', 4], ['28', 2]] as const)('%s inch, %i doors: every drag target gives a legal position', (size, doors) => {
    const p = wizardProject({ size, doors }), { rail } = panelGeo(p);
    for (const dev of [...hubIds(p), 'pwr']) {
      const len = dev === 'pwr' ? powerLength(p) : HUB_H;
      for (let want = -200; want <= 1300; want += 3.5) {
        const q = structuredClone(p), y = railSlot(q, dev, want, len)!;
        expect(y).not.toBeNull(); q.pos[dev] = y;
        const s = spans(q);
        expect(s[0][0]).toBeGreaterThanOrEqual(rail.y);
        expect(s[s.length - 1][1]).toBeLessThanOrEqual(rail.y + rail.h + 1e-6);
        for (let i = 1; i < s.length; i++) expect(s[i][0] - s[i - 1][1]).toBeGreaterThanOrEqual(RAIL_GAP - 1e-6);
      }
    }
  });
  it('stops against a neighbour, then hops past it', () => {
    const p = wizardProject({ size: '42', doors: 1 }); // hub1 at 105
    p.pos.pwr = 600;
    expect(railSlot(p, 'hub1', 520, HUB_H)).toBeCloseTo(600 - RAIL_GAP - HUB_H, 3);
    expect(railSlot(p, 'hub1', 760, HUB_H)).toBeCloseTo(600 + powerLength(p) + RAIL_GAP, 3); // far enough: below it
  });
  it('keeps devices at least 25 mm apart', () => expect(RAIL_GAP).toBe(25));
  it('returns null when nothing fits', () => {
    const p = wizardProject({ size: '28', doors: 2 });
    expect(railSlot(p, 'pwr', 400, 500)).toBeNull();
  });
});

describe('power supply follows the hubs', () => {
  const under = (p: Project) => Math.max(...hubIds(p).map((h) => p.pos[h])) + HUB_H + RAIL_GAP;
  it.each([['28', 1], ['28', 2], ['42', 1], ['42', 2], ['42', 3], ['42', 4]] as const)('wizard %s inch, %i door(s): directly under the last hub', (size, doors) => {
    const p = wizardProject({ size, doors });
    expect(p.pos.pwr).toBeCloseTo(under(p), 3);
    expect(p.pos.pwr + powerLength(p)).toBeLessThanOrEqual(panelGeo(p).ductBottom);
  });
  it('moves down when a door is added and back up when one is removed', () => {
    const p = wizardProject({ size: '42', doors: 1 });
    addDoor(p); expect(hubIds(p)).toEqual(['hub1', 'hub2']); expect(p.pos.hub2).toBe(256); expect(p.pos.pwr).toBeCloseTo(under(p), 3);
    removeEndpoint(p, p.eps.find((e) => e.hub === 'hub2')!.id); expect(p.pos.pwr).toBeCloseTo(under(p), 3);
  });
  it('stays put once moved away by hand', () => {
    const p = wizardProject({ size: '42', doors: 1 }); p.pos.pwr = 700;
    addDoor(p); expect(p.pos.pwr).toBe(700);
  });
  it('a supply added before any door ends up under the first one', () => {
    const p = emptyProject(); p.power = standardPower();
    addDoor(p); expect(p.pos.hub1).toBe(105); expect(p.pos.pwr).toBeCloseTo(under(p), 3);
  });
});
