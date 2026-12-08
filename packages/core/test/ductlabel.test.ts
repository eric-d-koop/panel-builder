import { describe, it, expect } from 'vitest';
import { wizardProject, terms, routes, panelGeo, ductLabelSpots, drawPanel, DUCT_LABEL } from '../src/index';

describe('duct labels', () => {
  it.each([['28', 1], ['28', 2], ['42', 1], ['42', 2], ['42', 3], ['42', 4]] as const)('%s inch, %i door(s): no wire runs through a vertical duct label', (size, doors) => {
    const p = wizardProject({ size, doors }), geo = panelGeo(p), wires = Object.values(routes(p, terms(p)));
    const spots = ductLabelSpots(geo, wires);
    const vertical = geo.ducts.filter((x) => x.orientation === 'vertical');
    // at least one vertical duct is always labelled; only a completely full one goes without
    expect(vertical.some((d) => spots[d.id])).toBe(true);
    if (doors < 4) expect(vertical.every((d) => spots[d.id])).toBe(true);
    for (const d of vertical) {
      const at = spots[d.id];
      if (!at) continue;
      expect(at.x - DUCT_LABEL.halfWidth).toBeGreaterThanOrEqual(d.x);
      expect(at.x + DUCT_LABEL.halfWidth).toBeLessThanOrEqual(d.x + d.w);
      expect(at.y - DUCT_LABEL.halfLength).toBeGreaterThanOrEqual(d.y);
      expect(at.y + DUCT_LABEL.halfLength).toBeLessThanOrEqual(d.y + d.h);
      for (const pts of wires) for (let i = 1; i < pts.length; i++) {
        const [a, b] = [pts[i - 1], pts[i]];
        const hit = !(Math.max(a[0], b[0]) < at.x - DUCT_LABEL.halfWidth || Math.min(a[0], b[0]) > at.x + DUCT_LABEL.halfWidth || Math.max(a[1], b[1]) < at.y - DUCT_LABEL.halfLength || Math.min(a[1], b[1]) > at.y + DUCT_LABEL.halfLength);
        expect(hit).toBe(false);
      }
      expect(drawPanel(p)).toContain(`x="${at.x}" y="${at.y}" font-size="9"`);
    }
  });
});
