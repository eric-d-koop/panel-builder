import type { Project, Wire } from './schema';
import { panelGeo, type PanelSize } from './panel';
import { layoutPower, type PowerConfig } from './power';
import { alignEps, autoColor, epH, COL_L } from './model';
import { emptyProject } from './doors';
import { wireDoors } from './circuits';
import { underHubs } from './rail';

export interface WizardInput { size: PanelSize; doors: number; names?: string[]; /** per door; default true */ continuous?: boolean[]; /** per door; default true */ triggerPower?: boolean[] }

/** The UPS and battery between end brackets; wireDoors adds the terminal strip the doors need. */
const upsKit = (): PowerConfig => ({ items: [{ id: 'b1', part: 'bracket' }, { id: 'bat', part: 'battery' }, { id: 'ups', part: 'ups' }, { id: 'b2', part: 'bracket' }], bridges: [], next: 0 });

/** A complete, wired panel following the reference project's pattern for each door. Everything stays editable. */
export function wizardProject({ size, doors, names = [], continuous = [], triggerPower = [] }: WizardInput): Project {
  const geo = panelGeo({ size });
  if (!Number.isInteger(doors) || doors < 1 || doors > geo.maxDoors) throw new Error(`A ${size} inch panel takes 1 to ${geo.maxDoors} doors`);
  const P = emptyProject(size);
  P.power = upsKit();
  const ids = Array.from({ length: doors }, (_, i) => 'door' + (i + 1));
  P.eps.push({ id: 'net1', type: 'net', name: 'Network switch', x: COL_L, y: 142 });
  ids.forEach((id, i) => {
    P.pos['hub' + (i + 1)] = 105 + i * 151;
    P.eps.push({ id, type: 'door', hub: 'hub' + (i + 1), name: names[i]?.trim() || 'Door ' + (i + 1), x: COL_L, y: 600 + i * 90,
      ...(continuous[i] === false ? { continuous: false } : {}), ...(triggerPower[i] === false ? { triggerPower: false } : {}) });
  });
  P.pos.pwr = underHubs(P)!; // the power assembly sits right under the hubs
  P.n = 1;
  wireDoors(P, ids);

  // door boxes sit centred beside the power assembly, and never below the wire duct, so each wire runs straight in
  const boxes = ids.map((id) => P.eps.find((e) => e.id === id)!), GAP = 23;
  const stack = boxes.reduce((m, e) => m + epH(e), 0) + (doors - 1) * GAP;
  let y = Math.round(Math.min(P.pos.pwr + layoutPower(P.power!).length / 2 - stack / 2, geo.ductBottom - 8 - stack));
  for (const e of boxes) { e.y = y; y += epH(e) + GAP; }
  alignEps(P);

  const rest: [string, string][] = [
    ...ids.flatMap((id, i): [string, string][] => [['net1:port', `hub${i + 1}:p0`], [`${id}:d4`, `hub${i + 1}:p1`]]),
    // the cord uses the right-hand outlet, so it stays clear of the door wiring on the left
    ['pwr:bt0', 'pwr:bat+'], ['pwr:bt1', 'pwr:bat-'], ['pwr:ac', 'out2:r0'],
  ];
  P.wires.push(...rest.map(([a, b]): Wire => ({ id: 'w' + P.n++, a, b, color: autoColor(P, a, b) })));
  return P;
}
