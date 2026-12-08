import type { Project } from './schema';

export interface Revision { n: number; data: Project; label?: string; at: string; by?: string; pinnedBlocks?: Record<string, number> }
export class ConflictError extends Error {
  constructor(public head: number, public base: number) { super(`Conflict: you edited revision ${base}, but the project is now at revision ${head}. Reload to see the latest, then reapply your change.`); }
}

/** Append-only revision log with optimistic concurrency. A stale base can never overwrite newer work. */
export class RevisionLog {
  constructor(public revisions: Revision[] = []) {}
  get head() { return this.revisions.length ? this.revisions[this.revisions.length - 1].n : 0; }
  append(base: number, data: Project, o: { label?: string; by?: string; at?: string; pinnedBlocks?: Record<string, number> } = {}): Revision {
    if (base !== this.head) throw new ConflictError(this.head, base);
    const r: Revision = { n: this.head + 1, data: JSON.parse(JSON.stringify(data)), at: o.at ?? new Date().toISOString(), label: o.label, by: o.by, pinnedBlocks: o.pinnedBlocks };
    this.revisions.push(r); return r;
  }
  get(n: number) { return this.revisions.find((r) => r.n === n); }
  /** Restoring never rewrites history: it appends a new revision copying the old data. */
  restore(base: number, n: number, o: { by?: string } = {}) {
    const old = this.get(n); if (!old) throw new Error(`No revision ${n}`);
    return this.append(base, old.data, { label: `Restored revision ${n}`, by: o.by });
  }
  named() { return this.revisions.filter((r) => r.label); }
}
