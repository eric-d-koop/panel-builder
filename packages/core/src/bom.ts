import type { Project } from './schema';
import { hubIds, hasRail, RAIL } from './model';
import { powerOf, layoutPower, FUSE_PART, BRIDGE_PARTS } from './power';

export interface BomLine { qty: number; manufacturer: string; pn: string; desc: string }
export interface BomRow extends BomLine { n: number }

const PX = 'Phoenix Contact';
/** BOM rules per block (spec 5.5). Infrastructure first, then placements in rail order. */
const INFRA: BomLine[] = [
  { qty: 1, manufacturer: 'Legrand On-Q', pn: 'EN4280', desc: '42 in enclosure, no cover' },
  { qty: 1, manufacturer: 'Legrand On-Q', pn: '364450-04', desc: 'Extension ring' },
  { qty: 1, manufacturer: 'Legrand On-Q', pn: 'EN4260', desc: 'Door / cover' },
  { qty: 2, manufacturer: 'Panduit', pn: 'G3X3WH6', desc: 'Wire duct 3 x 3 in, white, 6 ft (cut to fit)' },
  { qty: 2, manufacturer: 'Panduit', pn: 'C3WH6', desc: 'Duct cover 3 in, white, 6 ft (cut to fit)' },
  { qty: 1, manufacturer: PX, pn: '0801733', desc: `DIN rail NS 35/7,5 PERF 2000MM (cut to ${RAIL.h} mm)` },
];
const HUB: BomLine[] = [{ qty: 1, manufacturer: 'Ubiquiti', pn: 'UA-Hub-Door', desc: 'UniFi Access Door Hub' }];

/** Power assembly lines in a fixed catalog order (so balloon numbers do not shuffle when parts are reordered). */
function powerLines(P: Project): BomLine[] {
  const cfg = powerOf(P), { placed } = layoutPower(cfg), out: BomLine[] = [];
  const add = (x: { manufacturer: string; pn: string; desc: string }, desc = x.desc) => {
    const hit = out.find((l) => l.pn === x.pn); if (hit) hit.qty++; else out.push({ qty: 1, manufacturer: x.manufacturer, pn: x.pn, desc });
  };
  const of = (id: string) => placed.filter((q) => q.item.part === id);
  const withLabels = (id: string) => { const list = of(id); if (!list.length) return; const labels = [...new Set(list.map((q) => q.label).filter(Boolean))].join(', '); for (const q of list) add(q.part, labels ? `${q.part.desc} (${labels})` : q.part.desc); };
  for (const q of of('ups')) add(q.part);
  for (const q of of('battery')) add(q.part);
  withLabels('fuse');
  for (const q of placed) if (q.part.kind === 'fuse' && q.item.fuse !== false) add(FUSE_PART);
  withLabels('bk'); withLabels('og');
  for (const q of of('cover')) add(q.part);
  for (const q of of('bracket')) add(q.part);
  for (const color of ['red', 'gray'] as const) for (const b of cfg.bridges.filter((x) => x.part === color)) {
    const labels = [b.a, b.b].map((id) => placed.find((q) => q.item.id === id)?.label ?? '');
    const same = labels[0] === labels[1];
    add(BRIDGE_PARTS[color], `${BRIDGE_PARTS[color].desc} (${same ? labels[0] : labels.join('-')})`);
  }
  for (const q of of('custom')) add(q.part);
  return out;
}

/** Computed, never typed. Quantities aggregate by part number; outlets are "by others" and excluded. */
export function computeBom(P: Project): BomRow[] {
  const lines: BomLine[] = INFRA.filter((l) => l.pn !== '0801733' || hasRail(P));
  for (const _ of hubIds(P)) lines.push(...HUB);
  if ('pwr' in P.pos) lines.push(...powerLines(P));
  const rows: BomRow[] = [];
  for (const l of lines) {
    const hit = rows.find((r) => r.pn === l.pn);
    if (hit) hit.qty += l.qty; else rows.push({ ...l, n: rows.length + 1 });
  }
  return rows;
}

export const bomCsv = (rows: BomRow[]) => {
  const q = (v: unknown) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return ['#,Qty,Manufacturer,Part number,Description', ...rows.map((r) => [r.n, r.qty, r.manufacturer, r.pn, r.desc].map(q).join(','))].join('\n');
};
