import type { Project, TermMap, Endpoint } from './schema';
import { panelGeo } from './panel';
import { PW, RC, PLUG, OUT_W, OUT_H, EP_W, HUB_W, HUB_H, doorRows, epLeft, epH, hubName, hubIds, hasRail, epType, isCord, wireColor, colorHex, terms, termText } from './model';
import { powerOf, layoutPower } from './power';
import { routes, polyD, wirePath } from './route';

export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const HUB_TOP = ['LOCK dry NO', 'LOCK dry COM', 'LOCK dry NC', 'LOCK 12V NO', 'LOCK 12V COM', 'LOCK 12V NC', 'AUX door op NO', 'AUX door op COM', 'AUX door op NC', 'AUX siren NO', 'AUX siren COM', 'AUX siren NC'];
const HUB_BOT = ['12V out +', '12V out −', 'Motion +', 'Motion −', 'Button +', 'Button −', 'Door pos +', 'Door pos −', 'Emergency +', 'Emergency −'];
const HUB_PORTS: [string, number][] = [['PoE in (uplink)', 98.5], ['PoE out 1', 72.25], ['PoE out 2', 58.25], ['PoE out 3', 44], ['PoE out 4', 30.25]];
const UPS_SHORT = ['2.1 +', '2.2 +', '2.3 −', '2.4 −', 'DC OK', 'BAT', 'SVC', 'ALM', 'RDY', 'START', 'REM', 'T', 'T'];

type LabelAt = { x: number; y: number };
export const DUCT_LABEL = { halfLength: 68, halfWidth: 7 };
/**
 * Where to print each vertical duct's name so no wire runs through it: the middle of the duct if that is clear,
 * otherwise the nearest clear spot. A duct too full for its name gets null (no label): the other duct carries it.
 */
export function ductLabelSpots(geo: ReturnType<typeof panelGeo>, wires: [number, number][][]): Record<string, LabelAt | null> {
  const { halfLength: L, halfWidth: W } = DUCT_LABEL, out: Record<string, LabelAt | null> = {};
  const clear = (x: number, y: number) => wires.every((pts) => pts.every((p, i) => {
    if (!i) return true;
    const q = pts[i - 1]; // routed wires are made of horizontal and vertical runs
    return Math.max(p[0], q[0]) < x - W || Math.min(p[0], q[0]) > x + W || Math.max(p[1], q[1]) < y - L || Math.min(p[1], q[1]) > y + L;
  }));
  for (const d of geo.ducts.filter((x) => x.orientation === 'vertical')) {
    const mid = d.y + d.h / 2, reach = d.h / 2 - L - 4;
    out[d.id] = null;
    search: for (let dy = 0; dy <= reach; dy += 10) for (const y of dy ? [mid + dy, mid - dy] : [mid]) for (const dx of [0, -12, 12, -22, 22]) {
      if (clear(d.x + d.w / 2 + dx, y)) { out[d.id] = { x: d.x + d.w / 2 + dx, y }; break search; }
    }
  }
  return out;
}

