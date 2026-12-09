import type { Project } from './schema';
import { computeBom, type BomRow } from './bom';
import { drawEnclosure, drawHub, drawPower, drawOutlet, drawPanel, outletNote, esc } from './draw';
import { RC, HUB_W, hubIds, hasRail } from './model';
import { panelGeo, ringNote } from './panel';
import { hubOfDoor } from './doors';
import { dimensionSheet } from './dimensions';
import { powerOf, layoutPower, isStrip, FUSE_PART, bridgePart, bridgeRun } from './power';

const RED = '#c0392b';
const balloon = (x: number, y: number, n: string | number, r = 7.5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="${RED}" stroke-width="1"/><text x="${x}" y="${y + r * .4}" font-size="${r * 1.13}" font-weight="700" fill="${RED}" text-anchor="middle">${n}</text>`;
const viewTitle = (x: number, y: number, t: string) => `<text x="${x}" y="${y}" font-size="13" font-weight="700" fill="#15181b" letter-spacing=".6">${t}</text>`;
const numFor = (bom: BomRow[], pn: string) => bom.find((r) => r.pn === pn)?.n ?? '?';

export interface Sheet { file: string; scale: number; vb: [number, number, number, number]; inner: string }

export function layoutSvg(P: Project, bom: BomRow[]): string {
  const p = P.pos.pwr, hx = RC + HUB_W / 2, geo = panelGeo(P);
  const panel = outletNote(P) + drawEnclosure(hasRail(P), geo) + hubIds(P).map((h) => drawHub(P, h)).join('') + drawPower(P) + P.eps.filter((e) => e.type === 'outlet').map((e) => drawOutlet(e)).join('');
  return panel + layoutCallouts(P, bom);
}

/** The numbered balloons and leaders of the layout sheet. */
export function layoutCallouts(P: Project, bom: BomRow[]): string {
  const p = P.pos.pwr, hx = RC + HUB_W / 2, geo = panelGeo(P);
  let s = '';
  const { placed } = layoutPower(powerOf(P)), strip = placed.filter((q) => isStrip(q.part.kind));
  const pts: [string | number, number, number, 'L' | 'R'][] = [
    [numFor(bom, geo.bom.enclosure[0]), 2, 260, 'L'], [numFor(bom, 'G3X3WH6'), 350, Math.round(geo.h * 0.581), 'R'], [numFor(bom, 'C3WH6'), 350, 40, 'R'],
    ...(hasRail(P) ? [[numFor(bom, '0801733'), RC + 17, geo.h - 67, 'R'] as [string | number, number, number, 'R']] : []), 
    ...hubIds(P).map((h): [string | number, number, number, 'R'] => [numFor(bom, 'UA-Hub-Door'), hx, P.pos[h] + 40, 'R']),
    ...placed.flatMap((q): [string | number, number, number, 'L' | 'R'][] =>
      q.part.kind === 'ups' ? [[numFor(bom, q.part.pn), 253, p + q.start + 33.6, 'R']]
        : q.part.kind === 'battery' ? [[numFor(bom, q.part.pn), 251.5, p + q.start + 23.6, 'R']]
          : q.part.kind === 'psu' ? [[numFor(bom, q.part.pn), 214, p + q.start + q.part.width / 2, 'R']] : []),
    ...(strip.length ? [['A', 156.75, p + (strip[0].start + strip[strip.length - 1].end) / 2 + 1, 'L'] as [string, number, number, 'L']] : []),
  ];
  for (const side of ['L', 'R'] as const) {
    const g = pts.filter((q) => q[3] === side).sort((a, b) => a[2] - b[2]);
    let prev = -1e9;
    const bx = side === 'L' ? -16 : 378;
    for (const [n, x, y] of g) {
      const by = Math.max(y, prev + 18); prev = by;
      const ex = side === 'L' ? bx + 7.5 : bx - 7.5;
      s += `<path d="M${ex} ${by}L${x} ${y}" fill="none" stroke="${RED}" stroke-width=".8"/><circle cx="${x}" cy="${y}" r="1.4" fill="${RED}"/>` + balloon(bx, by, n);
      if (n === 'A') s += `<text x="${bx}" y="${by + 15}" font-size="5.5" font-weight="700" fill="${RED}" text-anchor="middle">DETAIL A</text>`;
    }
  }
  return s;
}

/** Strip numbers each door is wired to, e.g. door1 -> [1, 3, 5]. Door names never go on the terminals. */
export function doorKey(P: Project): { name: string; nos: number[] }[] {
  const noByKey = new Map<string, number>();
  for (const q of layoutPower(powerOf(P)).placed) if (q.no) for (const k of [2 * (q.item.t ?? 0), 2 * (q.item.t ?? 0) + 1]) noByKey.set('pwr:k' + k, q.no);
  return P.eps.filter((e) => e.type === 'door').map((e) => {
    const nos = new Set<number>(), hub = hubOfDoor(P, e);
    for (const w of P.wires) for (const [mine, other] of [[w.a, w.b], [w.b, w.a]]) if ((mine.startsWith(e.id + ':') || (hub && mine.startsWith(hub + ':'))) && noByKey.has(other)) nos.add(noByKey.get(other)!);
    return { name: e.name, nos: [...nos].sort((a, b) => a - b) };
  }).filter((d) => d.nos.length);
}

export function detailSvg(P: Project, bom: BomRow[], x0: number, y0: number, W: number): { svg: string; h: number; w: number } {
  const k = 4, cfg = powerOf(P), { placed } = layoutPower(cfg);
  // a break symbol stands in for each run of supply / battery bodies
  type D = { kind: 'clip' | 'brk' | 'hesi' | 'ut' | 'og' | 'dut'; w: number; q?: (typeof placed)[number]; name?: string };
  const parts: D[] = [];
  for (const q of placed) {
    const kd = q.part.kind;
    if (kd === 'ups' || kd === 'battery' || kd === 'psu') {
      const last = parts[parts.length - 1], name = kd === 'ups' ? 'UPS' : kd === 'psu' ? 'PSU' : 'BAT';
      if (last?.kind === 'brk') { if (name === 'UPS') last.name = name; } else parts.push({ kind: 'brk', w: 14, name });
    } else parts.push({ kind: kd === 'bracket' ? 'clip' : kd === 'cover' ? 'dut' : kd === 'fuse' ? 'hesi' : q.part.color === 'og' ? 'og' : 'ut', w: q.part.width, q });
  }
  const total = parts.reduce((m, p) => m + p.w, 0) * k;
  W = Math.max(W, total + 60);
  const cy = y0 + 64 + 34 * k;
  let x = x0 + (W - total) / 2, s = '';
  const targets: { n: string | number; px: number; py: number; by?: number }[] = [];
  const seen = new Set<string>();
  /** one balloon per part number */
  const mark = (pn: string, px: number, py: number) => { if (!seen.has(pn)) { seen.add(pn); targets.push({ n: numFor(bom, pn), px, py }); } };
  s += `<rect x="${x0 + 10}" y="${cy - 17.5 * k}" width="${W - 20}" height="${35 * k}" fill="#dde1e5" stroke="#8d949a" stroke-width=".6"/><rect x="${x0 + 10}" y="${cy - 17.5 * k}" width="${W - 20}" height="${5 * k}" fill="#c3c8cd"/><rect x="${x0 + 10}" y="${cy + 12.5 * k}" width="${W - 20}" height="${5 * k}" fill="#c3c8cd"/>`;
  const center: Record<string, number> = {};
  const hesiCount: Record<string, number> = {};
  let fuseT: [number, number] | null = null, brkX: number | null = null;
  const groups: { kind: string; xs: number[] }[] = [];
  for (const d of parts) {
    const pw = d.w * k, cxp = x + pw / 2, kind = d.kind;
    if (kind === 'brk') {
      s += `<rect x="${x}" y="${cy - 19 * k}" width="${pw}" height="${38 * k}" fill="#eef0f2"/><path d="M${x + 6} ${cy - 19 * k}l-5 10 10 8 -5 10" fill="none" stroke="#5b6268" stroke-width=".8"/><path d="M${x + pw - 6} ${cy - 19 * k}l-5 10 10 8 -5 10" fill="none" stroke="#5b6268" stroke-width=".8"/><text x="${cxp}" y="${cy + 30}" font-size="6" fill="#5b6268" text-anchor="middle">${d.name}</text>`;
      brkX ??= cxp; x += pw; groups.push({ kind: 'gap', xs: [] }); continue;
    }
    const q = d.q!, up = kind === 'hesi' ? 24 : kind === 'clip' ? 24.3 : 25, dn = kind === 'hesi' ? 34 : kind === 'clip' ? 24.3 : 22.7;
    const top = cy - up * k, bot = cy + dn * k;
    const fill = kind === 'og' ? '#e07a1f' : kind === 'clip' ? '#a3a9ae' : kind === 'dut' ? '#8f9499' : '#2a2c2f';
    s += `<rect x="${x}" y="${top}" width="${pw}" height="${bot - top}" rx="1.5" fill="${fill}" stroke="${kind === 'og' ? '#8a4408' : '#111'}" stroke-width=".7"/>`;
    if (kind === 'clip') { mark(q.part.pn, cxp, bot - 10); s += `<rect x="${x + 4}" y="${top + 14}" width="${pw - 8}" height="40" fill="#c9cdd1"/><rect x="${x + 4}" y="${bot - 54}" width="${pw - 8}" height="40" fill="#c9cdd1"/>`; }
    if (kind === 'dut') mark(q.part.pn, cxp, bot - 6);
    if (kind === 'hesi' || kind === 'ut' || kind === 'og') {
      for (const sy of [top + 22, bot - 22]) s += `<circle cx="${cxp}" cy="${sy}" r="8" fill="#cfd3d7" stroke="#55595e" stroke-width=".6"/><line x1="${cxp - 5}" y1="${sy + 5}" x2="${cxp + 5}" y2="${sy - 5}" stroke="#2b2f33" stroke-width="1.6"/>`;
      if (kind === 'hesi') {
        s += `<rect x="${x + 3}" y="${bot - 94}" width="${pw - 6}" height="58" rx="2" fill="#3e4247" stroke="#111" stroke-width=".5"/>`;
        if (q.item.fuse !== false) { s += `<rect x="${cxp - 3}" y="${bot - 78}" width="6" height="30" rx="1" fill="#e9e3c9"/>`; fuseT ??= [x + 3, bot - 63]; }
        // the fuse terminal balloon points at the second one when there are two (reference layout)
        hesiCount[q.part.pn] = (hesiCount[q.part.pn] ?? 0) + 1;
        const same = parts.filter((o) => o.q?.part.pn === q.part.pn).length;
        if (hesiCount[q.part.pn] === Math.min(2, same)) mark(q.part.pn, cxp, bot - 4);
      } else mark(q.part.pn, cxp, bot - 4);
      s += `<text x="${cxp}" y="${cy + 34}" font-size="9" font-weight="700" fill="#fff" text-anchor="middle">${esc(q.label)}</text>`;
      s += `<text x="${cxp}" y="${top - 8}" font-size="10" font-weight="700" fill="#15181b" text-anchor="middle">${q.no}</text>`;
      center[q.item.id] = cxp;
      const last = groups[groups.length - 1];
      if (last?.kind === kind) last.xs.push(cxp); else groups.push({ kind, xs: [cxp] });
    } else groups.push({ kind: 'gap', xs: [] });
    x += pw;
  }
  const CAPTION: Record<string, [string, string]> = { hesi: ['Fused +24V', '#15181b'], ut: ['Negative', '#15181b'], og: ['Trigger', '#b8480a'] };
  for (const g of groups) if (g.xs.length) {
    const labels = parts.filter((d) => d.kind === g.kind && d.q && g.xs.includes(center[d.q.item.id])).map((d) => d.q!.label);
    if (g.kind === 'ut' && !labels.every((l) => /0\s*v|neg/i.test(l))) continue; // only call it negative if it is
    const [t, color] = CAPTION[g.kind];
    s += `<text x="${(g.xs[0] + g.xs[g.xs.length - 1]) / 2}" y="${cy - 34 * k - 26}" font-size="7.4" font-weight="700" fill="${color}" text-anchor="middle">${t}</text>`;
  }
  for (const color of ['red', 'gray'] as const) for (const b of cfg.bridges.filter((q) => q.part === color)) {
    const a = center[b.a], c = center[b.b]; if (a === undefined || c === undefined) continue;
    s += `<rect x="${a - 6}" y="${cy - 64}" width="${c - a + 12}" height="10" rx="2" fill="${color === 'red' ? '#d6332b' : '#bfc3c7'}" stroke="${color === 'red' ? '#8f1a14' : '#6a7076'}" stroke-width=".6"/>`;
    mark(bridgePart(color, bridgeRun(cfg, b).length).pn, (a + c) / 2, cy - 59);
  }
  targets.sort((a, b) => a.px - b.px);
  const row0 = cy + 34 * k + 22, rows: typeof targets[] = [[], []];
  for (const t of targets) {
    let r = rows.findIndex((rw) => !rw.length || t.px - rw[rw.length - 1].px >= 17);
    if (r < 0) r = 1;
    rows[r].push(t); t.by = row0 + r * 20;
  }
  for (const t of targets) s += `<path d="M${t.px} ${t.py}V${t.by! - 7.5}" fill="none" stroke="${RED}" stroke-width=".7"/><circle cx="${t.px}" cy="${t.py}" r="1.6" fill="${RED}"/>` + balloon(t.px, t.by!, t.n);
  if (fuseT) {
    const bx = brkX ?? fuseT[0] - 30;
    s += `<path d="M${bx + 7.5} ${fuseT[1]}H${fuseT[0] + 4}" fill="none" stroke="${RED}" stroke-width=".7"/><circle cx="${fuseT[0] + 4}" cy="${fuseT[1]}" r="1.6" fill="${RED}"/>` + balloon(bx, fuseT[1], numFor(bom, FUSE_PART.pn));
  }
  const by = row0 + 20 + 22, keys = doorKey(P);
  keys.forEach((d, i) => { s += `<text x="${x0 + 14}" y="${by + i * 12}" font-size="7.4" fill="#15181b"><tspan font-weight="700">${d.nos.join(' · ')}</tspan>  ${esc(d.name)}</text>`; });
  const h = by + Math.max(2, keys.length) * 12 - 2 - y0;
  return { h, w: W, svg: `<rect x="${x0}" y="${y0}" width="${W}" height="${h}" fill="#ffffff" stroke="#15181b" stroke-width=".8"/>` + viewTitle(x0 + 10, y0 + 20, 'DETAIL A — DIN RAIL TERMINAL STRIP') + s + `<text x="${x0 + W - 10}" y="${y0 + 20}" font-size="7" fill="#5b6268" text-anchor="end">enlarged 4×</text>` };
}

export function tableSvg(bom: BomRow[], x0: number, y0: number, W: number, required = ''): { svg: string; h: number } {
  const cols = [0, 22, 44, 122, 192], rh = 16, hy = y0 + 30, h = 30 + (bom.length + 1) * rh + (required ? 40 : 26);
  let tb = `<rect x="${x0}" y="${y0}" width="${W}" height="${h}" fill="#ffffff" stroke="#15181b" stroke-width=".8"/>` + viewTitle(x0 + 10, y0 + 20, 'BILL OF MATERIALS');
  tb += `<rect x="${x0}" y="${hy}" width="${W}" height="${rh}" fill="#15181b"/>`;
  ['#', 'Qty', 'Manufacturer', 'Part number', 'Description'].forEach((t, i) => { tb += `<text x="${x0 + cols[i] + 5}" y="${hy + 11}" font-size="7.6" font-weight="700" fill="#ffffff">${t}</text>`; });
  bom.forEach((r, i) => {
    const y = hy + (i + 1) * rh;
    if (i % 2) tb += `<rect x="${x0}" y="${y}" width="${W}" height="${rh}" fill="#f1f2f3"/>`;
    tb += balloon(x0 + 11, y + 8, r.n, 6);
    tb += `<text x="${x0 + cols[1] + 5}" y="${y + 10.8}" font-size="7.6" fill="#15181b">${r.qty}</text><text x="${x0 + cols[2] + 5}" y="${y + 10.8}" font-size="7.2" fill="#15181b">${esc(r.manufacturer)}</text>`;
    tb += `<text x="${x0 + cols[3] + 5}" y="${y + 10.8}" font-size="7.8" font-weight="700" fill="#15181b">${esc(r.pn)}</text><text x="${x0 + cols[4] + 5}" y="${y + 10.8}" font-size="6.8" fill="#15181b">${esc(r.desc)}</text>`;
  });
  tb += `<text x="${x0 + 10}" y="${hy + (bom.length + 1) * rh + 17}" font-size="6.6" fill="#5b6268">Duplex receptacles by others, recommended to be on generator power. Field cable, hookup wire and ferrules not listed.</text>`;
  if (required) tb += `<text x="${x0 + 10}" y="${hy + (bom.length + 1) * rh + 30}" font-size="8.4" font-weight="700" fill="${RED}">${esc(required)}</text>`;
  return { svg: tb, h };
}

export const sheetSvg = (s: Sheet) => {
  const [x, y, w, h] = s.vb;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w * s.scale}" height="${h * s.scale}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff"/>${s.inner}</svg>`;
};

