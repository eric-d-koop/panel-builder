import type { Project } from '@panel/core';

export type Headers_ = () => Promise<Record<string, string>>;
export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

export function createApi(authHeaders: Headers_) {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await fetch(path, { method, headers: { ...(await authHeaders()), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(r.status, typeof j.error === 'string' ? j.error : `Request failed (${r.status})`);
    return j as T;
  }
  return {
    seed: () => call('POST', '/api/seed'),
    projects: () => call<{ id: string; name: string; head: number }[]>('GET', '/api/projects'),
    project: (id: string) => call<{ id: string; name: string; revision: number; data: Project }>('GET', `/api/projects/${id}`),
    create: (name: string, data: Project) => call<{ id: string }>('POST', '/api/projects', { name, data }),
    rename: (id: string, name: string) => call('PATCH', `/api/projects/${id}`, { name }),
    remove: (id: string) => call('DELETE', `/api/projects/${id}`),
    save: (id: string, baseRevision: number, data: Project, label?: string) => call<{ revision: number }>('POST', `/api/projects/${id}/revisions`, { baseRevision, data, label }),
    history: (id: string) => call<{ revision: number; label: string | null; at: string }[]>('GET', `/api/projects/${id}/revisions`),
    revision: (id: string, n: number) => call<{ data: Project }>('GET', `/api/projects/${id}/revisions/${n}`),
    saveBlock: async (block: { id: string }) => {
      try { return await call<{ version: number }>('POST', '/api/blocks', block); }
      catch (e) { if (e instanceof ApiError && e.status === 409) return call<{ version: number }>('POST', `/api/blocks/${block.id}/versions`, block); throw e; }
    },
  };
}
export type Api = ReturnType<typeof createApi>;
