import { useEffect, useMemo, useRef, useState } from 'react';
import {
  drawPanel, terms, termText, wireColor, colorHex, isCord, isNet, autoColor, alignEps, computeBom, bomCsv, buildDxf, fileBase, validate, DEFAULT_DOOR_AMPS,
  MANUAL, panelGeo, ringNote, railSlot, underHubs, setDoorOptions, HUB_H, addDoor, removeEndpoint, hubOfDoor, hubIds, hubName, powerLength, powerOf, layoutPower, orphanedByPower, powerTerminals, type PowerConfig, type PowerItem, EP_W, OUT_W, epH, epLeft, COL_R, wirePath, type Project, type Endpoint,
} from '@panel/core';
import { persist, clone } from './store';
import type { Api } from './api';
import { exportAll } from './exportPng';
import { PowerPanel } from './PowerPanel';

type Sel = { type: 'term' | 'wire' | 'ep'; id: string } | null;
type Drag = { kind: 'dev' | 'ep'; id: string; sx: number; sy: number; orig: number; ox: number; oy: number; moved: boolean };

/** Where the panel editor saves: this browser, or a server project. Resolves to the status text. */
export interface Storage { save(p: Project, label?: string): Promise<string> }
export const browserStorage: Storage = { save: async (p) => { persist(p); return 'Saved in this browser'; } };
interface ToolProps { initial: Project; /** project name, used to name downloads */ name?: string; storage: Storage; onChange?: (p: Project) => void; api?: Api }

export function Tool(props: ToolProps) {
  // The block editor (BlockEditor.tsx) is deliberately left out of rev 1.
  return <PanelEditor {...props} />;
}

