import type { Project, Wire } from './schema';
import { panelGeo, type PanelSize } from './panel';
import { setBridge, layoutPower, type PowerConfig } from './power';
import { alignEps, autoColor, epH, COL_L } from './model';
import { emptyProject } from './doors';

export interface WizardInput { size: PanelSize; doors: number; names?: string[]; /** per door; default true */ continuous?: boolean[] }

/** UPS kit with one fuse, 0 V and trigger terminal per door; all fuses jumpered together, all negatives jumpered together. */
export function wizardPower(doors: number): PowerConfig {
  const parts = ['bracket', 'battery', 'ups', ...Array(doors).fill('fuse'), ...Array(doors).fill('bk'), ...Array(doors).fill('og'), 'cover', 'bracket'];
  // built directly so terminal numbers run 0.. along the strip, matching the standard kit
  let t = 0;
  const items = parts.map((part, i) => ({ id: 'p' + i, part, ...(['fuse', 'bk', 'og'].includes(part) ? { t: t++ } : {}) }));
  let c: PowerConfig = { items, bridges: [], next: items.length };
  if (doors > 1) for (const [part, color] of [['fuse', 'red'], ['bk', 'gray']] as const) {
    const run = c.items.filter((i) => i.part === part);
    c = setBridge(c, run[0].id, run[run.length - 1].id, color);
  }
  return c;
}

/** A complete, wired panel following the reference project's pattern for each door. Everything stays editable. */
export function wizardProject({ size, doors, names = [], continuous = [] }: WizardInput): Project {
  const geo = panelGeo({ size });
  if (!Number.isInteger(doors) || doors < 1 || doors > geo.maxDoors) throw new Error(`A ${size} inch panel takes 1 to ${geo.maxDoors} doors`);
  const P = emptyProject(size);
  P.power = wizardPower(doors);
  // door boxes sit centred beside the power assembly, and never below the wire duct, so each wire runs straight in
  const GAP = 23, heights = Array.from({ length: doors }, (_, i) => epH({ id: '', type: 'door', name: '', x: 0, y: 0, continuous: continuous[i] !== false }));
  const stack = heights.reduce((m, h) => m + h, 0) + (doors - 1) * GAP;
  const middle = P.pos.pwr + layoutPower(P.power).length / 2;
  let doorY = Math.round(Math.min(middle - stack / 2, geo.ductBottom - 8 - stack));
  P.eps.push({ id: 'net1', type: 'net', name: 'Network switch', x: COL_L, y: 142 });
  for (let i = 1; i <= doors; i++) {
    P.pos['hub' + i] = 105 + (i - 1) * 151;
    P.eps.push({ id: 'door' + i, type: 'door', hub: 'hub' + i, name: names[i - 1]?.trim() || 'Door ' + i, x: COL_L, y: doorY, ...(continuous[i - 1] === false ? { continuous: false } : {}) });
    doorY += heights[i - 1] + GAP;
  }
  alignEps(P);

  const wires: [string, string][] = [];
  const t = (block: number, side: 0 | 1) => `pwr:k${2 * block + side}`; // blocks: fuses 0.., negatives doors.., triggers 2*doors..
  for (let i = 0; i < doors; i++) {
    const hub = 'hub' + (i + 1), door = 'door' + (i + 1), fuse = i, neg = doors + i, trg = 2 * doors + i;
    wires.push(
      ['net1:port', `${hub}:p0`], [`${door}:d4`, `${hub}:p1`],
      ...(continuous[i] === false ? [] : [[t(fuse, 1), `${door}:d0`], [`${door}:d1`, t(neg, 1)]] as [string, string][]),
      [`${door}:d3`, t(neg, 1)],
      [t(fuse, 1), `${hub}:t1`], [t(trg, 0), `${hub}:t0`], [`${door}:d2`, t(trg, 1)],
    );
  }
  // the cord uses the right-hand outlet, so it stays clear of the door wiring on the left
  wires.push(['pwr:s0', t(0, 0)], ['pwr:s2', t(doors, 0)], ['pwr:bt0', 'pwr:bat+'], ['pwr:bt1', 'pwr:bat-'], ['pwr:ac', 'out2:r0']);
  const isLockCom = (ref: string) => /^hub\d+:t1$/.test(ref); // LOCK dry COM feed
  P.wires = wires.map(([a, b], i): Wire => ({ id: 'w' + (i + 1), a, b, 
    color: isLockCom(a) || isLockCom(b) ? 'Blue' : autoColor(P, a, b) }));
  P.n = wires.length + 1;
  return P;
}
