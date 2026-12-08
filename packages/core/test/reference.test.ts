import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ProjectSchema, computeBom, bomCsv, terms, routes, wireColor, buildSheets, sheetSvg, alignEps, wiresOverForeignTerminals, autoColor } from '../src/index';
import { toPng } from '../scripts/render-reference';

const P = () => { const p = ProjectSchema.parse(JSON.parse(readFileSync('data/reference-project.json', 'utf8'))); alignEps(p); return p; };

describe('reference project', () => {
  it('BOM matches data/bom.csv exactly (17 lines)', () => {
    const want = readFileSync('data/bom.csv', 'utf8').trim().split(/\r?\n/);
    const got = bomCsv(computeBom(P())).split('\n');
    expect(got).toEqual(want);
  });
  it('every wire resolves to real terminals', () => {
    const p = P(), T = terms(p);
    for (const w of p.wires) { expect(T[w.a], w.a).toBeDefined(); expect(T[w.b], w.b).toBeDefined(); }
    expect(p.wires).toHaveLength(21);
  });
  it('colour rules: AC black, network purple, others restricted', () => {
    const p = P(), T = terms(p);
    const c = (id: string) => wireColor(p, p.wires.find((w) => w.id === id)!, T);
    expect(c('w22')).toBe('Black');
    expect(c('w1')).toBe('Purple');
    expect(c('w24')).toBe('Purple');
    expect(c('w7')).toBe('Red');
    expect(wireColor(p, { a: 'pwr:k1', b: 'door1:d0', color: 'Orange' }, T)).toBe('White');
  });
  it('auto colour suggestions', () => {
    const p = P();
    expect(autoColor(p, 'pwr:k1', 'door1:d0')).toBe('Red');
    expect(autoColor(p, 'door1:d1', 'pwr:k5')).toBe('Black');
    expect(autoColor(p, 'door1:d2', 'pwr:k9')).toBe('White');
  });
  it('routing is deterministic and finite', () => {
    const p = P(), T = terms(p);
    const a = routes(p, T), b = routes(p, T);
    expect(a).toEqual(b);
    for (const pts of Object.values(a)) for (const [x, y] of pts) { expect(Number.isFinite(x)).toBe(true); expect(Number.isFinite(y)).toBe(true); }
    expect(Object.keys(a)).toHaveLength(21);
  });
  it('no wire passes over a terminal it does not connect to', () => {
    const p = P(), T = terms(p);
    const hits = wiresOverForeignTerminals(p, T, routes(p, T));
    expect(hits).toEqual([]);
  });
  it('renders all four sheets to non-empty PNGs', () => {
    for (const s of buildSheets(P(), '2026-12-04')) {
      expect(s.inner).not.toMatch(/NaN|undefined|\?<\/text>/);
      expect(toPng(sheetSvg(s)).length).toBeGreaterThan(5000);
    }
  });
  it('exports are stable for the same revision and date', () => {
    const a = buildSheets(P(), '2026-12-04').map(sheetSvg), b = buildSheets(P(), '2026-12-04').map(sheetSvg);
    expect(a).toEqual(b);
  });
});