function PanelEditor({ initial, name, storage, onChange }: ToolProps) {
  const base = fileBase(name);
  const [P, setP] = useState<Project>(initial);
  const [hist, setHist] = useState<Project[]>([]);
  const [future, setFuture] = useState<Project[]>([]);
  const [sel, setSel] = useState<Sel>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1.6);
  const [status, setStatus] = useState('Loaded');
  const [busy, setBusy] = useState('');
  const [configPower, setConfigPower] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const Pref = useRef(P); Pref.current = P;

  const geo = panelGeo(P), VB = geo.vb, RAIL = geo.rail;
  const T = useMemo(() => terms(P), [P]);
  const issues = useMemo(() => validate(P, T), [P, T]);
  const inner = useMemo(() => drawPanel(P, { sel, pending, interactive: true }), [P, sel, pending]);

  /* autosave (debounced). Opening a project is not a change, so it must not create a revision. */
  const savedJson = useRef(JSON.stringify(initial));
  const dirty = useRef(false);
  useEffect(() => {
    onChange?.(P);
    const json = JSON.stringify(P);
    if (json === savedJson.current) return;
    dirty.current = true; setStatus('Saving…');
    const t = setTimeout(() => {
      storage.save(P).then((msg) => { savedJson.current = json; if (JSON.stringify(Pref.current) === json) { dirty.current = false; setStatus(msg); } })
        .catch((e) => setStatus('Not saved: ' + (e as Error).message));
    }, 800);
    return () => clearTimeout(t);
  }, [P]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const snap = () => { setHist((h) => [...h.slice(-59), clone(Pref.current)]); setFuture([]); };
  const mutate = (fn: (p: Project) => void, record = true) => { if (record) snap(); const n = clone(Pref.current); fn(n); setP(n); };
  const undo = () => setHist((h) => { const prev = h[h.length - 1]; if (!prev) return h; setFuture((f) => [clone(Pref.current), ...f]); setP(prev); setSel(null); setPending(null); return h.slice(0, -1); });
  const redo = () => setFuture((f) => { const nx = f[0]; if (!nx) return f; setHist((h) => [...h, clone(Pref.current)]); setP(nx); return f.slice(1); });

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setPending(null); setSel(null); }
      const typing = /INPUT|TEXTAREA/.test((document.activeElement?.tagName) || '');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); redo(); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && sel?.type === 'wire') { mutate((p) => { p.wires = p.wires.filter((w) => w.id !== sel.id); }); setSel(null); }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });

  const pt = (ev: { clientX: number; clientY: number }) => { const s = svgRef.current!, p = s.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; return p.matrixTransform(s.getScreenCTM()!.inverse()); };

  const onDown = (ev: React.PointerEvent) => {
    const el = ev.target as Element;
    const t = el.closest('[data-t]') as HTMLElement | null, w = el.closest('[data-w]') as HTMLElement | null,
      dv = el.closest('[data-dev]') as HTMLElement | null, ep = el.closest('[data-ep]') as HTMLElement | null;
    if (t) {
      const id = t.dataset.t!;
      if (pending && pending !== id) {
        const n = P.n;
        mutate((p) => { p.wires.push({ id: 'w' + p.n, a: pending, b: id, color: autoColor(p, pending, id) }); p.n++; });
        setPending(null); setSel({ type: 'wire', id: 'w' + n });
      } else if (pending === id) { setPending(null); setSel(null); } else { setPending(id); setSel({ type: 'term', id }); }
      return;
    }
    if (w) { setPending(null); setSel({ type: 'wire', id: w.dataset.w! }); return; }
    const p0 = pt(ev);
    if (dv) { drag.current = { kind: 'dev', id: dv.dataset.dev!, sx: p0.x, sy: p0.y, orig: P.pos[dv.dataset.dev!], ox: 0, oy: 0, moved: false }; (ev.currentTarget as Element).setPointerCapture(ev.pointerId); return; }
    if (ep) { const e = P.eps.find((x) => x.id === ep.dataset.ep)!; drag.current = { kind: 'ep', id: e.id, sx: p0.x, sy: p0.y, orig: 0, ox: e.x, oy: e.y, moved: false }; (ev.currentTarget as Element).setPointerCapture(ev.pointerId); return; }
    setPending(null); setSel(null);
  };
  const onMove = (ev: React.PointerEvent) => {
    const p = pt(ev), d = drag.current;
    if (d) {
      const dx = p.x - d.sx, dy = p.y - d.sy;
      if (!d.moved && Math.hypot(dx, dy) < 1.5) return;
      if (!d.moved) { snap(); d.moved = true; }
      const n = clone(Pref.current);
      if (d.kind === 'dev') {
        const len = d.id === 'pwr' ? powerLength(n) : HUB_H;
        // slides along the rail only, and never onto another device
        n.pos[d.id] = railSlot(n, d.id, Math.round((d.orig + dy) * 2) / 2, len) ?? n.pos[d.id];
      } else {
        const e = n.eps.find((x) => x.id === d.id)!;
        e.x = Math.round(Math.min(VB.x + VB.w - (e.type === 'outlet' ? OUT_W : EP_W) - 2, Math.max(VB.x, d.ox + dx)));
        e.y = Math.round(Math.min(VB.y + VB.h - epH(e) - (e.type === 'outlet' ? 22 : 12), Math.max(VB.y, d.oy + dy)));
      }
      setP(n); return;
    }
    if (pending) { const A = T[pending], pe = svgRef.current?.querySelector('#pend'); if (A && pe) pe.setAttribute('d', wirePath(A, p)); }
  };
  const onUp = () => {
    const d = drag.current; drag.current = null; if (!d) return;
    if (d.moved && d.kind === 'ep') { const n = clone(Pref.current); alignEps(n, n.eps.find((x) => x.id === d.id)); setP(n); }
    else if (!d.moved && d.kind === 'ep') { setPending(null); setSel({ type: 'ep', id: d.id }); }
    else if (!d.moved) { setPending(null); setSel(null); }
  };

  const fit = () => setZoom((scrollRef.current?.clientWidth ?? 800) / VB.w);
  useEffect(() => { fit(); }, []);

  const addDoorWithHub = () => {
    const n = clone(P), id = addDoor(n);
    if (!id) { alert(geo.size === '28' ? 'A 28 inch panel takes at most 2 doors.' : 'There is no room on the DIN rail for another Door Hub.'); return; }
    snap(); setP(n); setPending(null); setConfigPower(false); setSel({ type: 'ep', id });
  };
  const addNet = () => {
    const id = 'ep' + P.n;
    const y = Math.min(VB.y + VB.h - 70, P.eps.filter((e) => e.type !== 'outlet' && !epLeft(e)).reduce((m, e) => Math.max(m, e.y + epH(e)), 100) + 14);
    mutate((p) => { const e: Endpoint = { id, type: 'net', name: 'Switch, port', x: COL_R, y }; p.eps.push(e); p.n++; alignEps(p); });
    setConfigPower(false); setSel({ type: 'ep', id });
  };
  const remove = (e: Endpoint) => {
    const hub = e.type === 'door' ? hubOfDoor(P, e) : null;
    const wires = P.wires.filter((w) => [w.a, w.b].some((r) => [e.id, hub].includes(r.split(':')[0]))).length;
    if ((hub || wires) && !confirm(`Remove ${e.name}${hub ? ` and ${hubName(hub)}` : ''}${wires ? `, and ${wires} wire(s)` : ''}?`)) return;
    mutate((p) => removeEndpoint(p, e.id)); setSel(null);
  };
  const csv = () => {
    const q = (v: unknown) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const rows = P.wires.filter((w) => T[w.a] && T[w.b]).map((w) => [T[w.a].devName, T[w.a].name, P.labels[w.a], T[w.b].devName, T[w.b].name, P.labels[w.b], wireColor(P, w, T)].map(q).join(','));
    return [['From device', 'From terminal', 'From label', 'To device', 'To terminal', 'To label', 'Colour'].map(q).join(','), ...rows].join('\n');
  };
  const save = (name: string, text: string, type: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); };
  const run = async (kind: 'png' | 'svg') => { setBusy('Rendering…'); try { await exportAll(P, kind, setBusy, name); } catch (e) { setBusy('Export failed: ' + (e as Error).message); setTimeout(() => setBusy(''), 4000); return; } setBusy(''); };

  /** Apply a power-assembly edit. Wires on removed terminals are listed first and only dropped if confirmed. */
  const applyPower = (next: PowerConfig) => {
    const length = layoutPower(next).length;
    // a newly added assembly goes right under the hubs; an existing one stays where it is
    const wanted = layoutPower(powerOf(P)).length ? P.pos.pwr : underHubs(P) ?? P.pos.pwr;
    const slot = length ? railSlot(P, 'pwr', wanted, length) : P.pos.pwr;
    if (slot === null) { alert('That does not fit on the rail without overlapping a Door Hub.'); return; }
    const orphans = orphanedByPower(P.wires, next);
    if (orphans.length) {
      const list = P.wires.filter((w) => orphans.includes(w.id)).map((w) => `• ${T[w.a] && termText(T[w.a], ' ')} → ${T[w.b] && termText(T[w.b], ' ')}`).join('\n');
      if (!confirm(`This removes terminals that have ${orphans.length} wire(s):\n${list}\n\nDelete those wires too?`)) return;
    }
    const keep = new Set(powerTerminals(next).map((t) => 'pwr:' + t.key));
    mutate((p) => {
      p.power = next;
      p.wires = p.wires.filter((w) => !orphans.includes(w.id));
      for (const k of Object.keys(p.labels)) if (k.startsWith('pwr:') && !keep.has(k)) delete p.labels[k];
      p.pos.pwr = slot;
    });
    setSel(null); setPending(null);
  };
  const renamePart = (id: string, patch: Partial<PowerItem>) => mutate((p) => { const cfg = powerOf(p); p.power = { ...cfg, items: cfg.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }; });

  /** Re-wires the doors for the new option. Hand-made wires that would be lost are listed first. */
  const doorOption = (id: string, o: { continuous?: boolean; triggerPower?: boolean }) => {
    const n = clone(P), lost = setDoorOptions(n, id, o);
    if (lost.length && !confirm(`Re-wiring removes ${lost.length} wire(s) you added:\n${lost.map((w) => `• ${T[w.a] && termText(T[w.a], ' ')} → ${T[w.b] && termText(T[w.b], ' ')}`).join('\n')}\n\nContinue?`)) return;
    snap(); setP(n); setPending(null);
  };

  const selWire = sel?.type === 'wire' ? P.wires.find((w) => w.id === sel.id) : null;
  const selEp = sel?.type === 'ep' ? P.eps.find((e) => e.id === sel.id) : null;
  const selTerm = sel?.type === 'term' ? T[sel.id] : null;
  const label = (id: string) => (P.labels[id] ? <small>{P.labels[id]}</small> : null);

  return (
    <>
      <header className="top">
        <div><h1>Low Voltage Panel — wiring</h1><p>On-Q {geo.bom.enclosure[0]} · {hubIds(P).length}× UniFi Door Hub · true scale, millimetres</p><p className="required">{ringNote(P)}</p></div>
        <div className="acts">
          <span id="status" role="status">{busy || status}</span>
          <button className="pri" aria-pressed={P.tidy !== false} onClick={() => mutate((p) => { p.tidy = p.tidy === false; })}>{P.tidy !== false ? 'Show direct lines' : 'Clean up wiring'}</button>
          <button onClick={undo} disabled={!hist.length}>Undo</button><button onClick={redo} disabled={!future.length}>Redo</button>
          <button aria-pressed={configPower} onClick={() => { setConfigPower(!configPower); setSel(null); setPending(null); }}>Power supply</button>
          <button onClick={addDoorWithHub}>Add door</button><button onClick={addNet}>Add network endpoint</button>
          <button onClick={() => run('png')} disabled={!!busy}>Export PNGs</button><button onClick={() => run('svg')} disabled={!!busy}>Export SVGs</button>
          <button onClick={() => save(`${base}.dxf`, buildDxf(P, new Date().toISOString().slice(0, 10)), 'application/dxf')}>Export DXF</button>
          <button onClick={() => save(`${base}-bom.csv`, bomCsv(computeBom(P)), 'text/csv')}>BOM CSV</button>
        </div>
      </header>
      <main className="work">
        <div className="stage">
          <div className="zoom"><button aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(.3, z / 1.25))}>−</button><button aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(6, z * 1.25))}>+</button><button onClick={fit}>Fit</button></div>
          <div className="scroll" ref={scrollRef}>
            <svg ref={svgRef} className="paper" role="img" aria-label="Panel layout with wiring" xmlns="http://www.w3.org/2000/svg"
              viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`} width={VB.w * zoom} height={VB.h * zoom}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} dangerouslySetInnerHTML={{ __html: inner }} />
          </div>
        </div>
        <aside className="side">
          {configPower && <PowerPanel P={P} apply={applyPower} rename={renamePart} done={() => setConfigPower(false)} />}
          <section aria-live="polite" hidden={configPower && !sel}>
            {selWire ? (<>
              <h2>Wire</h2>
              <div className="who">{T[selWire.a] && termText(T[selWire.a])}{label(selWire.a)}</div>
              <div className="who">→ {T[selWire.b] && termText(T[selWire.b])}{label(selWire.b)}</div>
              {isCord(P, selWire, T) || isNet(P, selWire, T)
                ? <p className="hint"><span className="chip" style={{ background: colorHex(wireColor(P, selWire, T)) }} />{isCord(P, selWire, T) ? 'AC power' : 'Network'} wires are always {wireColor(P, selWire, T).toLowerCase()}.</p>
                : (<><label>Colour</label><div className="sw">{MANUAL.map((c) => <button key={c} aria-label={c} aria-pressed={wireColor(P, selWire, T) === c} style={{ background: colorHex(c) }} onClick={() => mutate((p) => { p.wires.find((w) => w.id === selWire.id)!.color = c; })} />)}</div></>)}
              <div className="btns"><button className="danger" onClick={() => { mutate((p) => { p.wires = p.wires.filter((w) => w.id !== selWire.id); }); setSel(null); }}>Delete wire</button><button onClick={() => setSel(null)}>Done</button></div>
            </>) : selTerm ? (<>
              <h2>{pending ? 'Pick the other end' : 'Terminal'}</h2>
              <div className="who">{selTerm.devName}<small>{selTerm.name}</small></div>
              <label htmlFor="tl">Endpoint label</label>
              <input id="tl" value={P.labels[selTerm.id] || ''} placeholder="e.g. Maglock +, Strike, REX" autoComplete="off"
                onChange={(e) => mutate((p) => { if (e.target.value.trim()) p.labels[selTerm.id] = e.target.value; else delete p.labels[selTerm.id]; }, false)} />
              <p className="hint">{pending ? 'Click another terminal to run a wire. Esc cancels.' : ''}</p>
              <div className="btns"><button onClick={() => { setPending(null); setSel(null); }}>{pending ? 'Cancel' : 'Done'}</button></div>
            </>) : selEp ? (<>
              <h2>{selEp.type === 'door' ? 'Door' : selEp.type === 'outlet' ? 'Outlet' : 'Network endpoint'}</h2>
              <label htmlFor="en">{selEp.type === 'door' ? 'Door name' : selEp.type === 'outlet' ? 'Outlet name' : 'Switch and port'}</label>
              <input id="en" value={selEp.name} autoComplete="off" onChange={(e) => mutate((p) => { p.eps.find((x) => x.id === selEp.id)!.name = e.target.value; }, false)} />
              {selEp.type === 'door' && ([['Needs continuous power', 'continuous', 'No removes Power + and Power −.'], ['Trigger needs power', 'triggerPower', 'No wires the trigger straight to the hub LOCK NO / COM.']] as const).map(([title, key, note]) => (
                <div key={key} role="group" aria-label={title}><label>{title}</label>
                  <div className="choices">{([['Yes', true], ['No', false]] as const).map(([text, on]) => <button type="button" key={text} aria-pressed={(selEp[key] !== false) === on} onClick={() => { if ((selEp[key] !== false) !== on) doorOption(selEp.id, { [key]: on }); }}>{text}</button>)}</div>
                  <p className="note">{note} The terminal strip is resized to match.</p></div>))}
              {selEp.type === 'door' && (<><label htmlFor="ea">Door load (amps)</label>
                <input id="ea" type="number" min="0" step="0.05" value={selEp.loadAmps ?? DEFAULT_DOOR_AMPS} onChange={(e) => mutate((p) => { p.eps.find((x) => x.id === selEp.id)!.loadAmps = Math.max(0, +e.target.value || 0); }, false)} />
                <p className="note">Default {DEFAULT_DOOR_AMPS} A. Used for the fuse (2 A), UPS (5 A) and relay (1 A) checks.</p></>)}
              <p className="hint">Drag the box to move it. Click its terminals to wire them.</p>
              <div className="btns"><button className="danger" onClick={() => remove(selEp)}>Remove</button><button onClick={() => setSel(null)}>Done</button></div>
            </>) : (<>
              <h2>Connect terminals</h2>
              <p className="hint">Click a terminal dot, then a second one to run a wire. Click a wire to recolour or delete it. AC is always black and network always purple; other wires use black, red, brown, blue, green or white.</p>
              <p className="hint">Drag a hub or the power assembly to slide it along the DIN rail. Drag a door or network box to move it. Ctrl/Cmd-Z undoes.</p>
            </>)}
          </section>
          <section aria-live="polite">
            <h2>Checks</h2>
            {issues.length === 0 ? <p className="note">No problems found.</p> : <p className="note">{issues.length} warning{issues.length === 1 ? '' : 's'}. These do not block exports.</p>}
            <ul className="issues">{issues.map((i) => (
              <li key={i.id}><button onClick={() => { setPending(null); setSel(i.wire ? { type: 'wire', id: i.wire } : { type: 'term', id: i.term! }); }}>
                <b>{i.message}</b>{i.hint ? <small>{i.hint}</small> : null}</button></li>))}</ul>
          </section>
          <section>
            <h2>Wire list</h2><p className="note">{P.wires.length} wire{P.wires.length === 1 ? '' : 's'}</p>
            <table><thead><tr><th>From</th><th>To</th></tr></thead><tbody>
              {P.wires.filter((w) => T[w.a] && T[w.b]).map((w) => (
                <tr key={w.id} className={sel?.type === 'wire' && sel.id === w.id ? 'on' : ''} onClick={() => { setPending(null); setSel({ type: 'wire', id: w.id }); }}>
                  <td><span className="chip" style={{ background: colorHex(wireColor(P, w, T)) }} />{T[w.a].devName}<br /><b>{T[w.a].name}</b>{label(w.a)}</td>
                  <td>{T[w.b].devName}<br /><b>{T[w.b].name}</b>{label(w.b)}</td>
                </tr>))}
            </tbody></table>
            <div className="btns"><button onClick={() => navigator.clipboard.writeText(csv())}>Copy CSV</button><button onClick={() => save(`${base}-wire-list.csv`, csv(), 'text/csv')}>Download CSV</button></div>
          </section>
        </aside>
      </main>
    </>
  );
}
