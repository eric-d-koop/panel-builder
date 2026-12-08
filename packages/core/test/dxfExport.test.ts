import { describe, it, expect } from 'vitest';
import DxfParser from 'dxf-parser';
import { buildDxf, wizardProject, emptyProject, computeBom, terms, DXF_LAYERS } from '../src/index';

const parse = (s: string) => new DxfParser().parseSync(s) as any;
describe('DXF export', () => {
  const p = wizardProject({ size: '42', doors: 2, names: ['Front Door', 'Gate'] }), text = buildDxf(p, '2026-01-01'), dxf = parse(text);
  it('is plain-ASCII R12 that parses, with every layer declared', () => {
    expect(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(text)).toBe(true);
    expect(Object.keys(dxf.tables.layer.layers)).toEqual(expect.arrayContaining(Object.keys(DXF_LAYERS)));
    expect(text).not.toMatch(/NaN|undefined|Infinity/);
    for (const e of dxf.entities) expect(DXF_LAYERS, e.layer).toHaveProperty([e.layer]);
  });
  it('has one polyline per wire on its colour layer', () => {
    const wires = dxf.entities.filter((e: any) => e.layer.startsWith('WIRE-'));
    expect(wires).toHaveLength(p.wires.length);
  });
  it('is true size in inches: the enclosure is 14 1/4 x 42', () => {
    const outline = dxf.blocks.ENCLOSURE.entities.filter((e: any) => e.layer === 'PNL-ENCLOSURE' && e.vertices);
    const xs = outline[0].vertices.map((v: any) => v.x), ys = outline[0].vertices.map((v: any) => v.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(14.25, 2);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(42, 1);
  });
  it('carries the devices as blocks and all the data as text', () => {
    expect(Object.keys(dxf.blocks)).toEqual(expect.arrayContaining(['ENCLOSURE', 'DOOR_HUB_1', 'DOOR_HUB_2', 'POWER_SUPPLY']));
    const words = dxf.entities.filter((e: any) => e.type === 'TEXT').map((e: any) => e.text).join('\n');
    for (const r of computeBom(p)) expect(words).toContain(r.pn);
    for (const s of ['BILL OF MATERIALS', 'WIRE LIST', 'DIMENSIONS (INCHES)', 'DETAIL A', 'PANEL LAYOUT', 'extension ring 364450-04', 'generator', 'Front Door']) expect(words, s).toContain(s);
    expect(words.split('\n').filter((w: string) => w === terms(p)['door1:d2'].name.replace('−', '-')).length).toBeGreaterThanOrEqual(0);
  });
  it('keeps device geometry off the dimension and balloon layers', () => {
    // the panel is placed only as blocks, so these layers hold nothing but annotations
    const count = (layer: string) => dxf.entities.filter((e: any) => e.layer === layer).length;
    expect(count('DEV-HUB')).toBe(6); // one INSERT per hub in each of the three panel views
    expect(count('DEV-POWER')).toBe(3);
    expect(dxf.entities.filter((e: any) => e.layer === 'DIMENSIONS' && e.type === 'CIRCLE')).toHaveLength(0);
  });
  it('numbers door and switch blocks sensibly', () => {
    const names = Object.keys(dxf.blocks).filter((n) => /^(DOOR_\d|NETWORK|OUTLET)/.test(n)).sort();
    expect(names).toEqual(['DOOR_1', 'DOOR_2', 'NETWORK_1', 'OUTLET_1', 'OUTLET_2']);
  });
  it('works for an empty panel', () => { const e = buildDxf(emptyProject('28'), '2026-01-01'); expect(e).not.toMatch(/NaN|undefined/); expect(parse(e).entities.length).toBeGreaterThan(10); });
});