/** A project name made safe to use in a file name. */
export const fileBase = (name?: string) => (name ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').replace(/^[ .-]+|[ .-]+$/g, '').slice(0, 80) || 'lv-panel';

/** Font files an SVG must carry so it looks the same on any computer. */
export const SHEET_FONTS = [
  ['Barlow', 400, 'Barlow-Regular'], ['Barlow', 600, 'Barlow-SemiBold'], ['Barlow', 700, 'Barlow-Bold'],
  ['Barlow Condensed', 600, 'BarlowCondensed-SemiBold'], ['Barlow Condensed', 700, 'BarlowCondensed-Bold'],
] as const;
/** Embed the fonts (base64, in SHEET_FONTS order) into a standalone SVG file. */
export function embedFonts(svg: string, base64: string[]): string {
  const css = SHEET_FONTS.map(([family, weight], i) => `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/ttf;base64,${base64[i]}) format('truetype')}`).join('');
  // text without its own font-family inherits Barlow from the root element
  return svg.replace(/^<svg ([^>]*)>/, (_, attrs) => `<svg ${attrs} font-family="Barlow, Arial, sans-serif"><style>${css}</style>`);
}

/** The five export sheets. `date` is injected so output is deterministic. */
export function buildSheets(P: Project, date: string, title?: string): Sheet[] {
  const bom = computeBom(P), geo = panelGeo(P), VB = geo.vb;
  title ??= `Low Voltage Panel · On-Q ${geo.bom.enclosure[0]}`;
  const head = (x: number, y: number, t: string) => `<text x="${x}" y="${y + 28}" font-size="10" font-weight="700" fill="${RED}">${ringNote(P)}</text><text x="${x}" y="${y}" font-size="20" font-weight="700" fill="#15181b">${t}</text><text x="${x}" y="${y + 14}" font-size="9" fill="#5b6268">${esc(title)} · ${date}</text>`;
  const dim = dimensionSheet(P, (pn) => numFor(bom, pn));
  const det = detailSvg(P, bom, 0, 0, 470), tb = tableSvg(bom, 0, 0, 470, ringNote(P));
  const hasStrip = layoutPower(powerOf(P)).placed.some((q) => isStrip(q.part.kind));
  // wiring, layout and dimensions share one canvas so the panel is the same size and in the same place on all three
  const raw: [number, number, number, number][] = [[VB.x, VB.y - 44, VB.w, VB.h + 44], [-44, -64, 450, geo.h + 83], [dim.vb[0], dim.vb[1] - 44, dim.vb[2], dim.vb[3] + 44]];
  const cx = Math.min(...raw.map((r) => r[0])), cy = Math.min(...raw.map((r) => r[1]));
  const common: [number, number, number, number] = [cx, cy, Math.max(...raw.map((r) => r[0] + r[2])) - cx, Math.max(...raw.map((r) => r[1] + r[3])) - cy];
  const title2 = (t: string) => head(cx + 12, cy + 24, t);
  const sheets: Sheet[] = [
    { file: 'lv-panel-1-wiring.png', scale: 3, vb: common, inner: title2('Wiring') + drawPanel(P) },
    { file: 'lv-panel-2-layout.png', scale: 3, vb: common, inner: title2('Panel layout') + layoutSvg(P, bom) },
    { file: 'lv-panel-3-detail-a.png', scale: 5, vb: [-12, -12, det.w + 24, det.h + 24], inner: det.svg },
    { file: 'lv-panel-4-bom.png', scale: 5, vb: [-12, -12, 494, tb.h + 24], inner: tb.svg },
    { file: 'lv-panel-5-dimensions.png', scale: 3, vb: common, inner: title2('Dimensions (inches)') + dim.inner },
  ];
  // with no terminal strip there is nothing to detail
  return hasStrip ? sheets : sheets.filter((s) => !s.file.includes('detail-a'));
}
