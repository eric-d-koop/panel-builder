import type { Project, Endpoint } from './schema';
import { HUB_H, COL_R, hubIds, powerLength, epH, epLeft, alignEps } from './model';
import { panelGeo, type PanelSize } from './panel';
import { emptyPower } from './power';

/** A new panel: enclosure and wire duct, plus the two by-others receptacles at the bottom. */
export const emptyProject = (size: PanelSize = '42'): Project => {
  const geo = panelGeo({ size });
  return {
    v: 1, size, pos: { pwr: geo.powerY }, labels: {}, wires: [], n: 1, tidy: true, power: emptyPower(),
    eps: [
      { id: 'out1', type: 'outlet', name: 'Panel duplex 1', x: 23, y: geo.outletY, v2: true },
      { id: 'out2', type: 'outlet', name: 'Panel duplex 2', x: 225, y: geo.outletY, v2: true },
    ],
  };
};

/** The hub paired with a door. Older projects have no link, so door1 pairs with hub1, door2 with hub2. */
export function hubOfDoor(P: Project, door: Endpoint): string | null {
  const id = door.hub ?? (/^door(\d+)$/.test(door.id) ? 'hub' + door.id.slice(4) : null);
  return id && id in P.pos ? id : null;
}

const GAP = 25; // room for the wiring channels above and below a hub
/** First free position on the rail for a hub, top down. Null when it does not fit. */
export function freeHubSlot(P: Project): number | null {
  const taken = hubIds(P).map((h) => [P.pos[h], P.pos[h] + HUB_H]);
  const len = powerLength(P);
  if (len) taken.push([P.pos.pwr, P.pos.pwr + len]);
  const { rail } = panelGeo(P);
  for (let y = 105; y + HUB_H <= rail.y + rail.h; y += 0.5)
    if (taken.every(([a, b]) => y + HUB_H + GAP <= a || y >= b + GAP)) return y;
  return null;
}

/** Adds a door and its Door Hub together (1:1). Returns null, changing nothing, if the panel cannot take another. */
export function addDoor(P: Project): string | null {
  const geo = panelGeo(P);
  if (geo.size === '28' && hubIds(P).length >= geo.maxDoors) return null;
  const y = freeHubSlot(P);
  if (y === null) return null;
  let h = 1; while (`hub${h}` in P.pos) h++;
  const id = 'ep' + P.n++;
  const endY = Math.min(geo.vb.y + geo.vb.h - 70, P.eps.filter((e) => e.type !== 'outlet' && !epLeft(e)).reduce((m, e) => Math.max(m, e.y + epH(e)), 100) + 14);
  P.pos['hub' + h] = y;
  P.eps.push({ id, type: 'door', name: 'Door ' + h, x: COL_R, y: endY, hub: 'hub' + h });
  alignEps(P);
  return id;
}

/** Removes an endpoint; a door takes its hub with it. Their wires and labels go too. */
export function removeEndpoint(P: Project, id: string) {
  const e = P.eps.find((x) => x.id === id); if (!e) return;
  const gone = [id];
  const hub = e.type === 'door' ? hubOfDoor(P, e) : null;
  if (hub) { gone.push(hub); delete P.pos[hub]; }
  const hit = (ref: string) => gone.includes(ref.split(':')[0]);
  P.eps = P.eps.filter((x) => x.id !== id);
  P.wires = P.wires.filter((w) => !hit(w.a) && !hit(w.b));
  for (const k of Object.keys(P.labels)) if (hit(k)) delete P.labels[k];
}

/** Switch a door's continuous power on or off. Off removes Power + / Power − along with their wires and labels. */
export function setContinuousPower(P: Project, id: string, on: boolean) {
  const e = P.eps.find((x) => x.id === id && x.type === 'door'); if (!e) return;
  if (on) delete e.continuous;
  else {
    e.continuous = false;
    const gone = [`${id}:d0`, `${id}:d1`];
    P.wires = P.wires.filter((w) => !gone.includes(w.a) && !gone.includes(w.b));
    for (const k of gone) delete P.labels[k];
  }
  alignEps(P);
}
