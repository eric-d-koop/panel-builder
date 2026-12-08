import { describe, it, expect } from 'vitest';
import { railSlot, wizardProject, powerLength, panelGeo, hubIds, HUB_H, RAIL_GAP, type Project } from '../src/index';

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
    const p = wizardProject({ size: '42', doors: 1 }); // hub1 at 105, power at 733.5
    expect(railSlot(p, 'hub1', 650, HUB_H)).toBeCloseTo(733.5 - RAIL_GAP - HUB_H, 3);
    expect(railSlot(p, 'hub1', 860, HUB_H)).toBeCloseTo(733.5 + powerLength(p) + RAIL_GAP, 3); // far enough: below the power assembly
  });
  it('returns null when nothing fits', () => {
    const p = wizardProject({ size: '28', doors: 2 });
    expect(railSlot(p, 'pwr', 400, 500)).toBeNull();
  });
});
