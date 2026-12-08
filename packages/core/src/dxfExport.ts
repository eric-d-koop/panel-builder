import type { Project } from './schema';
import { panelGeo, ringNote } from './panel';
import { terms, termText, wireColor, hubIds, hubName, hasRail, PW, VB } from './model';
import { routes } from './route';
import { computeBom } from './bom';
import { drawEnclosure, drawHub, drawPower, drawEp, outletNote, OUTLET_NOTE } from './draw';
import { layoutCallouts, detailSvg } from './sheets';
import { dimensionSheet } from './dimensions';
import { hubOfDoor } from './doors';
import { powerOf, layoutPower, isStrip } from './power';

/**
 * One DXF (R12, the most widely readable form) with every view side by side, in inches at true size (Detail A is 4x).
 * Geometry is taken from the same drawing code as the other exports, so the DXF cannot drift from the sheets.
 */
const MM = 25.4;
/** layer -> AutoCAD colour index */
export const DXF_LAYERS: Record<string, number> = {
  'PNL-ENCLOSURE': 7, 'PNL-DUCT': 8, 'PNL-RAIL': 9, 'PNL-HOLES': 8, 'DEV-HUB': 7, 'DEV-POWER': 7, 'DEV-OUTLET': 7, 'FIELD': 7, 'TERMINALS': 7,
  'WIRE-RED': 1, 'WIRE-BLACK': 7, 'WIRE-WHITE': 9, 'WIRE-GREEN': 3, 'WIRE-BLUE': 5, 'WIRE-BROWN': 32, 'WIRE-PURPLE': 202,
  'DIMENSIONS': 5, 'BALLOONS': 1, 'DETAIL-A': 7, 'SCHEDULES': 7, 'NOTES': 1,
};

/** DXF R12 text is plain ASCII. */
export const ascii = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/[−–—·]/g, '-').replace(/×/g, 'x').replace(/⎓/g, 'DC').replace(/…/g, '...').replace(/→/g, '->')
  .normalize('NFKD').replace(/[^\x20-\x7e]/g, '');

type Out = string[];
const pair = (o: Out, ...kv: (string | number)[]) => { for (let i = 0; i < kv.length; i += 2) o.push(String(kv[i]), typeof kv[i + 1] === 'number' && !Number.isInteger(kv[i + 1]) ? (kv[i + 1] as number).toFixed(5) : String(kv[i + 1])); };

/** Maps drawing coordinates (y down) to DXF inches (y up). `k` = millimetres per drawing unit. */
interface Frame { dx: number; dy: number; k: number }
const X = (f: Frame, x: number) => (f.dx + x * f.k) / MM;
const Y = (f: Frame, y: number) => -(f.dy + y * f.k) / MM;

const line = (o: Out, f: Frame, layer: string, x1: number, y1: number, x2: number, y2: number) => pair(o, 0, 'LINE', 8, layer, 10, X(f, x1), 20, Y(f, y1), 11, X(f, x2), 21, Y(f, y2));
const circle = (o: Out, f: Frame, layer: string, x: number, y: number, r: number) => pair(o, 0, 'CIRCLE', 8, layer, 10, X(f, x), 20, Y(f, y), 40, (r * f.k) / MM);
function polyline(o: Out, f: Frame, layer: string, pts: [number, number][], closed = false) {
  pair(o, 0, 'POLYLINE', 8, layer, 66, 1, 70, closed ? 1 : 0);
  for (const [x, y] of pts) pair(o, 0, 'VERTEX', 8, layer, 10, X(f, x), 20, Y(f, y));
  pair(o, 0, 'SEQEND', 8, layer);
}
function text(o: Out, f: Frame, layer: string, x: number, y: number, s: string, size: number, anchor = 'start', angle = 0) {
  const t = ascii(s).trim(); if (!t) return;
  const h = (size * 0.72 * f.k) / MM, just = anchor === 'middle' ? 1 : anchor === 'end' ? 2 : 0;
  pair(o, 0, 'TEXT', 8, layer, 10, X(f, x), 20, Y(f, y), 40, h, 1, t);
  if (angle) pair(o, 50, angle);
  if (just) pair(o, 72, just, 11, X(f, x), 21, Y(f, y));
}