export function drawEnclosure(rail = true, geo = panelGeo(), spots: Record<string, LabelAt | null> = {}): string {
  const { ducts, rail: RAIL, vb: VB, h: PH, holes: H } = geo;
  let s = `<rect x="${VB.x}" y="${VB.y}" width="${VB.w}" height="${VB.h}" fill="transparent"/>`;
  s += `<rect x="0" y="0" width="${PW}" height="${PH}" rx="2" fill="#fafaf9" stroke="#2b2f33" stroke-width="1.6"/><rect x="4" y="4" width="${PW - 8}" height="${PH - 8}" fill="none" stroke="#2b2f33" stroke-width=".5"/>`;
  const hole = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="3" fill="#fff" stroke="#4a5056" stroke-width=".7"/>`;
  for (let i = 0; i < H.count; i++) for (const x of H.columnsX) s += hole(x, H.firstY + i * H.pitchY);
  for (const ex of H.extra) for (const y of ex.ys) s += hole(ex.x, y);
  const duct = (x: number, y: number, w: number, h: number, vert: boolean, label: string, at?: LabelAt | null) => {
    let d = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#f1f2f3" stroke="#5f656b" stroke-width="1"/>`;
    const n = Math.floor((vert ? h : w) / 12.7);
    for (let i = 0; i < n; i++) {
      const o = i * 12.7 + 9.5;
      d += vert
        ? `<rect x="${x}" y="${y + o}" width="8" height="3.2" fill="#8e959b"/><rect x="${x + w - 8}" y="${y + o}" width="8" height="3.2" fill="#8e959b"/>`
        : `<rect x="${x + o}" y="${y}" width="3.2" height="8" fill="#8e959b"/><rect x="${x + o}" y="${y + h - 8}" width="3.2" height="8" fill="#8e959b"/>`;
    }
    if (at === null) return d;
    d += vert
      ? `<text x="${at?.x ?? x + w / 2}" y="${at?.y ?? y + h / 2}" font-size="9" fill="#2b2f33" text-anchor="middle" letter-spacing="2" transform="rotate(-90 ${at?.x ?? x + w / 2} ${at?.y ?? y + h / 2})" font-family="Barlow Condensed">${label}</text>`
      : `<text x="${x + w / 2}" y="${y + h / 2 + 3}" font-size="9" fill="#2b2f33" text-anchor="middle" letter-spacing="2" font-family="Barlow Condensed">${label}</text>`;
    return d;
  };
  for (const d of ducts) { const v = d.orientation === 'vertical'; s += duct(d.x, d.y, d.w, d.h, v, v ? 'VERTICAL PANDUIT 3×3' : 'HORIZONTAL PANDUIT 3×3', spots[d.id]); }
  if (!rail) return s;
  s += `<rect x="${RAIL.x}" y="${RAIL.y}" width="${RAIL.w}" height="${RAIL.h}" fill="#d9dde1" stroke="#8d949a" stroke-width=".6"/><rect x="${RAIL.x}" y="${RAIL.y}" width="4" height="${RAIL.h}" fill="#b2b8be"/><rect x="${RAIL.x + RAIL.w - 4}" y="${RAIL.y}" width="4" height="${RAIL.h}" fill="#b2b8be"/>`;
  for (let i = 0; i * 25 + 20 <= RAIL.h; i++) s += `<rect x="${RC - 3.1}" y="${RAIL.y + 5 + i * 25}" width="6.2" height="15" rx="3.1" fill="#7d858c"/>`;
  return s;
}

