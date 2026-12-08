import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ProjectSchema, block, diffBlocks, upgradeImpact, projectsOnOlderVersion, type Block } from '../src/index';

const P = () => ProjectSchema.parse(JSON.parse(readFileSync('data/reference-project.json', 'utf8')));
const hub = () => block('ua-hub-door');
const edit = (fn: (b: Block) => void): Block => { const b = JSON.parse(JSON.stringify(hub())); fn(b); return b; };

describe('block versioning', () => {
  it('identical versions have an empty diff', () => {
    const d = diffBlocks(hub(), hub());
    expect(d).toEqual({ added: [], removed: [], renamed: [], moved: [], regrouped: [] });
  });
  it('detects moved, renamed and added terminals', () => {
    const v2 = edit((b) => { b.terminals.find((t) => t.key === 'p1')!.y += 2; b.terminals.find((t) => t.key === 't0')!.name = 'LOCK NO'; b.terminals.push({ key: 'x1', name: 'New', x: 1, y: 1 }); });
    const d = diffBlocks(hub(), v2);
    expect(d.moved).toEqual([{ key: 'p1', dx: 0, dy: 2 }]);
    expect(d.renamed[0].key).toBe('t0'); expect(d.added).toEqual(['x1']);
  });
  it('removing a wired terminal lists orphaned wires and never touches them', () => {
    const p = P(), before = JSON.stringify(p.wires);
    const v2 = edit((b) => { b.terminals = b.terminals.filter((t) => t.key !== 't1'); }); // COM used by w9, w14
    const r = upgradeImpact(p, ['hub1', 'hub2'], hub(), v2);
    expect(r.safe).toBe(false); expect(r.orphanedWires.sort()).toEqual(['w14', 'w9']);
    expect(JSON.stringify(p.wires)).toBe(before);
  });
  it('removing an unused terminal is safe', () => {
    const v2 = edit((b) => { b.terminals = b.terminals.filter((t) => t.key !== 'b9'); });
    expect(upgradeImpact(P(), ['hub1', 'hub2'], hub(), v2).safe).toBe(true);
  });
  it('finds projects pinned to an older version', () => {
    expect(projectsOnOlderVersion([{ projectId: 'a', blocks: { hub: 1 } }, { projectId: 'b', blocks: { hub: 2 } }], 'hub', 2)).toEqual(['a']);
  });
});
