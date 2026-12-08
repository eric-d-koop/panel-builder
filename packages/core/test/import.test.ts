import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parsePhoenixPdf, parseDxf } from '../src/index';

describe('Phoenix project export -> assembly', () => {
  it('recovers rail order, bridges and quantities from the real PDF', async () => {
    const d = await parsePhoenixPdf(new Uint8Array(readFileSync('packages/core/fixtures/phoenix-contact-door-system-planning.pdf')));
    expect(d.parts.map((p) => p.pn)).toEqual(['0801733', '3022276', '1394729', '1359613', '3046032', '3046032', '3045143', '3045143', '3047028', '3022276']);
    expect(d.parts.filter((p) => p.terminalNo).map((p) => p.terminalNo)).toEqual([1, 2, 3, 4]);
    expect(d.bridges).toEqual([{ pn: '3030336', designation: 'FBS 2-6', spans: [1, 2] }, { pn: '3032237', designation: 'FBS 2-6 GY', spans: [3, 4] }]);
    expect(d.order).toHaveLength(9);
    expect(d.order.find((o) => o.pn === '3022276')!.qty).toBe(2);
    expect(d.warnings).toEqual([]);
  });
});

const dxf = (rows: (string | number)[]) => rows.join('\n') + '\n';
describe('DXF -> block', () => {
  // 100 x 50 drawing units drawn at 2x (units are half-mm); one dimension states 50 mm across 100 units.
  const text = dxf([0, 'SECTION', 2, 'ENTITIES',
    0, 'LWPOLYLINE', 8, '0', 90, 4, 70, 1, 10, 0, 20, 0, 10, 100, 20, 0, 10, 100, 20, 50, 10, 0, 20, 50,
    0, 'DIMENSION', 8, '0', 1, '', 70, 1, 13, 0, 23, 0, 14, 100, 24, 0, 42, 50,
    0, 'CIRCLE', 8, '0', 10, 20, 20, 10, 40, 1.5,
    0, 'CIRCLE', 8, '0', 10, 40, 20, 10, 40, 1.5,
    0, 'TEXT', 8, '0', 10, 5, 20, 5, 40, 3, 1, 'UA-Hub-Door',
    0, 'ENDSEC', 0, 'EOF']);
  it('recovers scale from a dimension and sizes the outline in mm', () => {
    const d = parseDxf(text);
    expect(d.scale!.value).toBeCloseTo(0.5, 5);
    expect(d.dimensionsMm!.value).toEqual({ w: 50, h: 25 });
    expect(d.partNumber!.value).toBe('UA-Hub-Door');
    expect(d.terminals).toHaveLength(2);
    expect(d.terminals.every((t) => t.confidence < 0.7)).toBe(true);
  });
  it('warns when there is no dimension to calibrate from', () => {
    const d = parseDxf(text.replace(/0\nDIMENSION[\s\S]*?\n42\n50\n/, ''));
    expect(d.warnings.join(' ')).toMatch(/No usable DIMENSION/);
    expect(d.scale!.confidence).toBeLessThan(0.7);
  });
});
