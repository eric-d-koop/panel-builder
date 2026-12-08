import { useState } from 'react';
import { CATALOG, powerOf, layoutPower, standardPower, emptyPower, addItem, removeItem, moveItem, setBridge, canAdd, canBridge, isStrip, panelGeo, bridgeRun, MAX_BRIDGE, type PowerConfig, type PowerItem, type Project } from '@panel/core';

const KIND_NAMES = { psu: 'Power supply', terminal: 'Terminal block', fuse: 'Fuse terminal', bracket: 'End bracket', cover: 'End cover' } as const;

export function PowerPanel({ P, apply, rename, done }: { P: Project; apply: (next: PowerConfig) => void; rename: (id: string, patch: Partial<PowerItem>) => void; done: () => void }) {
  const cfg = powerOf(P), { placed, length } = layoutPower(cfg), RAIL = panelGeo(P).rail;
  const [c, setC] = useState({ kind: 'psu' as keyof typeof KIND_NAMES, manufacturer: '', pn: '', desc: '', width: 60 });
  const [open, setOpen] = useState(false);
  const bridgeAt = (id: string) => cfg.bridges.find((b) => b.a === id);

  return (
    <section aria-label="Power supply configurator">
      <h2>Power supply</h2>
      <p className="hint">Parts are listed top to bottom along the DIN rail. {placed.length ? `Length ${length.toFixed(1)} mm of ${RAIL.h} mm rail.` : 'Nothing on the rail yet.'}</p>
      <div className="btns">
        <button onClick={() => apply(standardPower())}>Standard UPS kit</button>
        <button className="danger" disabled={!placed.length} onClick={() => apply(emptyPower())}>Clear</button>
        <button onClick={done}>Done</button>
      </div>
      <label>Add a part</label>
      <div className="adds">{Object.entries(CATALOG).map(([id, p]) => <button key={id} disabled={!canAdd(cfg, id)} title={`${p.manufacturer} ${p.pn}`} onClick={() => apply(addItem(cfg, id))}>+ {p.name}</button>)}
        <button aria-expanded={open} onClick={() => setOpen(!open)}>+ Custom part…</button></div>
      {open && (
        <fieldset>
          <legend>Custom part</legend>
          <label htmlFor="ck">Type</label>
          <select id="ck" value={c.kind} onChange={(e) => setC({ ...c, kind: e.target.value as typeof c.kind })}>{Object.entries(KIND_NAMES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
          <label htmlFor="cm">Manufacturer</label><input id="cm" value={c.manufacturer} onChange={(e) => setC({ ...c, manufacturer: e.target.value })} />
          <label htmlFor="cp">Part number</label><input id="cp" value={c.pn} onChange={(e) => setC({ ...c, pn: e.target.value })} />
          <label htmlFor="cdsc">Description</label><input id="cdsc" value={c.desc} onChange={(e) => setC({ ...c, desc: e.target.value })} />
          <label htmlFor="cw">Width along the rail (mm)</label><input id="cw" type="number" min="1" max="300" step="0.1" value={c.width} onChange={(e) => setC({ ...c, width: +e.target.value })} />
          {c.kind === 'psu' && <p className="note">A custom supply gets one AC input, two + outputs and two − outputs.</p>}
          <div className="btns"><button className="pri" disabled={!c.pn.trim() || !(c.width > 0 && c.width <= 300)} onClick={() => { apply(addItem(cfg, 'custom', { ...c, manufacturer: c.manufacturer.trim(), pn: c.pn.trim(), desc: c.desc.trim() || c.pn.trim() })); setOpen(false); }}>Add to rail</button></div>
        </fieldset>
      )}
      <ol className="parts">{placed.map((q, i) => {
        const name = q.part.name, who = `${name}${q.no ? ` ${q.no}` : ''}`;
        const mine = bridgeAt(q.item.id), others = { ...cfg, bridges: cfg.bridges.filter((b) => b !== mine) };
        // terminals this one can be jumpered through to (2 to 4 positions)
        const ends = placed.slice(i + 1, i + MAX_BRIDGE).filter((e) => canBridge(others, q.item.id, e.item.id));
        const value = mine ? `${mine.part}:${mine.b}` : '';
        const covered = !mine && cfg.bridges.some((b) => bridgeRun(cfg, b).some((it) => it.id === q.item.id));
        return (
          <li key={q.item.id}>
            <div className="part"><span>{q.no ? <b>{q.no} · </b> : null}{name}<small>{q.part.pn}</small></span>
              <button aria-label={`Move ${who} up`} disabled={i === 0} onClick={() => apply(moveItem(cfg, q.item.id, -1))}>↑</button>
              <button aria-label={`Move ${who} down`} disabled={i === placed.length - 1} onClick={() => apply(moveItem(cfg, q.item.id, 1))}>↓</button>
              <button aria-label={`Remove ${who}`} className="danger" onClick={() => apply(removeItem(cfg, q.item.id))}>×</button></div>
            {isStrip(q.part.kind) && (
              <div className="partopts">
                <input aria-label={`Label for terminal ${q.no}`} value={q.item.label ?? q.label} maxLength={6} onChange={(e) => rename(q.item.id, { label: e.target.value })} />
                {q.part.kind === 'fuse' && <label className="check"><input type="checkbox" checked={q.item.fuse !== false} onChange={(e) => rename(q.item.id, { fuse: e.target.checked })} /> 2 A fuse</label>}
                {covered && <span className="note">jumpered from above</span>}
                {!covered && ends.length > 0 && <select aria-label={`Jumper from terminal ${q.no}`} value={value} onChange={(e) => { const [color, to] = e.target.value.split(':'); apply(setBridge(cfg, q.item.id, to ?? mine!.b, (color || null) as 'red' | 'gray' | null)); }}>
                  <option value="">No jumper</option>
                  {(['red', 'gray'] as const).flatMap((color) => ends.map((e) => <option key={color + e.item.id} value={`${color}:${e.item.id}`}>{color === 'red' ? 'Red' : 'Grey'} jumper to {e.no}</option>))}
                </select>}
              </div>
            )}
          </li>
        );
      })}</ol>
    </section>
  );
}