export function drawHub(P: Project, h: string): string {
  const X0 = RC - HUB_W / 2, Y0 = P.pos[h];
  let s = `<g class="dev" data-dev="${h}">`;
  s += `<rect x="${X0 + 1}" y="${Y0 + 2}" width="${HUB_W}" height="${HUB_H}" rx="11.5" fill="#00000022"/>`;
  s += `<rect x="${X0}" y="${Y0}" width="${HUB_W}" height="${HUB_H}" rx="11.5" fill="#ffffff" stroke="#c9ccd0" stroke-width=".6"/>`;
  s += `<rect x="${X0}" y="${Y0 + 96.5}" width="7.75" height="2" fill="#2aa8f2"/>`;
  s += `<rect x="${X0 + 43.5}" y="${Y0}" width="89" height="17.5" fill="#a5a9ad"/>`;
  HUB_TOP.forEach((n, i) => { const x = X0 + 43.5 + i * 7.417; s += `<rect x="${x}" y="${Y0 + 10}" width="7.417" height="7.5" fill="#bfc2c5" stroke="#8f9398" stroke-width=".3"/><line x1="${x}" y1="${Y0}" x2="${x}" y2="${Y0 + 17.5}" stroke="#8f9398" stroke-width=".3"/><text x="${x + 3.7}" y="${Y0 + 15}" font-size="2.5" fill="#22262a" text-anchor="middle" font-family="Barlow" font-weight="700">${n.split(' ').pop()}</text>`; });
  s += `<rect x="${X0 + 58.25}" y="${Y0 + 108.5}" width="74.25" height="17.5" fill="#a5a9ad"/>`;
  HUB_BOT.forEach((n, i) => { const x = X0 + 58.25 + i * 7.425; s += `<rect x="${x}" y="${Y0 + 108.5}" width="7.425" height="7.5" fill="#bfc2c5" stroke="#8f9398" stroke-width=".3"/><line x1="${x}" y1="${Y0 + 108.5}" x2="${x}" y2="${Y0 + 126}" stroke="#8f9398" stroke-width=".3"/><text x="${x + 3.7}" y="${Y0 + 114.2}" font-size="4" fill="#22262a" text-anchor="middle" font-family="Barlow" font-weight="700">${n.slice(-1)}</text>`; });
  const grp = (x1: number, x2: number, y: number, up: boolean, t1: string, t2: string) => {
    const yb = up ? y + 2.2 : y - 2.2;
    let g = `<path d="M${x1 + .6} ${yb}V${y}H${x2 - .6}V${yb}" fill="none" stroke="#9aa0a5" stroke-width=".35"/>`;
    const ty = up ? y - 1.3 : y + 3.4;
    g += `<text x="${(x1 + x2) / 2}" y="${ty}" font-size="2.7" fill="#3c4146" text-anchor="middle" font-family="Barlow Condensed" font-weight="600">${t1}</text>`;
    if (t2) g += `<text x="${(x1 + x2) / 2}" y="${up ? ty - 3 : ty + 2.9}" font-size="2.2" fill="#6b7177" text-anchor="middle" font-family="Barlow">${t2}</text>`;
    return g;
  };
  const tx = (i: number) => X0 + 43.5 + i * 7.417, bx = (i: number) => X0 + 58.25 + i * 7.425;
  s += grp(tx(0), tx(3), Y0 + 19.5, false, 'LOCK · DRY', 'no power, 30V 1A') + grp(tx(3), tx(6), Y0 + 19.5, false, 'LOCK · 12V', '12V ⎓ 1A out')
    + grp(tx(6), tx(9), Y0 + 19.5, false, 'AUX · DOOR OP', 'dry, 30V 1A') + grp(tx(9), tx(12), Y0 + 19.5, false, 'AUX · SIREN', '12V ⎓ 0.33A');
  s += grp(bx(0), bx(2), Y0 + 106.5, true, '12V OUT', '0.33A') + grp(bx(2), bx(4), Y0 + 106.5, true, 'MOTION', 'REX / REN') + grp(bx(4), bx(6), Y0 + 106.5, true, 'BUTTON', 'exit')
    + grp(bx(6), bx(8), Y0 + 106.5, true, 'DOOR POS', 'DPS') + grp(bx(8), bx(10), Y0 + 106.5, true, 'EMERG', 'fire release');
  s += `<text x="${X0 + 3}" y="${Y0 + 24}" font-size="2.6" fill="#3c4146" font-family="Barlow Condensed" font-weight="600">NETWORK / PoE</text>`;
  HUB_PORTS.forEach(([, y], i) => { s += `<rect x="${X0 + 1.5}" y="${Y0 + y - 3}" width="6" height="6" rx="1" fill="#e9eaeb" stroke="#9da1a5" stroke-width=".4"/><text x="${X0 + 9.5}" y="${Y0 + y + .2}" font-size="2.7" fill="#3c4146" font-family="Barlow" font-weight="600">${i ? 'PoE+ OUT ' + i : 'PoE++ IN'}</text><text x="${X0 + 9.5}" y="${Y0 + y + 3}" font-size="2.1" fill="#7d8186" font-family="Barlow">${i ? 'reader / camera' : 'uplink, 50V'}</text>`; });
  s += `<path d="M${X0 + 147} ${Y0 + 52}v8a8 8 0 0 0 16 0v-6" fill="none" stroke="#d3d5d8" stroke-width="3.4"/>`;
  s += `<text x="${X0 + 87.45}" y="${Y0 + 66}" font-size="7" fill="#9aa0a5" text-anchor="middle" font-family="Barlow Condensed" font-weight="600">${hubName(h).toUpperCase()}</text><text x="${X0 + 87.45}" y="${Y0 + 72}" font-size="3" fill="#a9aeb3" text-anchor="middle" font-family="Barlow">UA-Hub-Door</text>`;
  return s + '</g>';
}

