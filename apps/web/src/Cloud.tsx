import { useEffect, useMemo, useRef, useState } from 'react';
import { alignEps, emptyProject, ProjectSchema, type Project } from '@panel/core';
import { ApiError, type Api } from './api';
import { loadInitial } from './store';
import { Tool, type Storage } from './App';
import { Wizard } from './Wizard';

const parse = (d: unknown) => { const p = ProjectSchema.parse(JSON.parse(JSON.stringify(d))); alignEps(p); return p; };

/** Saves are serialised so each one builds on the revision the previous one created. After a conflict nothing more is sent. */
function createStorage(api: Api, id: string, start: number, onRevision: (n: number) => void, onConflict: (m: string) => void): Storage & { revision: () => number } {
  let revision = start, dead = false, chain: Promise<unknown> = Promise.resolve();
  return {
    revision: () => revision,
    save(p, label) {
      const run = chain.then(async () => {
        if (dead) throw new Error('Not saved: this tab is out of date');
        try { revision = (await api.save(id, revision, p, label)).revision; onRevision(revision); return `Saved (revision ${revision})`; }
        catch (e) { if (e instanceof ApiError && e.status === 409) { dead = true; onConflict(e.message); } throw e; }
      });
      chain = run.catch(() => {});
      return run;
    },
  };
}

export function Cloud({ api, account }: { api: Api; account?: React.ReactNode }) {
  const [list, setList] = useState<{ id: string; name: string }[] | null>(null);
  const [open, setOpen] = useState<{ id: string; name: string; revision: number; data: Project; nonce: number } | null>(null);
  const [rev, setRev] = useState(0);
  const [conflict, setConflict] = useState('');
  const [error, setError] = useState('');
  const [history, setHistory] = useState<{ revision: number; label: string | null; at: string }[] | null>(null);
  const latest = useRef<Project | null>(null);
  const [wizard, setWizard] = useState(false);

  const load = async (id: string) => {
    const p = await api.project(id), data = parse(p.data);
    latest.current = data; setConflict(''); setHistory(null); setRev(p.revision);
    setOpen({ id, name: p.name, revision: p.revision, data, nonce: Date.now() });
    localStorage.setItem('panel-builder-open', id);
  };
  const guard = (fn: () => Promise<unknown>) => () => { setError(''); fn().catch((e) => setError((e as Error).message)); };

  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return; booted.current = true; // never create the first project twice
    guard(async () => {
      await api.seed();
      let ps = await api.projects();
      if (!ps.length) { await api.create('Low Voltage Panel', loadInitial()); ps = await api.projects(); }
      setList(ps);
      const last = localStorage.getItem('panel-builder-open');
      await load(ps.find((p) => p.id === last)?.id ?? ps[0].id);
    })();
  }, []);

  const storage = useMemo(() => open && createStorage(api, open.id, open.revision, setRev, setConflict), [open?.id, open?.nonce]);

  if (!open || !storage || !list) return <p className="loading" role="status">{error || 'Loading your projects…'}</p>;

  return (
    <>
      <div className="cloudbar">
        <label htmlFor="proj">Project</label>
        <select id="proj" value={open.id} onChange={(e) => guard(() => load(e.target.value))()}>{list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <button onClick={() => setWizard(true)}>New project</button>
        <button onClick={guard(async () => {
          const name = prompt('New name for this project', open.name)?.trim(); if (!name || name === open.name) return;
          await api.rename(open.id, name);
          setList(await api.projects()); setOpen((o) => o && { ...o, name }); // same nonce: the editor and its unsaved work stay put
        })}>Rename</button>
        <button className="danger" onClick={guard(async () => {
          if (!confirm(`Delete "${open.name}"? This permanently removes the project, its whole revision history and its exports. It cannot be undone.`)) return;
          await api.remove(open.id);
          let ps = await api.projects();
          if (!ps.length) { await api.create('Low Voltage Panel', emptyProject()); ps = await api.projects(); }
          setList(ps); await load(ps[0].id);
        })}>Delete</button>
        <button disabled={!!conflict} onClick={guard(async () => { const label = prompt('Name this revision, e.g. "Issued to customer"'); if (!label?.trim()) return; await storage.save(latest.current!, label.trim()); if (history) setHistory(await api.history(open.id)); })}>Save named revision</button>
        <button aria-pressed={!!history} onClick={guard(async () => setHistory(history ? null : await api.history(open.id)))}>History</button>
        <span className="note">Revision {rev}</span>
        <span className="spacer" />{account}
      </div>
      {wizard && <Wizard onCancel={() => setWizard(false)} onCreate={async (name, data) => { const { id } = await api.create(name, data); setList(await api.projects()); await load(id); setWizard(false); }} />}
      {conflict && <div className="banner" role="alert"><b>{conflict}</b><button onClick={guard(() => load(open.id))}>Load latest</button></div>}
      {error && <div className="banner" role="alert"><b>{error}</b><button onClick={() => setError('')}>Dismiss</button></div>}
      {history && (
        <div className="history"><table><thead><tr><th>Revision</th><th>Name</th><th>Saved</th><th /></tr></thead><tbody>
          {history.map((h) => <tr key={h.revision}><td>{h.revision}</td><td>{h.label ?? ''}</td><td>{new Date(h.at + (h.at.endsWith('Z') ? '' : 'Z')).toLocaleString()}</td>
            <td><button disabled={!!conflict || h.revision === rev} onClick={guard(async () => { const old = await api.revision(open.id, h.revision); await storage.save(parse(old.data), `Restored revision ${h.revision}`); await load(open.id); })}>Restore</button></td></tr>)}
        </tbody></table></div>
      )}
      <Tool key={`${open.id}:${open.nonce}`} initial={open.data} name={open.name} storage={storage} onChange={(p) => { latest.current = p; }} api={api} />
    </>
  );
}
