import type { Project } from './schema';
import { HUBS, RAIL } from './model';

export interface BomLine { qty: number; manufacturer: string; pn: string; desc: string }
export interface BomRow extends BomLine { n: number }

const LC = 'Littelfuse', PX = 'Phoenix Contact';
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
const POWER: BomLine[] = [
  { qty: 1, manufacturer: PX, pn: '1359613', desc: 'TRIO3-UPS/1AC/24DC/5 UPS with power supply' },
  { qty: 1, manufacturer: PX, pn: '1394729', desc: 'TRIO-BAT/PB/24DC/1.2AH battery module' },
  { qty: 2, manufacturer: PX, pn: '3046032', desc: 'UT 4-HESI (5X20) fuse terminal block (F1, F2)' },
  { qty: 2, manufacturer: LC, pn: '0477002.MXP', desc: 'Fuse 5 x 20 mm ceramic, 2 A slow-blow (Digi-Key F2987-ND)' },
  { qty: 2, manufacturer: PX, pn: '3045143', desc: 'UT 4 BK feed-through terminal (0V)' },
  { qty: 2, manufacturer: PX, pn: '3045101', desc: 'UT 4 OG feed-through terminal (TRG)' },
  { qty: 1, manufacturer: PX, pn: '3047028', desc: 'D-UT 2,5/10 end cover' },
  { qty: 2, manufacturer: PX, pn: '3022276', desc: 'CLIPFIX 35-5 end bracket' },
  { qty: 1, manufacturer: PX, pn: '3030336', desc: 'FBS 2-6 plug-in bridge, red (F1-F2)' },
  { qty: 1, manufacturer: PX, pn: '3032237', desc: 'FBS 2-6 GY plug-in bridge, gray (0V)' },
];

/** Computed, never typed. Quantities aggregate by part number; outlets are "by others" and excluded. */
export function computeBom(P: Project): BomRow[] {
  const lines: BomLine[] = [...INFRA];
  for (const h of HUBS) if (h in P.pos) lines.push(...HUB);
  if ('pwr' in P.pos) lines.push(...POWER);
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
