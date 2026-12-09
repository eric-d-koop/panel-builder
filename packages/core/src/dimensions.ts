import type { Project } from './schema';
import { panelGeo } from './panel';
import { PW, RC, HUB_W, HUB_H, hubIds, hubName, hasRail } from './model';
import { powerOf, layoutPower } from './power';
import { drawEnclosure, drawHub, drawPower, drawOutlet, esc } from './draw';

/** Millimetres as inches to the nearest 1/16, e.g. 955 -> 37 5/8" */
export function inches(mm: number): string {
  const sixteenths = Math.round((mm / 25.4) * 16);
  const whole = Math.floor(sixteenths / 16);
  let num = sixteenths % 16, den = 16;
  while (num && num % 2 === 0) { num /= 2; den /= 2; }
  return `${whole || !num ? whole : ''}${whole && num ? ' ' : ''}${num ? `${num}/${den}` : ''}"`;
}

const INK = '#15181b', DIM = '#1456a8';
const line = (x1: number, y1: number, x2: number, y2: number, w = 0.7) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${DIM}" stroke-width="${w}"/>`;
const text = (x: number, y: number, s: string, o: { anchor?: string; size?: number; weight?: number; fill?: string; rot?: boolean } = {}) =>
  `<text x="${x}" y="${y}" font-size="${o.size ?? 10}" font-weight="${o.weight ?? 700}" fill="${o.fill ?? DIM}" text-anchor="${o.anchor ?? 'start'}"${o.rot ? ` transform="rotate(-90 ${x} ${y})"` : ''}>${esc(s)}</text>`;

/** Keep labels at least `gap` apart, in order, without moving them more than needed. */
export function spread(at: number[], gap: number): number[] {
  const out: number[] = [];
  at.forEach((v, i) => out.push(i ? Math.max(v, out[i - 1] + gap) : v));
  return out;
}

/** Top and bottom of everything mounted on the rail (hubs and power supply together), in enclosure mm. */
export function deviceBlock(P: Project): { top: number; bottom: number } | null {
  const { placed, length } = layoutPower(powerOf(P));
  const spans = hubIds(P).map((h) => [P.pos[h], P.pos[h] + HUB_H]);
  if (length) spans.push([P.pos.pwr + placed[0].start, P.pos.pwr + length]);
  return spans.length ? { top: Math.min(...spans.map((s) => s[0])), bottom: Math.max(...spans.map((s) => s[1])) } : null;
}

interface Mark { at: number; label: string; from: number }
/** Points at the same measurement share one label. */
function merge(marks: Mark[], side: 'min' | 'max'): Mark[] {
  const out: Mark[] = [];
  for (const m of [...marks].sort((a, b) => a.at - b.at)) {
    const hit = out.find((x) => Math.abs(x.at - m.at) < 0.8);
    if (hit) { if (m.label) hit.label = hit.label ? `${hit.label}, ${m.label}` : m.label; hit.from = Math[side](hit.from, m.from); } else out.push({ ...m });
  }
  return out;
}

