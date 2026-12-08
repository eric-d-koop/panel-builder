import type { AssemblyDraft } from './types';

export interface TextItem { x: number; y: number; str: string }
type Row = { y: number; cells: TextItem[] };

/** Group PDF text items into visual rows (same baseline within tol) and sort cells left to right. */
export function toRows(raw: TextItem[], tol = 2): Row[] {
  // Rotated exports (landscape pages) put a table's columns along y instead of x: detect from the header cells
  // and map to an upright frame (columns ascend in x, rows descend in y).
  const pos = raw.find((i) => i.str.trim() === 'Pos.'), des = raw.find((i) => i.str.trim() === 'Designation');
  const rotated = !!pos && !!des && Math.abs(pos.x - des.x) < tol && Math.abs(pos.y - des.y) > tol;
  const items = rotated ? raw.map((i) => ({ x: 1000 - i.y, y: i.x, str: i.str })) : raw;
  const rows: Row[] = [];
  for (const it of [...items].filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x)) {
    const r = rows.find((q) => Math.abs(q.y - it.y) <= tol);
    if (r) r.cells.push(it); else rows.push({ y: it.y, cells: [it] });
  }
  rows.forEach((r) => r.cells.sort((a, b) => a.x - b.x));
  return rows;
}

export async function readPdfPages(data: Uint8Array): Promise<TextItem[][]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true, verbosity: 0 }).promise;
  const pages: TextItem[][] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    pages.push((tc.items as any[]).filter((t) => 'str' in t).map((t) => ({ x: t.transform[4], y: t.transform[5], str: t.str })));
  }
  return pages;
}

const PN = /^\d{7}$/;
const norm = (s: string) => s.replace(/,/g, '.').replace(/\s+/g, ' ').trim();

/**
 * Parse a Phoenix Contact (clipproject-style) planning export into ONE assembly draft:
 * mounting list -> rail order, order list -> quantities, bridge rows -> jumpers.
 */
export function parsePhoenixPages(pages: TextItem[][], knownPns: Record<string, string> = {}): AssemblyDraft {
  const d: AssemblyDraft = { kind: 'assembly', parts: [], order: [], bridges: [], warnings: [] };
  for (const items of pages) {
    const rows = toRows(items);
    const title = rows.find((r) => r.cells.length <= 2 && /^(Mounting list|Order|Bridges list)$/i.test(r.cells[0].str.trim()))?.cells[0].str.trim().toLowerCase();
    const orderPage = rows.some((r) => r.cells.some((c) => c.str.trim() === 'Quantity'));
    if (title === 'mounting list') {
      for (const r of rows) {
        const cs = r.cells.map((c) => c.str.trim());
        const pnIdx = cs.findIndex((c) => PN.test(c));
        if (pnIdx < 1 || !/^\d+$/.test(cs[0])) continue;
        const middle = cs.slice(1, pnIdx), designation = norm(cs[pnIdx + 1] ?? '');
        const pn = cs[pnIdx], pos = +cs[0];
        if (middle.length && /^\d+\.\d+$/.test(middle[0])) {
          const [a, b] = middle[0].split('.').map(Number);
          d.bridges.push({ pn, designation, spans: [a, b] });
        } else d.parts.push({ position: pos, terminalNo: middle[0] ? +middle[0] : undefined, pn, designation, qtyOnRail: 1, matchedBlock: knownPns[pn] });
      }
    } else if (orderPage) {
      for (const r of rows) {
        const cs = r.cells.map((c) => c.str.trim());
        if (cs.length >= 4 && /^\d+$/.test(cs[0]) && /^\d+$/.test(cs[1]) && PN.test(cs[2]))
          d.order.push({ pos: +cs[0], qty: +cs[1], pn: cs[2], designation: norm(cs[cs.length - 1]) });
      }
    }
  }
  d.parts.sort((a, b) => a.position - b.position);
  if (!d.parts.length) d.warnings.push('No mounting list found: rail order could not be recovered.');
  if (!d.order.length) d.warnings.push('No order list found: quantities could not be cross-checked.');
  // cross-check: rail parts + bridges must add up to the ordered quantities
  const onRail: Record<string, number> = {};
  for (const p of d.parts) onRail[p.pn] = (onRail[p.pn] ?? 0) + 1;
  for (const b of d.bridges) onRail[b.pn] = (onRail[b.pn] ?? 0) + 1;
  for (const o of d.order) if ((onRail[o.pn] ?? 0) !== o.qty) d.warnings.push(`Order list says ${o.qty} x ${o.pn} (${o.designation}) but the mounting list has ${onRail[o.pn] ?? 0}.`);
  return d;
}

export async function parsePhoenixPdf(data: Uint8Array, knownPns?: Record<string, string>) {
  return parsePhoenixPages(await readPdfPages(data), knownPns);
}
