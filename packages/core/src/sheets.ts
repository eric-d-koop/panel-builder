import type { Project } from './schema';
import { computeBom, type BomRow } from './bom';
import { drawEnclosure, drawHub, drawPower, drawOutlet, drawPanel, esc } from './draw';
import { RC, VB, HUB_W } from './model';

const RED = '#c0392b';
const balloon = (x: number, y: number, n: string | number, r = 7.5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="${RED}" stroke-width="1"/><text x="${x}" y="${y + r * .4}" font-size="${r * 1.13}" font-weight="700" fill="${RED}" text-anchor="middle">${n}</text>`;
const viewTitle = (x: number, y: number, t: string) => `<text x="${x}" y="${y}" font-size="13" font-weight="700" fill="#15181b" letter-spacing=".6">${t}</text>`;
const numFor = (bom: BomRow[], pn: string) => bom.find((r) => r.pn === pn)?.n ?? '?';

export interface Sheet { file: string; scale: number; vb: [number, number, number, number]; inner: string }

export function layoutSvg(P: Project, bom: BomRow[]): string {
  const p = P.pos.pwr, hx = RC + HUB_W / 2;
  let s = drawEnclosure() + drawHub(P, 'hub1') + drawHub(P, 'hub2') + drawPower(P) + P.eps.filter((e) => e.type === 'outlet').map((e) => drawOutlet(e)).join('');
  const pts: [string | number, number, number, 'L' | 'R'][] = [
    [numFor(bom, 'EN4280'), 2, 260, 'L'], [numFor(bom, 'G3X3WH6'), 350, 620, 'R'], [numFor(bom, 'C3WH6'), 350, 40, 'R'],
    [numFor(bom, '0801733'), RC + 17, 1000, 'R'], [numFor(bom, 'UA-Hub-Door'), hx, P.pos.hub1 + 40, 'R'], [numFor(bom, 'UA-Hub-Door'), hx, P.pos.hub2 + 40, 'R'],
    [numFor(bom, '1359613'), 253, p + 92, 'R'], [numFor(bom, '1394729'), 251.5, p + 30, 'R'], ['A', 156.75, p + 146, 'L'],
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

export function detailSvg(P: Project, bom: BomRow[], x0: number, y0: number, W: number): { svg: string; h: number } {
  const k = 4;
  const names = ['door1', 'door2'].map((id, i) => esc(P.eps.find((e) => e.id === id)?.name ?? 'Door ' + (i + 1)));
  type Part = [string, number, string?, number?];
  const parts: Part[] = [['clip', 5.15], ['brk', 14], ['hesi', 6.2, 'F1', 0], ['hesi', 6.2, 'F2', 1], ['ut', 6.2, '0V', 0], ['ut', 6.2, '0V', 1], ['og', 6.2, 'TRG', 0], ['og', 6.2, 'TRG', 1], ['dut', 2.2], ['clip', 5.15]];
  const total = parts.reduce((m, p) => m + p[1], 0) * k;
  const cy = y0 + 64 + 34 * k;
  let x = x0 + (W - total) / 2, s = '', num = 1;
  const tg: Record<string, [number, number][]> = {};
  const add = (key: string | number, px: number, py: number) => { (tg[key] = tg[key] || []).push([px, py]); };
  const N = { clip: numFor(bom, '3022276'), hesi: numFor(bom, '3046032'), fuse: numFor(bom, '0477002.MXP'), ut: numFor(bom, '3045143'), og: numFor(bom, '3045101'), dut: numFor(bom, '3047028'), red: numFor(bom, '3030336'), gy: numFor(bom, '3032237') };
  s += `<rect x="${x0 + 10}" y="${cy - 17.5 * k}" width="${W - 20}" height="${35 * k}" fill="#dde1e5" stroke="#8d949a" stroke-width=".6"/><rect x="${x0 + 10}" y="${cy - 17.5 * k}" width="${W - 20}" height="${5 * k}" fill="#c3c8cd"/><rect x="${x0 + 10}" y="${cy + 12.5 * k}" width="${W - 20}" height="${5 * k}" fill="#c3c8cd"/>`;
  const groupX: Record<string, number[]> = {};
  let fuseT: [number, number] | null = null, brkX = 0, clipSeen = false;
  for (const [kind, w, label, door] of parts) {
    const pw = w * k, cxp = x + pw / 2;
    if (kind === 'brk') {
      s += `<rect x="${x}" y="${cy - 19 * k}" width="${pw}" height="${38 * k}" fill="#eef0f2"/><path d="M${x + 6} ${cy - 19 * k}l-5 10 10 8 -5 10" fill="none" stroke="#5b6268" stroke-width=".8"/><path d="M${x + pw - 6} ${cy - 19 * k}l-5 10 10 8 -5 10" fill="none" stroke="#5b6268" stroke-width=".8"/><text x="${cxp}" y="${cy + 30}" font-size="6" fill="#5b6268" text-anchor="middle">UPS</text>`;
      brkX = cxp; x += pw; continue;
    }
    const up = kind === 'hesi' ? 34 : kind === 'clip' ? 24.3 : 25, dn = kind === 'hesi' ? 24 : kind === 'clip' ? 24.3 : 22.7;
    const top = cy - up * k, bot = cy + dn * k;
    const fill = kind === 'og' ? '#e07a1f' : kind === 'clip' ? '#a3a9ae' : kind === 'dut' ? '#8f9499' : '#2a2c2f';
    s += `<rect x="${x}" y="${top}" width="${pw}" height="${bot - top}" rx="1.5" fill="${fill}" stroke="${kind === 'og' ? '#8a4408' : '#111'}" stroke-width=".7"/>`;
    if (kind === 'clip') { if (!clipSeen) { add(N.clip, cxp, bot - 10); clipSeen = true; } s += `<rect x="${x + 4}" y="${top + 14}" width="${pw - 8}" height="40" fill="#c9cdd1"/><rect x="${x + 4}" y="${bot - 54}" width="${pw - 8}" height="40" fill="#c9cdd1"/>`; }
    if (kind === 'dut') add(N.dut, cxp, bot - 6);
    if (['hesi', 'ut', 'og'].includes(kind)) {
      for (const sy of [top + 22, bot - 22]) s += `<circle cx="${cxp}" cy="${sy}" r="8" fill="#cfd3d7" stroke="#55595e" stroke-width=".6"/><line x1="${cxp - 5}" y1="${sy + 5}" x2="${cxp + 5}" y2="${sy - 5}" stroke="#2b2f33" stroke-width="1.6"/>`;
      if (kind === 'hesi') { s += `<rect x="${x + 3}" y="${top + 36}" width="${pw - 6}" height="58" rx="2" fill="#3e4247" stroke="#111" stroke-width=".5"/><rect x="${cxp - 3}" y="${top + 48}" width="6" height="30" rx="1" fill="#e9e3c9"/>`; if (door === 1) add(N.hesi, cxp, bot - 4); if (door === 0) fuseT = [x + 3, top + 63]; }
      if (kind === 'ut' && door === 0) add(N.ut, cxp, bot - 4);
      if (kind === 'og' && door === 0) add(N.og, cxp, bot - 4);
      s += `<text x="${cxp}" y="${cy + 34}" font-size="9" font-weight="700" fill="#fff" text-anchor="middle">${label}</text>`;
      s += `<text x="${cxp}" y="${top - 8}" font-size="10" font-weight="700" fill="#15181b" text-anchor="middle">${num++}</text>`;
      (groupX[kind] = groupX[kind] || []).push(cxp);
    }
    x += pw;
  }
  const g = (kind: string, t: string, c: string) => { const xs = groupX[kind]; s += `<text x="${(xs[0] + xs[1]) / 2}" y="${cy - 34 * k - 26}" font-size="7.4" font-weight="700" fill="${c}" text-anchor="middle">${t}</text>`; };
  g('hesi', 'Fused +24V', '#15181b'); g('ut', 'Negative', '#15181b'); g('og', 'Unlock signal', '#b8480a');
  const [h0, h1] = groupX.hesi, [u0, u1] = groupX.ut;
  s += `<rect x="${h0 - 6}" y="${cy - 7}" width="${h1 - h0 + 12}" height="10" rx="2" fill="#d6332b" stroke="#8f1a14" stroke-width=".6"/><rect x="${u0 - 6}" y="${cy - 7}" width="${u1 - u0 + 12}" height="10" rx="2" fill="#bfc3c7" stroke="#6a7076" stroke-width=".6"/>`;
  add(N.red, (h0 + h1) / 2, cy + 3); add(N.gy, (u0 + u1) / 2, cy + 3);
  const list: { n: string | number; px: number; py: number; by?: number }[] = [];
  for (const [n, arr] of Object.entries(tg)) arr.forEach(([px, py]) => list.push({ n, px, py }));
  list.sort((a, b) => a.px - b.px);
  const row0 = cy + 24 * k + 22, rows: typeof list[] = [[], []];
  for (const p of list) {
    let r = rows.findIndex((rw) => !rw.length || p.px - rw[rw.length - 1].px >= 17);
    if (r < 0) r = 1;
    rows[r].push(p); p.by = row0 + r * 20;
  }
  for (const p of list) s += `<path d="M${p.px} ${p.py}V${p.by! - 7.5}" fill="none" stroke="${RED}" stroke-width=".7"/><circle cx="${p.px}" cy="${p.py}" r="1.6" fill="${RED}"/>` + balloon(p.px, p.by!, p.n);
  if (fuseT) s += `<path d="M${brkX + 7.5} ${fuseT[1]}H${fuseT[0] + 4}" fill="none" stroke="${RED}" stroke-width=".7"/><circle cx="${fuseT[0] + 4}" cy="${fuseT[1]}" r="1.6" fill="${RED}"/>` + balloon(brkX, fuseT[1], N.fuse);
  const by = row0 + 20 + 22;
  s += `<text x="${x0 + 14}" y="${by}" font-size="7.4" fill="#15181b"><tspan font-weight="700">1 · 3 · 5</tspan>  ${names[0]}</text>`;
  s += `<text x="${x0 + 14}" y="${by + 12}" font-size="7.4" fill="#15181b"><tspan font-weight="700">2 · 4 · 6</tspan>  ${names[1]}</text>`;
  const h = by + 22 - y0;
  return { h, svg: `<rect x="${x0}" y="${y0}" width="${W}" height="${h}" fill="#ffffff" stroke="#15181b" stroke-width=".8"/>` + viewTitle(x0 + 10, y0 + 20, 'DETAIL A — DIN RAIL TERMINAL STRIP') + s + `<text x="${x0 + W - 10}" y="${y0 + 20}" font-size="7" fill="#5b6268" text-anchor="end">enlarged 4×</text>` };
}

export function tableSvg(bom: BomRow[], x0: number, y0: number, W: number): { svg: string; h: number } {
  const cols = [0, 22, 44, 122, 192], rh = 16, hy = y0 + 30, h = 30 + (bom.length + 1) * rh + 26;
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
  tb += `<text x="${x0 + 10}" y="${hy + (bom.length + 1) * rh + 17}" font-size="6.6" fill="#5b6268">Duplex receptacles by others. Field cable, hookup wire and ferrules not listed.</text>`;
  return { svg: tb, h };
}

export const sheetSvg = (s: Sheet) => {
  const [x, y, w, h] = s.vb;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w * s.scale}" height="${h * s.scale}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff"/>${s.inner}</svg>`;
};

