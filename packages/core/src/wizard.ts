import type { Project, Wire } from './schema';
import { panelGeo, type PanelSize } from './panel';
import { autoColor, COL_L } from './model';
import { emptyProject, placeDoors } from './doors';
import { wireDoors, upsKit, wireSupply } from './circuits';
import { underHubs } from './rail';

export interface WizardInput { size: PanelSize; doors: number; names?: string[]; /** per door; default true */ continuous?: boolean[]; /** per door; default true */ triggerPower?: boolean[] }

/** A complete, wired panel following the reference project's pattern for each door. Everything stays editable. */
export function wizardProject({ size, doors, names = [], continuous = [], triggerPower = [] }: WizardInput): Project {
  const geo = panelGeo({ size });
  if (!Number.isInteger(doors) || doors < 1 || doors > geo.maxDoors) throw new Error(`A ${size} inch panel takes 1 to ${geo.maxDoors} doors`);
  const P = emptyProject(size);
  // no supply at all when no door needs power (the hubs run on PoE)
  const powered = Array.from({ length: doors }, (_, i) => continuous[i] !== false || triggerPower[i] !== false).some(Boolean);
  if (powered) P.power = upsKit();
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

  placeDoors(P); // each door box beside what it connects to

  const rest = ids.flatMap((id, i): [string, string][] => [['net1:port', `hub${i + 1}:p0`], [`${id}:d4`, `hub${i + 1}:p1`]]);
  P.wires.push(...rest.map(([a, b]): Wire => ({ id: 'w' + P.n++, a, b, color: autoColor(P, a, b) })));
  if (powered) wireSupply(P);
  return P;
}