/** The dimension sheet: positions measured from the top and left edges of the enclosure, plus overall sizes. */
export function dimensionSheet(P: Project, nums?: (pn: string) => string | number): { inner: string; annotations: string; vb: [number, number, number, number] } {
  const geo = panelGeo(P), H = geo.h, cfg = powerOf(P), { placed, length } = layoutPower(cfg), rail = hasRail(P);
  const panel = drawEnclosure(rail, geo) + hubIds(P).map((h) => drawHub(P, h)).join('') + drawPower(P) + P.eps.filter((e) => e.type === 'outlet').map((e) => drawOutlet(e)).join('');
  let s = ''; // dimension lines, labels and the sizes table

  /* vertical positions, measured down from the top edge: devices on the left, mounting hardware on the right */
  const hubLeft = RC - HUB_W / 2;
  const devices = merge([
    { at: 0, label: 'Top edge', from: 0 },
    ...hubIds(P).map((h) => ({ at: P.pos[h], label: `${hubName(h)} top`, from: hubLeft })),
    ...(length ? [{ at: P.pos.pwr + placed[0].start, label: 'Power supply top', from: 157 }, { at: P.pos.pwr + length, label: 'Power supply bottom', from: 157 }] : []),
  ], 'min');
  const top = geo.ducts.find((d) => d.orientation === 'horizontal')!, sides = geo.ducts.filter((d) => d.orientation === 'vertical');
  const hardware = merge([
    { at: 0, label: '', from: PW },
    { at: top.y, label: 'Top duct', from: top.x + top.w },
    { at: top.y + top.h, label: 'Top duct end', from: top.x + top.w },
    { at: sides[0].y, label: 'Side ducts', from: sides[1].x + sides[1].w },
    { at: sides[0].y + sides[0].h, label: 'Side ducts end', from: sides[1].x + sides[1].w },
    ...(rail ? [{ at: geo.rail.y, label: 'Rail', from: geo.rail.x + geo.rail.w }, { at: geo.rail.y + geo.rail.h, label: 'Rail end', from: geo.rail.x + geo.rail.w }] : []),
  ], 'max');
  const column = (marks: Mark[], x: number, dir: -1 | 1) => {
    const ys = spread(marks.map((m) => m.at), 25);
    return marks.map((m, i) => {
      const y = ys[i], elbow = x - dir * 14, anchor = dir < 0 ? 'end' : 'start';
      return line(m.from, m.at, elbow, m.at, 0.5) + line(elbow, m.at, x, y, 0.5) + line(x, y, x + dir * 4, y, 0.5)
        + text(x + dir * 7, y + 1, inches(m.at), { anchor, size: 12 }) + (m.label ? text(x + dir * 7, y + 10.5, m.label, { anchor, size: 8, weight: 600, fill: INK }) : '');
    }).join('');
  };
  s += column(devices, -34, -1) + column(hardware, PW + 34, 1);

  /* horizontal positions, measured right from the left edge */
  const across = merge([
    { at: 0, label: '', from: 0 },
    ...[sides[0].x, sides[0].x + sides[0].w, ...(rail ? [RC] : []), sides[1].x, sides[1].x + sides[1].w].map((x) => ({ at: x, label: '', from: x === RC ? geo.rail.y : sides[0].y })),
    { at: PW, label: '', from: 0 },
  ], 'min');
  const xs = spread(across.map((m) => m.at), 15);
  s += across.map((m, i) => line(m.at, m.from, m.at, -8, 0.5) + line(m.at, -8, xs[i], -20, 0.5) + text(xs[i] + 4, -24, inches(m.at) + (rail && Math.abs(m.at - RC) < 0.8 ? ' rail CL' : ''), { rot: true, size: 11 })).join('');

  /* overall enclosure size */
  const arrow = (x: number, y: number, dx: number, dy: number) => `<path d="M${x} ${y}l${dx * 7 - dy * 2.5} ${dy * 7 - dx * 2.5}l${dy * 5} ${dx * 5}z" fill="${DIM}"/>`;
  const hx = -150, wy = H + 24;
  s += line(0, 0, hx - 6, 0, 0.5) + line(0, H, hx - 6, H, 0.5) + line(hx, 0, hx, H) + arrow(hx, 0, 0, 1) + arrow(hx, H, 0, -1) + text(hx - 6, H / 2, `${inches(H)} overall height`, { rot: true, anchor: 'middle', size: 13 });
  s += line(0, H, 0, wy + 6, 0.5) + line(PW, H, PW, wy + 6, 0.5) + line(0, wy, PW, wy) + arrow(0, wy, 1, 0) + arrow(PW, wy, -1, 0) + text(PW / 2, wy + 15, `${inches(PW)} overall width`, { anchor: 'middle', size: 13 });

  /* the whole stack of mounted devices as one block, drawn over the (empty) right-hand duct */
  const block = deviceBlock(P);
  if (block) {
    const bx = sides[1].x + 22, mid = (block.top + block.bottom) / 2;
    for (const y of [block.top, block.bottom]) s += line(RC, y, bx + 6, y, 0.9);
    s += line(bx, block.top, bx, block.bottom, 1.1) + arrow(bx, block.top, 0, 1) + arrow(bx, block.bottom, 0, -1)
      + `<rect x="${bx - 17}" y="${mid - 92}" width="15" height="184" fill="#ffffff"/>`
      + text(bx - 5, mid, `${inches(block.bottom - block.top)} devices overall`, { rot: true, anchor: 'middle', size: 13 });
  }

  /* overall sizes */
  const acrossRail = Math.max(0, ...placed.map((q) => (q.part.kind === 'battery' ? 141 : q.part.kind === 'ups' ? 135 : q.part.kind === 'psu' ? 66 : 58)));
  const widest = Math.max(hubIds(P).length ? HUB_W : 0, acrossRail);
  const rows: [string, string, string, string?][] = [
    [`Enclosure ${geo.bom.enclosure[0]}`, inches(PW), inches(H), geo.bom.enclosure[0]],
    [`Extension ring ${geo.bom.ring[0]}`, 'as enclosure', 'adds depth', geo.bom.ring[0]],
    [`Door / cover ${geo.bom.door[0]}`, 'as enclosure', 'as enclosure', geo.bom.door[0]],
    ['Wire duct', inches(sides[0].w), 'as placed above', 'G3X3WH6'],
    ...(rail ? [['DIN rail 35 mm', inches(geo.rail.w), inches(geo.rail.h), '0801733'] as [string, string, string, string?]] : []),
    ...(hubIds(P).length ? [['Door Hub (each)', inches(HUB_W), inches(HUB_H), 'UA-Hub-Door'] as [string, string, string, string?]] : []),
    ...(length ? [['Power supply assembly', inches(acrossRail), inches(length - placed[0].start)] as [string, string, string, string?]] : []),
    ...(block ? [['All devices together', inches(widest), inches(block.bottom - block.top)] as [string, string, string, string?]] : []),
  ];
  const ty = wy + 38, tx = -60, tw = 480, rh = 19;
  s += `<rect x="${tx}" y="${ty}" width="${tw}" height="${rh}" fill="${INK}"/>` + text(tx + 8, ty + 13, 'Overall sizes', { fill: '#fff', size: 11 }) + text(tx + 260, ty + 13, 'Width', { fill: '#fff', size: 11 }) + text(tx + 360, ty + 13, 'Height', { fill: '#fff', size: 11 });
  rows.forEach(([n, w, h, pn], i) => {
    const y = ty + (i + 1) * rh;
    if (pn && nums) s += `<circle cx="${tx - 12}" cy="${y + rh / 2}" r="7" fill="#fff" stroke="#c0392b" stroke-width="1"/>` + text(tx - 12, y + rh / 2 + 3.2, String(nums(pn)), { anchor: 'middle', size: 9, fill: '#c0392b' });
    s += `<rect x="${tx}" y="${y}" width="${tw}" height="${rh}" fill="${i % 2 ? '#f1f2f3' : '#ffffff'}" stroke="#c9ccd0" stroke-width=".5"/>` + text(tx + 8, y + 13, n, { fill: INK, size: 11, weight: 600 }) + text(tx + 260, y + 13, w, { fill: INK, size: 11 }) + text(tx + 360, y + 13, h, { fill: INK, size: 11 });
  });
  const ny = ty + (rows.length + 1) * rh + 16;
  s += text(tx, ny, 'Positions are measured from the top and left edges of the enclosure, rounded to 1/16 in. Verify before drilling.', { fill: '#5b6268', size: 8.5, weight: 600 });
  if (geo.size === '28') s += text(tx, ny + 12, '28 in panel: duct and rail positions are approximate (no manufacturer drawing).', { fill: '#c0392b', size: 8.5 });

  const bottom = ny + 22;
  return { inner: panel + s, annotations: s, vb: [-185, -112, 680, bottom + 112] };
}