const attr = (a: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(a)?.[1];
const num = (a: string, name: string, d = 0) => +(attr(a, name) ?? d);

/** Straight-segment points of a path (curves and arcs are reduced to their end points). */
function pathPoints(d: string): { pts: [number, number][]; closed: boolean }[] {
  const out: { pts: [number, number][]; closed: boolean }[] = [];
  let x = 0, y = 0, cur: [number, number][] = [];
  for (const [, c, rest] of d.matchAll(/([MLHVCAQZmlhvcaqz])([^MLHVCAQZmlhvcaqz]*)/g)) {
    const n = (rest.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number), rel = c === c.toLowerCase(), u = c.toUpperCase();
    if (u === 'Z') { if (cur.length > 1) out.push({ pts: cur, closed: true }); cur = []; continue; }
    const step = u === 'H' || u === 'V' ? 1 : u === 'C' ? 6 : u === 'A' ? 7 : u === 'Q' ? 4 : 2;
    for (let i = 0; i + step <= n.length; i += step) {
      if (u === 'H') x = rel ? x + n[i] : n[i];
      else if (u === 'V') y = rel ? y + n[i] : n[i];
      else { const ex = n[i + step - 2], ey = n[i + step - 1]; x = rel ? x + ex : ex; y = rel ? y + ey : ey; }
      if (u === 'M' && i === 0) { if (cur.length > 1) out.push({ pts: cur, closed: false }); cur = []; }
      cur.push([x, y]);
    }
  }
  if (cur.length > 1) out.push({ pts: cur, closed: false });
  return out;
}

/** Convert a fragment produced by the drawing functions. `layerOf` chooses the layer for each element. */
export function svgToEntities(o: Out, f: Frame, svg: string, layerOf: (tag: string, attrs: string, body: string) => string) {
  for (const m of svg.matchAll(/<(rect|circle|line|path)\b([^>]*?)\/?>|<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
    const [, tag, a = '', ta, body = ''] = m;
    if (!tag) {
      const rot = /rotate\((-?[\d.]+)/.exec(attr(ta, 'transform') ?? '')?.[1];
      text(o, f, layerOf('text', ta, body), num(ta, 'x'), num(ta, 'y'), body.replace(/<[^>]+>/g, ''), num(ta, 'font-size', 10), attr(ta, 'text-anchor'), rot ? -+rot : 0);
      continue;
    }
    const fill = attr(a, 'fill') ?? '', stroke = attr(a, 'stroke');
    // hit areas, drop shadows and white label backings are screen furniture, not geometry
    if ((fill === 'transparent' && !stroke) || stroke === 'transparent' || /^#000000(22|66)$/.test(fill) || (fill === '#ffffff' && !stroke && tag === 'rect')) continue;
    const layer = layerOf(tag, a, '');
    if (tag === 'rect') {
      const x = num(a, 'x'), y = num(a, 'y'), w = num(a, 'width'), h = num(a, 'height');
      if (w > 0 && h > 0) polyline(o, f, layer, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true);
    } else if (tag === 'circle') circle(o, f, layer, num(a, 'cx'), num(a, 'cy'), num(a, 'r'));
    else if (tag === 'line') line(o, f, layer, num(a, 'x1'), num(a, 'y1'), num(a, 'x2'), num(a, 'y2'));
    else for (const p of pathPoints(attr(a, 'd') ?? '')) polyline(o, f, layer, p.pts, p.closed);
  }
}

const enclosureLayer = (tag: string, a: string, body: string) => {
  const fill = attr(a, 'fill') ?? '';
  if (tag === 'circle') return 'PNL-HOLES';
  if (tag === 'text' ? /PANDUIT/.test(body) : fill === '#f1f2f3' || fill === '#8e959b') return 'PNL-DUCT';
  if (['#d9dde1', '#b2b8be', '#7d858c'].includes(fill)) return 'PNL-RAIL';
  return 'PNL-ENCLOSURE';
};
const on = (layer: string) => () => layer;

export function buildDxf(P: Project, date: string): string {
  const geo = panelGeo(P), T = terms(P), R = routes(P, T), bom = computeBom(P);
  const blocks: Out = [], ents: Out = [];
  const local: Frame = { dx: 0, dy: 0, k: 1 };
  /** Define a block once (drawn in panel coordinates) and place it in a view. */
  const block = (name: string, draw: (o: Out) => void) => {
    pair(blocks, 0, 'BLOCK', 8, '0', 2, name, 70, 0, 10, 0, 20, 0, 3, name);
    draw(blocks);
    pair(blocks, 0, 'ENDBLK', 8, '0');
  };
  const insert = (f: Frame, name: string, layer: string) => pair(ents, 0, 'INSERT', 8, layer, 2, name, 10, X(f, 0), 20, Y(f, 0));

  block('ENCLOSURE', (o) => svgToEntities(o, local, drawEnclosure(hasRail(P), geo).replace(/<rect x="-230"[^>]*\/>/, ''), enclosureLayer));
  const devices: [string, string][] = [];
  for (const h of hubIds(P)) { const n = 'DOOR_HUB_' + h.slice(3); block(n, (o) => svgToEntities(o, local, drawHub(P, h), on('DEV-HUB'))); devices.push([n, 'DEV-HUB']); }
  if (layoutPower(powerOf(P)).length) { block('POWER_SUPPLY', (o) => svgToEntities(o, local, drawPower(P), on('DEV-POWER'))); devices.push(['POWER_SUPPLY', 'DEV-POWER']); }
  const field: [string, string][] = [];
  // numbered per kind; a door takes the number of its hub (DOOR_1 goes with DOOR_HUB_1)
  const used = new Set<string>();
  P.eps.forEach((e) => {
    const kind = e.type === 'door' ? 'DOOR' : e.type === 'net' ? 'NETWORK' : 'OUTLET';
    let no = +(e.type === 'door' ? hubOfDoor(P, e)?.slice(3) ?? 1 : 1);
    while (used.has(`${kind}_${no}`)) no++;
    const n = `${kind}_${no}`, layer = e.type === 'outlet' ? 'DEV-OUTLET' : 'FIELD';
    used.add(n);
    block(n, (o) => svgToEntities(o, local, drawEp(P, e), on(layer)));
    field.push([n, layer]);
  });

  const title = (f: Frame, x: number, y: number, s: string) => { text(ents, f, 'NOTES', x, y, s, 26); text(ents, f, 'NOTES', x, y + 20, `${ringNote(P)}`, 12); };
  const panel = (f: Frame) => { insert(f, 'ENCLOSURE', 'PNL-ENCLOSURE'); for (const [n, l] of devices) insert(f, n, l); };
  const GAP = 150;
  let x = 0;
  /* view 1: wiring */
  const w: Frame = { dx: x - VB.x, dy: 0, k: 1 };
  title(w, VB.x, -90, `WIRING - On-Q ${geo.bom.enclosure[0]} - ${date}`);
  panel(w);
  for (const [n, l] of field) insert(w, n, l);
  for (const wire of P.wires) if (R[wire.id]) polyline(ents, w, 'WIRE-' + wireColor(P, wire, T).toUpperCase(), R[wire.id]);
  for (const t of Object.values(T)) circle(ents, w, 'TERMINALS', t.x, t.y, 2.2);
  if (outletNote(P)) text(ents, w, 'NOTES', PW / 2, geo.h + 14, OUTLET_NOTE, 12, 'middle');
  x += VB.w + GAP;
  /* view 2: panel layout with balloons */
  const l: Frame = { dx: x + 60, dy: 0, k: 1 };
  title(l, -40, -90, 'PANEL LAYOUT');
  panel(l);
  for (const [n, layer] of field.filter(([n]) => n.startsWith('OUTLET'))) insert(l, n, layer);
  svgToEntities(ents, l, layoutCallouts(P, bom), on('BALLOONS'));
  x += 520 + GAP;
  /* view 3: dimensions */
  const dim = dimensionSheet(P), d: Frame = { dx: x - dim.vb[0], dy: 0, k: 1 };
  title(d, dim.vb[0], -150, 'DIMENSIONS (INCHES)');
  panel(d);
  for (const [n, layer] of field.filter(([n]) => n.startsWith('OUTLET'))) insert(d, n, layer);
  svgToEntities(ents, d, dim.annotations, on('DIMENSIONS'));
  x += dim.vb[2] + GAP;
  /* view 4: Detail A, 4x */
  if (layoutPower(powerOf(P)).placed.some((q) => isStrip(q.part.kind))) {
    const det = detailSvg(P, bom, 0, 0, 470), f: Frame = { dx: x, dy: 0, k: 1 };
    title(f, 0, -60, 'DETAIL A - TERMINAL STRIP (4X)');
    svgToEntities(ents, f, det.svg, (tag, a) => (attr(a, 'stroke') === '#c0392b' || attr(a, 'fill') === '#c0392b' ? 'BALLOONS' : 'DETAIL-A'));
    x += det.w + GAP;
  }
  /* view 5: schedules */
  const s: Frame = { dx: x, dy: 0, k: 1 };
  const table = (top: number, name: string, head: string[], cols: number[], rows: (string | number)[][]) => {
    const rh = 18, width = cols[cols.length - 1];
    text(ents, s, 'SCHEDULES', 0, top - 8, name, 18);
    [head, ...rows].forEach((row, i) => row.forEach((cell, c) => text(ents, s, 'SCHEDULES', cols[c] + 5, top + i * rh + 13, String(cell), i ? 11 : 12)));
    for (let i = 0; i <= rows.length + 1; i++) line(ents, s, 'SCHEDULES', 0, top + i * rh, width, top + i * rh);
    for (const cx of cols) line(ents, s, 'SCHEDULES', cx, top, cx, top + (rows.length + 1) * rh);
    return top + (rows.length + 1) * rh;
  };
  let y = table(30, 'BILL OF MATERIALS', ['#', 'Qty', 'Manufacturer', 'Part number', 'Description'], [0, 35, 70, 190, 310, 760], bom.map((r) => [r.n, r.qty, r.manufacturer, r.pn, r.desc]));
  text(ents, s, 'NOTES', 0, y + 18, ringNote(P), 12);
  text(ents, s, 'NOTES', 0, y + 34, `Duplex receptacles by others. ${OUTLET_NOTE}. Field cable, hookup wire and ferrules not listed.`, 11);
  const end = (id: string) => { const t = T[id]; return `${termText(t, ' - ')}${P.labels[id] ? ` (${P.labels[id]})` : ''}`; };
  table(y + 80, 'WIRE LIST', ['From', 'To', 'Colour'], [0, 345, 690, 760], P.wires.filter((q) => T[q.a] && T[q.b]).map((q) => [end(q.a), end(q.b), wireColor(P, q, T)]));

  const o: Out = [];
  pair(o, 0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 1, 9, '$MEASUREMENT', 70, 0, 0, 'ENDSEC');
  pair(o, 0, 'SECTION', 2, 'TABLES');
  pair(o, 0, 'TABLE', 2, 'LTYPE', 70, 1, 0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid line', 72, 65, 73, 0, 40, 0, 0, 'ENDTAB');
  pair(o, 0, 'TABLE', 2, 'LAYER', 70, Object.keys(DXF_LAYERS).length);
  for (const [name, colour] of Object.entries(DXF_LAYERS)) pair(o, 0, 'LAYER', 2, name, 70, 0, 62, colour, 6, 'CONTINUOUS');
  pair(o, 0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS');
  o.push(...blocks);
  pair(o, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  for (const v of ents) o.push(v);
  pair(o, 0, 'ENDSEC', 0, 'EOF');
  return o.join('\r\n') + '\r\n';
}
