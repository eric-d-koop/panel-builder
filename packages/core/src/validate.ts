import type { Project, TermMap } from './schema';
import { terms, epType, block } from './model';
import { powerOf, powerTerminals, layoutPower } from './power';

export const DEFAULT_DOOR_AMPS = 0.25;
export const UPS_OUTPUT_AMPS = 5, FUSE_AMPS = 2, RELAY_AMPS = 1;
export const doorAmps = (e: { loadAmps?: number }) => e.loadAmps ?? DEFAULT_DOOR_AMPS;

export type Severity = 'warning' | 'info';
export interface Issue { id: string; rule: string; severity: Severity; message: string; hint?: string; wire?: string; term?: string }

const hubGroup = (t: { dev: string; key: string }) => (t.dev.startsWith('hub') ? block('ua-hub-door').terminals.find((x) => x.key === t.key)?.group : undefined);
const RELAY_GROUPS = ['lock_dry', 'lock_12v', 'aux_door_op', 'aux_siren'];
const POWERED_OUT = ['lock_12v', 'aux_siren', 'out_12v'];
/** Live validation. Warnings only, never blockers (spec 5.7). */
export function validate(P: Project, T: TermMap = terms(P)): Issue[] {
  const pwr = new Map(powerTerminals(powerOf(P)).map((t) => [t.key, t]));
  const pt = (t: { dev: string; key: string }) => (t.dev === 'pwr' ? pwr.get(t.key) : undefined);
  const isPlus24 = (t: { dev: string; key: string }) => pt(t)?.role === '+24';
  const isZeroV = (t: { dev: string; key: string }) => pt(t)?.role === '0V';
  const fuseName = (t: { dev: string; key: string }) => { const x = pt(t); return x && x.key.startsWith('k') && x.role === '+24' ? x.group : null; };
  const out: Issue[] = [];
  const name = (t: { devName: string; name: string }) => `${t.devName} · ${t.name}`;
  for (const w of P.wires) {
    const A = T[w.a], B = T[w.b]; if (!A || !B) continue;
    for (const [h, o] of [[A, B], [B, A]]) {
      const g = hubGroup(h); if (!g) continue;
      if (POWERED_OUT.includes(g) && (isPlus24(o) || isZeroV(o)))
        out.push({ id: `ext-${w.id}`, rule: 'external-voltage-into-powered-output', severity: 'warning', wire: w.id, message: `${isPlus24(o) ? '+24 V' : '0 V'} is wired into ${name(h)}, which is a powered 12 V output.`, hint: 'Use the dry "LOCK dry" relay for an external supply.' });
      if (RELAY_GROUPS.includes(g)) {
        if (isPlus24(o) && /\bNO$/.test(h.name))
          out.push({ id: `feed-${w.id}`, rule: 'relay-feed-on-no', severity: 'warning', wire: w.id, message: `Supply feed goes into ${name(h)}.`, hint: 'Feed a dry relay on COM and put the load on NO or NC.' });
        if (isZeroV(o))
          out.push({ id: `neg-${w.id}`, rule: 'switching-negative-leg', severity: 'warning', wire: w.id, message: `${name(h)} switches the negative (0 V) leg.`, hint: 'Switch the positive leg instead. A switched negative leaves the field device at +V, and a ground fault on that run can bypass the relay and unlock the door.' });
      }
    }
  }
  // terminal capacity: more than two conductors on one terminal (twin ferrule limit)
  const count: Record<string, string[]> = {};
  for (const w of P.wires) for (const id of [w.a, w.b]) if (T[id]) (count[id] ??= []).push(w.id);
  for (const [id, ws] of Object.entries(count))
    if (ws.length > 2 && !['outlet', 'net'].includes(epType(P, T[id].dev) ?? '')) // a network switch is not a screw terminal
      out.push({ id: `cap-${id}`, rule: 'terminal-capacity', severity: 'warning', term: id, message: `${ws.length} conductors on ${name(T[id])}; limit is two (twin ferrule).`, hint: 'Add a feed-through terminal or a bridge.' });
  // over-current. A door draws its load through Power + (d0), or through the hub relay when it has no continuous power.
  const doors = P.eps.filter((e) => e.type === 'door');
  const other = (w: { a: string; b: string }, id: string) => T[w.a === id ? w.b : w.a];
  const fedBy = (doorId: string) => P.wires.filter((w) => w.a === `${doorId}:d0` || w.b === `${doorId}:d0`).map((w) => other(w, `${doorId}:d0`)).filter(Boolean);
  const perFuse: Record<string, { amps: number; names: string[] }> = {};
  let total = 0;
  const partners = (ref: string) => P.wires.filter((w) => w.a === ref || w.b === ref).map((w) => other(w, ref)).filter(Boolean);
  /** Without continuous power the lock draws through trigger in 1: trigger block -> hub relay -> its COM feed. */
  const viaRelay = (doorId: string) => partners(`${doorId}:d2`).flatMap((t) => {
    // the other screw of the same strip block is the same potential
    const twin = t.dev === 'pwr' && /^k\d+$/.test(t.key) ? `pwr:k${+t.key.slice(1) ^ 1}` : null;
    const relays = (twin ? partners(twin) : [t]).filter((h) => RELAY_GROUPS.includes(hubGroup(h) ?? ''));
    return relays.map((r) => ({ relay: r, feeds: partners(r.id.replace(/t(\d+)$/, (_, n) => 't' + (Math.floor(+n / 3) * 3 + 1))) }));
  });
  for (const e of doors) {
    const relayPath = e.continuous === false && e.triggerPower !== false ? viaRelay(e.id) : [];
    if (doorAmps(e) > RELAY_AMPS + 1e-9) for (const { relay } of relayPath)
      out.push({ id: `relay-${e.id}`, rule: 'relay-overload', severity: 'warning', term: relay.id, message: `${e.name} draws ${doorAmps(e)} A through ${relay.devName} · ${relay.name}, rated ${RELAY_AMPS} A.`, hint: 'Give the door continuous power and use the hub contact only as the trigger, or add an external relay.' });
    const src = e.continuous === false ? relayPath.flatMap((r) => r.feeds) : fedBy(e.id); if (!src.length) continue; // a dry trigger with no continuous power draws nothing from us
    total += doorAmps(e);
    for (const t of src) { const g = fuseName(t); if (g) { const x = (perFuse[g] ??= { amps: 0, names: [] }); x.amps += doorAmps(e); x.names.push(e.name); } }
  }
  for (const [g, x] of Object.entries(perFuse)) if (x.amps > FUSE_AMPS + 1e-9)
    out.push({ id: `fuse-${g}`, rule: 'fuse-overload', severity: 'warning', message: `${g} feeds ${x.amps.toFixed(2)} A (${x.names.join(', ')}) but its fuse is ${FUSE_AMPS} A.`, hint: 'Move a door to the other fuse or use a larger fuse.' });
  if (powerOf(P).items.some((i) => i.part === 'ups') && total > UPS_OUTPUT_AMPS + 1e-9)
    out.push({ id: 'ups-overload', rule: 'ups-overload', severity: 'warning', message: `Total 24 V door load is ${total.toFixed(2)} A, above the UPS output of ${UPS_OUTPUT_AMPS} A.` });
  // a door's relay contacts wired straight to a hub relay carry the door load; the hub relays are rated 1 A
  for (const e of doors.filter((d) => d.triggerPower !== false)) for (const k of ['d2', 'd3']) for (const w of P.wires) {
    if (w.a !== `${e.id}:${k}` && w.b !== `${e.id}:${k}`) continue;
    const o = other(w, `${e.id}:${k}`), g = o && hubGroup(o);
    if (g && RELAY_GROUPS.includes(g) && doorAmps(e) > RELAY_AMPS + 1e-9)
      out.push({ id: `relay-${w.id}`, rule: 'relay-overload', severity: 'warning', wire: w.id, message: `${e.name} draws ${doorAmps(e)} A through ${o.devName} · ${o.name}, rated ${RELAY_AMPS} A.`, hint: 'Switch the load with an external relay and use the hub contact only as the trigger.' });
  }
  // completeness
  for (const t of pwr.values()) if (t.role === 'ac' && !count['pwr:' + t.key]) out.push({ id: 'ac-unwired-' + t.key, rule: 'ups-ac-unwired', severity: 'warning', term: 'pwr:' + t.key, message: 'Power supply AC in is not wired to an outlet.' });
  for (const q of layoutPower(powerOf(P)).placed) if (q.part.kind === 'fuse' && q.item.fuse === false) out.push({ id: 'nofuse-' + q.item.id, rule: 'fuse-missing', severity: 'warning', term: `pwr:k${2 * (q.item.t ?? 0)}`, message: `${q.label} fuse terminal has no fuse.` });
  for (const e of P.eps) if (e.type === 'door' && !count[`${e.id}:d4`]) out.push({ id: `rdr-${e.id}`, rule: 'door-without-reader', severity: 'warning', term: `${e.id}:d4`, message: `${e.name} has no reader (PoE) connection.` });
  return out;
}
