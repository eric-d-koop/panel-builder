import { useEffect, useState } from 'react';
import { emptyProject, wizardProject, panelGeo, type PanelSize, type Project } from '@panel/core';

export function Wizard({ onCreate, onCancel }: { onCreate: (name: string, data: Project) => Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [size, setSize] = useState<PanelSize>('42');
  const [doors, setDoors] = useState(2);
  const [names, setNames] = useState<string[]>([]);
  const [continuous, setContinuous] = useState<boolean[]>([]);
  const [triggerPower, setTriggerPower] = useState<boolean[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const max = panelGeo({ size }).maxDoors, count = Math.min(doors, max);

  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  const create = (data: () => Project) => async () => {
    setBusy(true); setError('');
    try { await onCreate(name.trim() || 'Low Voltage Panel', data()); } catch (e) { setError((e as Error).message); setBusy(false); }
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="wz">
      <form onSubmit={(e) => { e.preventDefault(); void create(() => wizardProject({ size, doors: count, names, continuous, triggerPower }))(); }}>
        <h2 id="wz">New panel</h2>
        <label htmlFor="wn">Project name</label><input id="wn" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Low Voltage Panel" maxLength={120} />
        <label>Panel size</label>
        <div className="choices">{(['28', '42'] as PanelSize[]).map((s) => <button type="button" key={s} aria-pressed={size === s} onClick={() => setSize(s)}>{s} inch</button>)}</div>
        <label>Doors</label>
        <div className="choices">{[1, 2, 3, 4].map((n) => <button type="button" key={n} aria-label={`${n} door${n > 1 ? 's' : ''}`} aria-pressed={count === n} disabled={n > max} onClick={() => setDoors(n)}>{n}</button>)}</div>
        {max < 4 && <p className="note">A {size} inch panel takes at most {max} doors.</p>}
        {Array.from({ length: count }, (_, i) => (
          <div key={i}><label htmlFor={`d${i}`}>Door {i + 1} name</label>
            <input id={`d${i}`} value={names[i] ?? ''} placeholder={`Door ${i + 1}`} maxLength={60} onChange={(e) => { const n = [...names]; n[i] = e.target.value; setNames(n); }} />
            <label className="check"><input type="checkbox" checked={continuous[i] !== false} onChange={(e) => { const n = [...continuous]; n[i] = e.target.checked; setContinuous(n); }} /> Door {i + 1} needs continuous power</label>
            <label className="check"><input type="checkbox" checked={triggerPower[i] !== false} onChange={(e) => { const n = [...triggerPower]; n[i] = e.target.checked; setTriggerPower(n); }} /> Door {i + 1} trigger needs power</label></div>
        ))}
        {error && <p className="hint warn" role="alert">{error}</p>}
        <div className="btns">
          <button type="submit" className="pri" disabled={busy}>Build panel</button>
          <button type="button" disabled={busy} onClick={create(() => emptyProject(size))}>Start empty</button>
          <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
