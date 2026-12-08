import { describe, it, expect } from 'vitest';
import { inches, spread, dimensionSheet, buildSheets, wizardProject, emptyProject, deviceBlock, layoutPower, terms, termText, wireColor, autoColor, buildDxf, fileBase } from '../src/index';

describe('extension ring callout', () => {
  it.each([['42', '364450-04'], ['28', '364450-03']] as const)('%s inch names ring %s on the wiring, layout, BOM and dimensions sheets', (size, pn) => {
    const sheets = buildSheets(wizardProject({ size, doors: 1 }), '2026-01-01').filter((s) => !s.file.includes('detail'));
    expect(sheets).toHaveLength(4);
    for (const s of sheets) expect(s.inner, s.file).toContain(`REQUIRED: extension ring ${pn}`);
  });
});

describe('network box', () => {
  it('is a generic block: no "Port" label, but still connectable', () => {
    const p = wizardProject({ size: '42', doors: 1 });
    const wiring = buildSheets(p, '2026-01-01')[0].inner;
    expect(wiring).not.toMatch(/>Port</);
    expect(wiring).toContain('data-t="net1:port"');
    const t = terms(p), net = p.wires.find((w) => w.a === 'net1:port')!;
    expect(termText(t['net1:port'])).toBe('Network switch');
    expect(wireColor(p, net, t)).toBe('Purple');
    expect(autoColor(p, 'net1:port', 'hub1:t0')).toBe('Purple');
    const dxf = buildDxf(p, '2026-01-01').split('\r\n');
    expect(dxf).toContain('Network switch');
    expect(dxf.some((l) => /Network switch - |\bPort$/.test(l))).toBe(false);
  });
});

describe('download names', () => {
  it('uses the project name, made safe for a file', () => {
    expect(fileBase('Smith Residence')).toBe('Smith Residence');
    expect(fileBase('  Lot 4/5: "Gate" <rev?>  ')).toBe('Lot 4-5- -Gate- -rev');
    expect(fileBase('../..')).toBe('lv-panel'); expect(fileBase('')).toBe('lv-panel'); expect(fileBase()).toBe('lv-panel');
  });
});

describe('outlet note', () => {
  it('appears on the wiring, layout and BOM sheets', () => {
    const [wiring, layout, , bom] = buildSheets(wizardProject({ size: '28', doors: 1 }), '2026-01-01');
    for (const s of [wiring, layout]) expect(s.inner).toContain('Outlets are recommended to be on generator power');
    expect(bom.inner).toContain('recommended to be on generator power');
  });
});

describe('dimensions sheet', () => {
  it('formats millimetres as fractional inches to 1/16', () => {
    expect([inches(0), inches(25.4), inches(955), inches(8), inches(362), inches(1067), inches(174.9)]).toEqual(['0"', '1"', '37 5/8"', '5/16"', '14 1/4"', '42"', '6 7/8"']);
  });
  it('spreads labels without reordering', () => expect(spread([0, 5, 6, 100], 20)).toEqual([0, 20, 40, 100]));
  it('is the fifth sheet and shows device positions, mounting positions and sizes', () => {
    const p = wizardProject({ size: '42', doors: 2 });
    const sheets = buildSheets(p, '2026-01-01');
    expect(sheets.map((s) => s.file)[4]).toBe('lv-panel-5-dimensions.png');
    const svg = dimensionSheet(p).inner;
    for (const t of ['Door Hub 1 top', 'Door Hub 2 top', 'Power supply top', 'Power supply bottom', 'Top duct', 'Side ducts', 'Rail', 'rail CL', '42&quot; overall height', '14 1/4&quot; overall width', 'Overall sizes']) expect(svg, t).toContain(t);
    expect(svg).toContain(inches(p.pos.hub2).replace('"', '&quot;'));
    expect(svg).not.toContain('approximate');
    expect(svg).not.toMatch(/NaN|undefined/);
  });
  it('gives the height of the hubs and power supply as one block', () => {
    const p = wizardProject({ size: '42', doors: 2 }), b = deviceBlock(p)!;
    expect(b.top).toBe(p.pos.hub1);
    expect(b.bottom).toBeCloseTo(p.pos.pwr + layoutPower(p.power!).length, 3);
    const svg = dimensionSheet(p).inner;
    expect(svg).toContain(`${inches(b.bottom - b.top).replace('"', '&quot;')} devices overall`);
    expect(svg).toContain('All devices together');
    p.pos.hub1 += 25.4; expect(deviceBlock(p)!.bottom - deviceBlock(p)!.top).toBeCloseTo(b.bottom - b.top - 25.4, 3);
    expect(deviceBlock(emptyProject())).toBeNull();
  });
  it('follows a moved device, flags the 28 inch estimate, and works on an empty panel', () => {
    const p = wizardProject({ size: '28', doors: 1 });
    p.pos.hub1 = 200;
    expect(dimensionSheet(p).inner).toContain('7 7/8&quot;');
    expect(dimensionSheet(p).inner).toContain('approximate');
    const e = dimensionSheet(emptyProject()).inner;
    expect(e).not.toMatch(/NaN|undefined|Door Hub|Rail end/);
  });
});
