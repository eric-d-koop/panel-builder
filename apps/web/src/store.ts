import { ProjectSchema, alignEps, type Project } from '@panel/core';
import ref from '../../../data/reference-project.json';

const KEY = 'panel-builder-v1';
export function loadInitial(): Project {
  try { const j = localStorage.getItem(KEY); if (j) { const p = ProjectSchema.parse(JSON.parse(j)); alignEps(p); return p; } } catch { /* fall through */ }
  const p = ProjectSchema.parse(structuredClone(ref)); alignEps(p); return p;
}
export const persist = (p: Project) => localStorage.setItem(KEY, JSON.stringify(p));
export const clone = (p: Project): Project => JSON.parse(JSON.stringify(p));
