import type { Block, Project } from './schema';

export interface TerminalDiff {
  added: string[]; removed: string[];
  renamed: { key: string; from: string; to: string }[];
  moved: { key: string; dx: number; dy: number }[];
  regrouped: { key: string; from?: string; to?: string }[];
}

/** Diff two block versions by stable terminal key. */
export function diffBlocks(a: Block, b: Block): TerminalDiff {
  const A = new Map(a.terminals.map((t) => [t.key, t])), B = new Map(b.terminals.map((t) => [t.key, t]));
  const d: TerminalDiff = { added: [], removed: [], renamed: [], moved: [], regrouped: [] };
  for (const k of B.keys()) if (!A.has(k)) d.added.push(k);
  for (const [k, t] of A) {
    const u = B.get(k);
    if (!u) { d.removed.push(k); continue; }
    if (t.name !== u.name) d.renamed.push({ key: k, from: t.name, to: u.name });
    if (t.group !== u.group) d.regrouped.push({ key: k, from: t.group, to: u.group });
    const dx = +(u.x - t.x).toFixed(3), dy = +(u.y - t.y).toFixed(3);
    if (dx || dy) d.moved.push({ key: k, dx, dy });
  }
  return d;
}

/**
 * Upgrading a placement to a new block version. Wires are never re-mapped: any wire on a removed
 * terminal is reported as orphaned and left untouched so the user decides.
 * `devs` = the project device ids that use this block (e.g. ['hub1','hub2']).
 */
export function upgradeImpact(P: Project, devs: string[], from: Block, to: Block) {
  const diff = diffBlocks(from, to);
  const gone = new Set(diff.removed);
  const orphans = P.wires.filter((w) => [w.a, w.b].some((r) => { const [dev, key] = r.split(':'); return devs.includes(dev) && gone.has(key); }));
  return { diff, orphanedWires: orphans.map((w) => w.id), safe: orphans.length === 0 };
}

/** Which projects pin an older version of a block. */
export function projectsOnOlderVersion(pins: { projectId: string; blocks: Record<string, number> }[], slug: string, latest: number) {
  return pins.filter((p) => (p.blocks[slug] ?? latest) < latest).map((p) => p.projectId);
}
