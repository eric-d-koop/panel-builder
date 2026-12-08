import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ProjectSchema, RevisionLog, ConflictError } from '../src/index';
const P = () => ProjectSchema.parse(JSON.parse(readFileSync('data/reference-project.json', 'utf8')));

describe('revision log', () => {
  it('appends and numbers revisions', () => {
    const l = new RevisionLog(); const a = l.append(0, P()), b = l.append(1, P(), { label: 'Issued to customer' });
    expect([a.n, b.n, l.head]).toEqual([1, 2, 2]); expect(l.named().map((r) => r.label)).toEqual(['Issued to customer']);
  });
  it('a stale tab cannot overwrite newer work', () => {
    const l = new RevisionLog(); l.append(0, P()); const p2 = P(); p2.wires = []; l.append(1, p2);
    expect(() => l.append(1, P())).toThrow(ConflictError);
    expect(l.get(2)!.data.wires).toHaveLength(0); // newer work intact
  });
  it('stored data is a copy, not a live reference', () => {
    const l = new RevisionLog(); const p = P(); l.append(0, p); p.wires = []; expect(l.get(1)!.data.wires.length).toBeGreaterThan(0);
  });
  it('restore appends instead of rewriting history', () => {
    const l = new RevisionLog(); l.append(0, P()); const e = P(); e.wires = []; l.append(1, e);
    const r = l.restore(2, 1); expect(r.n).toBe(3); expect(r.data.wires.length).toBeGreaterThan(0); expect(l.get(2)!.data.wires).toHaveLength(0);
  });
});