/** The four export sheets. `date` is injected so output is deterministic. */
export function buildSheets(P: Project, date: string, title = 'Low Voltage Panel · On-Q EN4280'): Sheet[] {
  const bom = computeBom(P);
  const head = (x: number, y: number, t: string) => `<text x="${x}" y="${y}" font-size="20" font-weight="700" fill="#15181b">${t}</text><text x="${x}" y="${y + 14}" font-size="9" fill="#5b6268">${esc(title)} · ${date}</text>`;
  const det = detailSvg(P, bom, 0, 0, 470), tb = tableSvg(bom, 0, 0, 470);
  return [
    { file: 'lv-panel-1-wiring.png', scale: 3, vb: [VB.x, VB.y - 44, VB.w, VB.h + 44], inner: head(VB.x + 12, VB.y - 20, 'Wiring') + drawPanel(P) },
    { file: 'lv-panel-2-layout.png', scale: 3, vb: [-44, -64, 450, 1150], inner: head(-32, -40, 'Panel layout') + layoutSvg(P, bom) },
    { file: 'lv-panel-3-detail-a.png', scale: 5, vb: [-12, -12, 494, det.h + 24], inner: det.svg },
    { file: 'lv-panel-4-bom.png', scale: 5, vb: [-12, -12, 494, tb.h + 24], inner: tb.svg },
  ];
}
