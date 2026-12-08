import DxfParser from 'dxf-parser';
import { f, type BlockDraft } from './types';

type P = { x: number; y: number };
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * DXF -> block draft. Scale is recovered from a DIMENSION whose two definition points are known:
 * mm per drawing unit = measured value / distance between the points. Terminal candidates are small
 * circles; they are always low confidence and need review.
 */
export function parseDxf(text: string, unitsToMm = 1): BlockDraft {
  const dxf: any = new DxfParser().parseSync(text);
  const ents: any[] = dxf?.entities ?? [];
  const d: BlockDraft = { kind: 'block', dimensions: [], terminals: [], texts: [], warnings: [] };

  // 1. scale from dimensions
  const scales: number[] = [];
  for (const e of ents.filter((x) => x.type === 'DIMENSION')) {
    const p1 = e.linearOrAngularPoint1, p2 = e.linearOrAngularPoint2, m = e.actualMeasurement;
    if (p1 && p2 && m > 0) {
      const dd = dist(p1, p2);
      if (dd > 0) { scales.push(m / dd); d.dimensions.push({ label: e.text && e.text !== '<>' ? e.text : String(m), mm: m, source: 'DIMENSION' }); }
    } else if (m > 0) d.dimensions.push({ label: String(m), mm: m, source: 'DIMENSION (no endpoints)' });
  }
  let scale = unitsToMm, scaleConf = 0.4, scaleSrc = 'assumed units';
  if (scales.length) {
    scales.sort((a, b) => a - b);
    scale = scales[Math.floor(scales.length / 2)];
    const spread = (scales[scales.length - 1] - scales[0]) / scale;
    scaleConf = spread < 0.01 ? 0.95 : 0.6;
    scaleSrc = `${scales.length} dimension(s)`;
    if (spread >= 0.01) d.warnings.push('Dimensions disagree on scale; check the drawing.');
  } else d.warnings.push('No usable DIMENSION entities: scale assumed from DXF units. Calibrate in the block editor.');
  d.scale = f(scale, scaleConf, scaleSrc);

  // 2. outline = bounding box of lines/polylines (largest closed polyline wins if present)
  const pts: P[] = [];
  const polys = ents.filter((e) => (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.vertices?.length >= 3);
  const bbox = (vs: P[]) => ({ minx: Math.min(...vs.map((v) => v.x)), maxx: Math.max(...vs.map((v) => v.x)), miny: Math.min(...vs.map((v) => v.y)), maxy: Math.max(...vs.map((v) => v.y)) });
  let box: ReturnType<typeof bbox> | null = null, conf = 0.6;
  const closed = polys.filter((p) => p.shape || (p.vertices.length >= 4 && dist(p.vertices[0], p.vertices[p.vertices.length - 1]) < 1e-6));
  if (closed.length) { box = closed.map((p) => bbox(p.vertices)).sort((a, b) => (b.maxx - b.minx) * (b.maxy - b.miny) - (a.maxx - a.minx) * (a.maxy - a.miny))[0]; conf = 0.85; }
  else { for (const e of ents) { if (e.type === 'LINE') pts.push(...e.vertices); else if (e.vertices) pts.push(...e.vertices); } if (pts.length) box = bbox(pts); }
  if (box) {
    const w = +((box.maxx - box.minx) * scale).toFixed(2), h = +((box.maxy - box.miny) * scale).toFixed(2);
    d.dimensionsMm = f({ w, h }, Math.min(conf, scaleConf), 'outline bounding box');
    // cross-check against stated dimensions
    const stated = d.dimensions.map((x) => x.mm);
    if (stated.length && ![w, h].some((v) => stated.some((s) => Math.abs(s - v) / s < 0.02))) d.warnings.push('Outline size does not match any stated dimension.');
  } else d.warnings.push('No outline geometry found.');

  // 3. text: part number / name candidates
  for (const e of ents.filter((x) => x.type === 'TEXT' || x.type === 'MTEXT')) { const t = String(e.text ?? '').replace(/\\P/g, ' ').replace(/\{|\}|\\[A-Za-z][^;]*;/g, '').trim(); if (t) d.texts.push(t); }
  const pn = d.texts.find((t) => /^[A-Z0-9][A-Z0-9\-\/.]{4,}$/i.test(t) && (/\d/.test(t) || (t.match(/-/g) || []).length >= 2));
  if (pn) d.partNumber = f(pn, 0.5, 'TEXT');
  if (d.texts[0]) d.name = f(d.texts[0], 0.4, 'TEXT');

  // 4. terminal candidates: small circles, ordered left-to-right then top-to-bottom, relative to the outline origin
  const o = box ?? { minx: 0, miny: 0, maxx: 0, maxy: 0 };
  const circles = ents.filter((e) => e.type === 'CIRCLE' && e.radius * scale < 5).sort((a, b) => a.center.y - b.center.y || a.center.x - b.center.x);
  circles.forEach((c, i) => d.terminals.push({ key: 't' + i, name: `Terminal ${i + 1}`, x: +((c.center.x - o.minx) * scale).toFixed(2), y: +((o.maxy - c.center.y) * scale).toFixed(2), confidence: 0.4 }));
  if (circles.length) d.warnings.push(`${circles.length} circle(s) proposed as terminals; names and groups need review.`);
  return d;
}