export function drawPower(P: Project): string {
  const cfg = powerOf(P), { placed } = layoutPower(cfg);
  if (!placed.length) return '';
  const p = P.pos.pwr;
  const r = (x1: number, x2: number, a1: number, a2: number, f: string, st = '#6f757b') => `<rect x="${x1}" y="${+(p + a1).toFixed(3)}" width="${+(x2 - x1).toFixed(3)}" height="${+(a2 - a1).toFixed(3)}" fill="${f}" stroke="${st}" stroke-width=".4"/>`;
  const T = (x: number, y: number, txt: string, o: { fs?: number; fill?: string; anchor?: string; rot?: boolean } = {}) => `<text x="${x}" y="${y}" font-size="${o.fs || 2.4}" fill="${o.fill || '#2f3438'}" font-family="Barlow" font-weight="600" text-anchor="${o.anchor || 'middle'}"${o.rot ? ` transform="rotate(-90 ${x} ${y})"` : ''}>${txt}</text>`;
  let body = '', screws = '', labels = '';
  for (const { item, part, start, end, label } of placed) {
    if (part.kind === 'bracket') body += r(156.75, 205.25, start, end, '#a8aeb3');
    else if (part.kind === 'cover') body += r(158.25, 206, start, end, '#8f9499');
    else if (part.kind === 'battery') {
      const o = p + start - 6.4; // artwork is drawn relative to the battery's reference position
      body += `<rect x="119.5" y="${o + 8.4}" width="133" height="52" fill="#00000022"/>`;
      body += r(118.5, 251.5, start, end, '#dcd9cf', '#8f8b80') + r(115, 119.5, start + 15.25, start + 36.5, '#34373b') + r(110.5, 115, start + 16.75, start + 35, '#f2d21b', '#b89c0c');
      for (const [x, a] of [[124.5, 13], [245.5, 13], [124.5, 52], [245.5, 52]]) body += `<circle cx="${x}" cy="${o + a}" r="2.2" fill="#e6e3db" stroke="#6f6b61" stroke-width=".4"/>`;
      body += `<text x="185" y="${o + 31}" font-size="5" fill="#5d5a52" text-anchor="middle" font-family="Barlow" font-weight="600">TRIO-BAT/PB/24DC/1.2AH</text><text x="185" y="${o + 38}" font-size="3.4" fill="#6b675e" text-anchor="middle" font-family="Barlow">PHOENIX CONTACT</text>`;
      labels += T(108, o + 28.4, '+', { fs: 3.4, anchor: 'end' }) + T(108, o + 38.4, '−', { fs: 3.4, anchor: 'end' }) + T(112.7, o + 21.2, 'BAT', { fs: 2.2 });
    } else if (part.kind === 'ups') {
      const o = p + start - 58.4, oa = start - 58.4;
      body += `<rect x="119" y="${o + 60.4}" width="135" height="68" fill="#00000022"/>`;
      body += r(118, 253, start, end, '#d6d9dc', '#858b91');
      body += `<text x="222" y="${o + 70}" font-size="5" fill="#3c4146" text-anchor="middle" font-family="Barlow" font-weight="600">TRIO3-UPS</text><text x="222" y="${o + 76}" font-size="3.4" fill="#4e5459" text-anchor="middle" font-family="Barlow">1AC / 24DC / 5A</text>`;
      body += r(190, 243.5, oa + 106.4, oa + 120.9, '#b5babe') + r(129, 153.5, oa + 64.4, oa + 79.4, '#b5babe') + r(129, 146, oa + 99.9, oa + 120.4, '#b5babe');
      for (const [x, a] of [[187.5, 64.4], [176, 97.9], [162, 97.9]]) body += `<rect x="${x - 1.5}" y="${o + a - 1.2}" width="3" height="2.4" fill="#6fe24a"/>`;
      labels += T(141.4, o + 63.2, 'AC IN 1.x', { fs: 2.2, fill: '#5b6268' });
      for (const [n, x] of [['L', 149.5], ['N', 141.4], ['PE', 133.3]] as [string, number][]) labels += T(x, o + 67.4, n, { fs: 2.6 });
      labels += T(137.5, o + 98.6, 'BATTERY 4.x', { fs: 2.2, fill: '#5b6268' });
      for (const [n, x] of [['4.1 +', 141.75], ['4.2 −', 133.25]] as [string, number][]) labels += T(x, o + 104.2, n, { fs: 2.2 });
      labels += T(216.75, o + 97.4, 'OUTPUT 2.x · SIGNAL 3.x', { fs: 2.2, fill: '#5b6268' });
      UPS_SHORT.forEach((n, i) => {
        const col = i < 9 ? 0 : 1, row = i < 9 ? i : i - 9, x = 239.8 - (row + 0.5) * 5.72 + 0.8;
        labels += col ? T(x, o + 121.6, n, { fs: 2.1, rot: true, anchor: 'end' }) : T(x, o + 106, n, { fs: 2.1, rot: true, anchor: 'start' });
      });
      labels += T(187.5, o + 61.8, 'DC', { fs: 1.9, fill: '#5b6268' }) + T(176, o + 95.3, 'STATE', { fs: 1.9, fill: '#5b6268' }) + T(162, o + 95.3, 'BAT', { fs: 1.9, fill: '#5b6268' });
    } else if (part.kind === 'psu') {
      body += r(148, 214, start, end, '#d6d9dc', '#858b91');
      labels += T(181, p + start + 5, esc(part.pn), { fs: 3.4 }) + T(163, p + start + part.width / 2 - 4, 'AC', { fs: 2.4 }) + T(196, p + start + part.width / 2 - 4, '+ +  − −', { fs: 2.4 });
    } else if (part.kind === 'fuse') body += r(157, 215, start, end, '#2a2c2f', '#0f1012');
    else {
      const og = part.color === 'og';
      body += r(158.25, 206, start, end, og ? '#e07a1f' : '#2a2c2f', og ? '#8a4408' : '#0f1012');
      for (const x of [197.6, 168]) { const a = +(start + part.width / 2).toFixed(3); screws += `<circle cx="${x}" cy="${p + a}" r="2" fill="#c9cdd1" stroke="#55595e" stroke-width=".3"/><line x1="${x - 1.3}" y1="${p + a + 1.3}" x2="${x + 1.3}" y2="${p + a - 1.3}" stroke="#3c4146" stroke-width=".45"/>`; }
    }
    if (part.kind === 'fuse' || part.kind === 'terminal') labels += T(188.5, p + +(start + part.width / 2).toFixed(3) + 1, esc(label), { fs: 2.5, fill: '#ffffff' });
    void item;
  }
  let bridges = '';
  for (const q of cfg.bridges) {
    const a = placed.find((x) => x.item.id === q.a), b = placed.find((x) => x.item.id === q.b); if (!a || !b) continue;
    const o = q.part === 'red' ? 0.35 : 0.45; // the reference artwork seats the grey bridge 0.1 mm lower
    bridges += r(192, 194.6, a.start + o, b.end - 1.4 + o, q.part === 'red' ? '#d6332b' : '#e7e8e9', q.part === 'red' ? '#8f1a14' : '#8a9096');
  }
  return `<g class="dev" data-dev="pwr">${body}${bridges}${screws}${labels}</g>`;
}

