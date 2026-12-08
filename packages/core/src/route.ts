import type { Project, TermMap, Term } from './schema';
import { panelGeo } from './panel';
import { PW, RC, PLUG, HUB_H, epType, epLeft, isCord, isHub } from './model';

export type Pt = [number, number];
const DUCT_X = { L: { x1: 16, x2: 76 }, R: { x1: 286, x2: 346 }, top: { y1: 18, y2: 74 }, y1: 92 } as const;
type Side = 'L' | 'R';

interface End { w: { id: string; a: string; b: string }; t: Term; k: string; side: Side; other: Term; cy?: number }

/** Deterministic duct routing (ported from the prototype). Returns polyline per wire id. */
export function routes(P: Project, T: TermMap): Record<string, Pt[]> {
  const all = P.wires.filter((w) => T[w.a] && T[w.b]);
  const cords = all.filter((w) => isCord(P, w, T));
  const local = all.filter((w) => !cords.includes(w) && T[w.a].dev === 'pwr' && T[w.b].dev === 'pwr');
  const ws = all.filter((w) => !local.includes(w) && !cords.includes(w));
  const out: Record<string, Pt[]> = {};
  const DUCT = { ...DUCT_X, y2: panelGeo(P).ductBottom };

  cords.forEach((w, k) => {
    let O = T[w.a], U = T[w.b];
    if (epType(P, O.dev) !== 'outlet') [O, U] = [U, O];
    const top = O.y - PLUG - 6;
    if (epType(P, U.dev) === 'outlet') { out[w.id] = [[U.x, U.y - PLUG - 6], [U.x, top - 10], [O.x, top - 10], [O.x, top]]; return; }
    const left = O.x < PW / 2, lx = left ? 24 + k * 4 : 338 - k * 4, yb = Math.min(top - 8, DUCT.y2 + 6) - k * 4;
    out[w.id] = [[U.x, U.y], [U.x, U.y + 6], [lx, U.y + 6], [lx, yb], [O.x, yb], [O.x, top]];
  });

  // Local power-assembly hops: try candidate shapes in a fixed order and take the first that clears
  // every terminal it does not connect to. Deterministic; falls back to the first candidate.
  const clear = (pts: Pt[], ids: string[]) => wiresOverForeignTerminals({ ...P, wires: [{ id: '_', a: ids[0], b: ids[1], color: '' }] } as Project, T, { _: pts }).length === 0;
  let kr = 0, kl = 0;
  for (const w of local) {
    const A = T[w.a], B = T[w.b], right = A.x > RC && B.x > RC;
    const lane = right ? 256 + kr++ * 2.2 : 106 - kl++ * 2.2;
    const cands: Pt[][] = [[[A.x, A.y], [lane, A.y], [lane, B.y], [B.x, B.y]]];
    for (const off of [4, -4, 7, -7, 10, -10]) {
      const ya = A.y + off, yb = B.y + off;
      cands.push([[A.x, A.y], [A.x, ya], [lane, ya], [lane, B.y], [B.x, B.y]]);        // leave A vertically first
      cands.push([[A.x, A.y], [lane, A.y], [lane, yb], [B.x, yb], [B.x, B.y]]);        // approach B vertically
      cands.push([[A.x, A.y], [A.x, ya], [lane, ya], [lane, yb], [B.x, yb], [B.x, B.y]]);
    }
    out[w.id] = cands.find((c) => clear(c, [w.a, w.b])) ?? cands[0];
  }

  const isField = (t: Term) => t.dev !== 'pwr' && !isHub(t.dev);
  const kind = (t: Term) => (isField(t) ? 'field' : t.dev !== 'pwr' && /^t\d/.test(t.key) ? 'top' : t.dev !== 'pwr' && /^b\d/.test(t.key) ? 'bot' : 'mid');
  const fSide = (f: Term): Side => { const e = P.eps.find((x) => x.id === f.dev); return e && epLeft(e) ? 'L' : 'R'; };

  const ends: End[] = [];
  for (const w of ws) {
    const A = T[w.a], B = T[w.b];
    for (const [t, o] of [[A, B], [B, A]] as [Term, Term][]) {
      const k = kind(t);
      let side: Side;
      if (k === 'field') side = fSide(t);
      else if (isField(o)) side = fSide(o);
      else if (t.dev === 'pwr' && /^(p|bat)/.test(t.key)) side = 'L';
      // a hub terminal wired to the power assembly uses the same duct as that end, so it never crosses over the top
      else if (isHub(t.dev) && o.dev === 'pwr') side = o.x < RC ? 'L' : 'R';
      else side = t.x < RC ? 'L' : 'R';
      if (t.dev !== 'pwr' && /^p\d$/.test(t.key)) side = 'L';
      ends.push({ w, t, k, side, other: o });
    }
  }

  const groups: Record<string, End[]> = {};
  for (const e of ends) {
    if (e.k === 'field') continue;
    const key = e.k === 'mid' ? `mid|${Math.round(e.t.y)}|${e.side}` : `${e.t.dev}|${e.k}|${e.side}`;
    (groups[key] = groups[key] || []).push(e);
  }
  for (const g of Object.values(groups)) {
    g.sort((p, q) => (p.side === 'L' ? p.t.x - q.t.x : q.t.x - p.t.x));
    // right-going channels sit above the left-going ones of the same row, so the two never join up visually
    const above = g[0].side === 'R' && g[0].k === 'top' ? (groups[`${g[0].t.dev}|top|L`]?.length ?? 0) + 0.5 : 0;
    g.forEach((e, i) => {
      if (e.k === 'top') e.cy = P.pos[e.t.dev] - 3 - (above + i) * 2.2;
      else if (e.k === 'bot') e.cy = P.pos[e.t.dev] + HUB_H + 3 + i * 2.2;
      else e.cy = e.t.y + i * 2.6;
    });
  }

  const lanes: Record<'L' | 'R' | 'top', string[]> = { L: [], R: [], top: [] };
  const sides = new Map<string, [Side, Side]>();
  for (const w of ws) {
    const es = ends.filter((e) => e.w === w), sA = es[0].side, sB = es[1].side;
    sides.set(w.id, [sA, sB]);
    lanes[sA].push(w.id + 'A');
    if (sB !== sA) { lanes[sB].push(w.id + 'B'); lanes.top.push(w.id); }
  }
  const laneX = (side: Side, key: string) => {
    const arr = lanes[side], d = DUCT[side], n = arr.length, i = arr.indexOf(key);
    const step = n > 1 ? Math.min(2.6, (d.x2 - d.x1) / (n - 1)) : 0;
    return side === 'L' ? d.x2 - i * step : d.x1 + i * step;
  };
  const topY = (id: string) => {
    const n = lanes.top.length, i = lanes.top.indexOf(id), step = n > 1 ? Math.min(2.6, (DUCT.top.y2 - DUCT.top.y1) / (n - 1)) : 0;
    return DUCT.top.y2 - i * step;
  };

  for (const w of ws) {
    const es = ends.filter((e) => e.w === w), eA = es[0], eB = es[1];
    const [sA, sB] = sides.get(w.id)!;
    const xA = laneX(sA, w.id + 'A'), xB = sB === sA ? xA : laneX(sB, w.id + 'B');
    const leg = (e: End, x: number): Pt[] => [[e.t.x, e.t.y], [e.t.x, e.cy!], [x, e.cy!]];
    const fix = (pts: Pt[], e: End, x: number): Pt[] => {
      if (e.k !== 'field') return pts;
      const y = Math.min(DUCT.y2, Math.max(DUCT.y1, e.t.y));
      const dx = e.side === 'L' ? 8 : -8;
      return y === e.t.y ? [[e.t.x, e.t.y], [x, y]] : [[e.t.x, e.t.y], [e.t.x + dx, e.t.y], [e.t.x + dx, y], [x, y]];
    };
    const a = fix(leg(eA, xA), eA, xA), b = fix(leg(eB, xB), eB, xB).reverse();
    const mid: Pt[] = sA === sB ? [] : (() => { const ty = topY(w.id); return [[xA, ty], [xB, ty]] as Pt[]; })();
    out[w.id] = a.concat(mid, b);
  }
  return out;
}