export function drawOutlet(e: Endpoint, selId?: string | null): string {
  const on = selId === e.id;
  let s = `<g class="ep" data-ep="${e.id}"><rect x="${e.x}" y="${e.y}" width="${OUT_W}" height="${OUT_H}" rx="1.5" fill="#f3efe6" stroke="${on ? '#f26a1b' : '#8f8a7e'}" stroke-width="${on ? 1.4 : .6}"/>`;
  s += `<rect x="${e.x + 6}" y="${e.y + OUT_H}" width="${OUT_W - 12}" height="4" fill="#9aa0a5" stroke="#6f757b" stroke-width=".4"/>`;
  for (const dx of [34, 80]) s += `<rect x="${e.x + dx - 13}" y="${e.y - .8}" width="26" height="1.6" rx=".8" fill="#ddd7ca" stroke="#b9b2a3" stroke-width=".4"/>`;
  s += `<text x="${e.x + OUT_W / 2}" y="${e.y + 8.2}" font-size="4.2" fill="#6f6a5e" text-anchor="middle" font-family="Barlow Condensed" font-weight="600">${esc(e.name.toUpperCase())}</text>`;
  return s + '</g>';
}
const drawPlug = (x: number, y: number) => `<g pointer-events="none"><rect x="${x - 3.2}" y="${y - PLUG - 6}" width="6.4" height="8" rx="2" fill="#2a2d31"/><rect x="${x - 12}" y="${y - PLUG}" width="24" height="${PLUG}" rx="4" fill="#33373c" stroke="#17191c" stroke-width=".6"/><rect x="${x - 9}" y="${y - PLUG + 3}" width="3" height="${PLUG - 7}" rx="1.5" fill="#ffffff1f"/><rect x="${x - 12}" y="${y - 2.5}" width="24" height="2.5" fill="#26292d"/></g>`;