export const polyD = (pts: Pt[]) => 'M' + pts.map((p) => p[0].toFixed(2) + ' ' + p[1].toFixed(2)).join('L');
export const wirePath = (A: { x: number; y: number }, B: { x: number; y: number }) => {
  const dx = Math.max(18, Math.abs(B.x - A.x) * 0.35), sa = B.x >= A.x ? 1 : -1;
  return `M${A.x} ${A.y}C${A.x + dx * sa} ${A.y} ${B.x - dx * sa} ${B.y} ${B.x} ${B.y}`;
};

/** Validation helper for tests: wires passing within r mm of a terminal they do not connect to. */
export function wiresOverForeignTerminals(P: Project, T: TermMap, R: Record<string, Pt[]>, r = 1.2) {
  const hits: { wire: string; term: string }[] = [];
  for (const w of P.wires) {
    const pts = R[w.id]; if (!pts) continue;
    for (const t of Object.values(T)) {
      if (t.id === w.a || t.id === w.b) continue;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
        const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
        const u = L ? Math.max(0, Math.min(1, ((t.x - x1) * dx + (t.y - y1) * dy) / L)) : 0;
        if (Math.hypot(x1 + u * dx - t.x, y1 + u * dy - t.y) < r) { hits.push({ wire: w.id, term: t.id }); break; }
      }
    }
  }
  return hits;
}