export function drawEp(P: Project, e: Endpoint, selId?: string | null): string {
  if (e.type === 'outlet') return drawOutlet(e, selId);
  const h = epH(e), on = selId === e.id;
  let s = `<g class="ep" data-ep="${e.id}">`;
  s += `<rect x="${e.x}" y="${e.y}" width="170" height="${h}" rx="3" fill="#ffffff" stroke="${on ? '#f26a1b' : '#2b2f33'}" stroke-width="${on ? 1.4 : .7}"/>`;
  s += `<rect x="${e.x}" y="${e.y}" width="170" height="13" rx="3" fill="${e.type === 'door' ? '#2b2f33' : '#1f6fd1'}"/>`;
  s += `<text x="${e.x + 6}" y="${e.y + 9.3}" font-size="6.4" fill="#fff" font-family="Barlow Condensed" font-weight="600">${esc((e.type === 'door' ? 'DOOR · ' : 'NETWORK · ') + e.name)}</text>`;
  const rows = e.type === 'door' ? doorRows(e) : [{ key: 'port', name: 'Port' }];
  // dividers between the power pair, the relay pair and the reader
  if (e.type === 'door') for (const ly of rows.flatMap((r, i) => (r.key === 'd1' || r.key === 'd3' ? [14 + (i + 1) * 11] : []))) s += `<line x1="${e.x + 8}" y1="${e.y + ly}" x2="${e.x + 166}" y2="${e.y + ly}" stroke="#c9ccd0" stroke-width=".5"/>`;
  const L = epLeft(e);
  rows.forEach(({ key, name: n }, i) => {
    const y = e.y + 14 + (i + .5) * 11, lab = P.labels[e.id + ':' + key];
    // a network box is a generic switch: its single connection is not labelled
    if (e.type !== 'net') s += `<text x="${L ? e.x + EP_W - 11 : e.x + 11}" text-anchor="${L ? 'end' : 'start'}" y="${y + 2}" font-size="5.2" fill="#15181b" font-family="Barlow" font-weight="600">${esc(n)}</text>`;
    if (lab) s += `<text x="${L ? e.x + 5 : e.x + EP_W - 5}" text-anchor="${L ? 'start' : 'end'}" y="${y + 2}" font-size="4.6" fill="#5b6268" font-family="Barlow" font-style="italic">${esc(lab)}</text>`;
  });
  return s + '</g>';
}

export const OUTLET_NOTE = 'Outlets are recommended to be on generator power';
/** Printed just below the enclosure, under the receptacles. */
export const outletNote = (P: Project) => (P.eps.some((e) => e.type === 'outlet')
  ? `<text x="${PW / 2}" y="${panelGeo(P).h + 14}" font-size="9.5" font-weight="700" fill="#15181b" text-anchor="middle" font-family="Barlow">${OUTLET_NOTE}</text>` : '');

export interface PanelOpts { sel?: { type: string; id: string } | null; pending?: string | null; interactive?: boolean }
/** Full wiring view. Pass interactive=false for exports (no hover titles, no pending line). */
export function drawPanel(P: Project, o: PanelOpts = {}): string {
  const T = terms(P), sel = o.sel ?? null;
  let s = outletNote(P) + drawEnclosure(hasRail(P), panelGeo(P), P.tidy !== false ? ductLabelSpots(panelGeo(P), Object.values(routes(P, T))) : {}) + hubIds(P).map((h) => drawHub(P, h)).join('') + drawPower(P) + P.eps.map((e) => drawEp(P, e, sel?.type === 'ep' ? sel.id : null)).join('');
  const used = new Set<string>(), R = P.tidy !== false ? routes(P, T) : null;
  let plugs = '';
  for (const w of P.wires) {
    const A = T[w.a], B = T[w.b]; if (!A || !B) continue;
    used.add(w.a); used.add(w.b);
    const cord = isCord(P, w, T), on = sel?.type === 'wire' && sel.id === w.id, hex = colorHex(wireColor(P, w, T));
    const lift = (t: typeof A) => (cord && epType(P, t.dev) === 'outlet' ? { x: t.x, y: t.y - PLUG - 6 } : t);
    const d = R && R[w.id] ? polyD(R[w.id]) : wirePath(lift(A), lift(B));
    if (cord) {
      s += `<g class="wire" data-w="${w.id}"><path d="${d}" fill="none" stroke="transparent" stroke-width="8"/>`;
      if (on) s += `<path d="${d}" fill="none" stroke="#f26a1b" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round" opacity=".55"/>`;
      s += `<path d="${d}" fill="none" stroke="#0d0e10" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="#3a3e43" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g>`;
      for (const t of [A, B]) if (epType(P, t.dev) === 'outlet') plugs += drawPlug(t.x, t.y);
      continue;
    }
    s += `<g class="wire" data-w="${w.id}"><path d="${d}" fill="none" stroke="transparent" stroke-width="6"/>`;
    if (on) s += `<path d="${d}" fill="none" stroke="#f26a1b" stroke-width="2.6" stroke-linecap="round" opacity=".55"/>`;
    s += `<path d="${d}" fill="none" stroke="#00000066" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${hex}" stroke-width=".85" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  }
  s += plugs;
  for (const t of Object.values(T)) {
    const isSel = o.pending === t.id || (sel?.type === 'term' && sel.id === t.id), u = used.has(t.id);
    const title = o.interactive ? `<title>${esc(termText(t) + (P.labels[t.id] ? ' — ' + P.labels[t.id] : ''))}</title>` : '';
    if (u && !isSel && epType(P, t.dev) === 'outlet') { if (o.interactive) s += `<circle class="term" data-t="${t.id}" cx="${t.x}" cy="${t.y - 12}" r="12" fill="transparent">${title}</circle>`; continue; }
    s += `<circle class="term" data-t="${t.id}" cx="${t.x}" cy="${t.y}" r="${isSel ? 2.8 : 2.2}" fill="${isSel ? '#f26a1b' : u ? '#15181b' : '#ffffffcc'}" stroke="${isSel ? '#8a3409' : '#15181b'}" stroke-width=".5">${title}</circle>`;
  }
  if (o.interactive) s += `<path id="pend" d="" fill="none" stroke="#f26a1b" stroke-width="1.2" stroke-dasharray="3 2" pointer-events="none"/>`;
  return s;
}
