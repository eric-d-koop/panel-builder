import { useMemo, useRef, useState } from 'react';
import type { Api } from './api';
import { parseDxf, diffBlocks, LOW_CONFIDENCE, BLOCKS, type Block } from '@panel/core';

interface Term { key: string; name: string; group: string; x: number; y: number; confidence?: number }
interface Draft { name: string; partNumber: string; manufacturer: string; w: number; h: number; mount: 'din35' | 'panel' | 'field'; terminals: Term[]; conf: Record<string, number> }
type Mode = 'select' | 'place' | 'cal1' | 'cal2';

const LIB = 'panel-builder-blocks-v1';
const lib = (): Record<string, Block[]> => { try { return JSON.parse(localStorage.getItem(LIB) || '{}'); } catch { return {}; } };
const blank = (): Draft => ({ name: '', partNumber: '', manufacturer: '', w: 100, h: 60, mount: 'din35', terminals: [], conf: {} });
const num = (v: string) => (Number.isFinite(+v) ? +v : 0);

export function BlockEditor({ api }: { api?: Api }) {
  const [d, setD] = useState<Draft>(blank);
  const [img, setImg] = useState<{ url: string; w: number; h: number } | null>(null);
  const [mmPerPx, setMmPerPx] = useState(0.2);
  const [mode, setMode] = useState<Mode>('select');
  const [calPts, setCalPts] = useState<{ x: number; y: number }[]>([]);
  const [calDist, setCalDist] = useState('');
  const [msg, setMsg] = useState('');
  const [warn, setWarn] = useState<string[]>([]);
  const [gen, setGen] = useState({ count: 12, pitch: 7.42, x: 10, y: 5, axis: 'x', group: 'group1' });
  const svg = useRef<SVGSVGElement>(null);

  const pad = 20, W = Math.max(d.w, img ? img.w * mmPerPx : 0) + pad * 2, H = Math.max(d.h, img ? img.h * mmPerPx : 0) + pad * 2;
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const nextKey = () => 't' + (d.terminals.reduce((m, t) => Math.max(m, +t.key.replace(/\D/g, '') || 0), -1) + 1);
  const pt = (ev: React.MouseEvent) => { const s = svg.current!, p = s.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; const q = p.matrixTransform(s.getScreenCTM()!.inverse()); return { x: q.x - pad, y: q.y - pad }; };
  const r2 = (n: number) => Math.round(n * 100) / 100;

  const click = (ev: React.MouseEvent) => {
    const p = pt(ev);
    if (mode === 'place') { const k = nextKey(); set({ terminals: [...d.terminals, { key: k, name: 'Terminal ' + k.slice(1), group: 'group1', x: r2(p.x), y: r2(p.y) }] }); }
    else if (mode === 'cal1') { setCalPts([p]); setMode('cal2'); }
    else if (mode === 'cal2') { setCalPts((c) => [...c, p]); setMode('select'); setMsg('Type the real distance between the two points, then Apply scale.'); }
  };
  const applyScale = () => {
    const [a, b] = calPts, real = num(calDist); if (!a || !b || real <= 0) return;
    const drawn = Math.hypot(a.x - b.x, a.y - b.y); if (drawn === 0) return;
    const k = real / drawn; // current mm per drawn mm
    setMmPerPx((s) => r2(s * k * 1000) / 1000);
    setCalPts([]); setCalDist(''); setMsg(`Scale set: the underlay now measures ${real} mm between your points.`);
  };
  const upd = (i: number, p: Partial<Term>) => set({ terminals: d.terminals.map((t, j) => (j === i ? { ...t, ...p } : t)) });
  const generate = () => {
    const base = d.terminals.reduce((m, t) => Math.max(m, +t.key.replace(/\D/g, '') || 0), -1) + 1;
    const add = Array.from({ length: gen.count }, (_, i): Term => ({ key: 't' + (base + i), name: `${gen.group} ${i + 1}`, group: gen.group, x: r2(gen.x + (gen.axis === 'x' ? i * gen.pitch : 0)), y: r2(gen.y + (gen.axis === 'y' ? i * gen.pitch : 0)) }));
    set({ terminals: [...d.terminals, ...add] });
  };
  const onFile = async (f: File) => {
    if (/\.dxf$/i.test(f.name)) {
      const r = parseDxf(await f.text());
      setD({ ...blank(), name: r.name?.value ?? f.name, partNumber: r.partNumber?.value ?? '', w: r.dimensionsMm?.value.w ?? 100, h: r.dimensionsMm?.value.h ?? 60,
        terminals: r.terminals.map((t) => ({ key: t.key, name: t.name, group: 'group1', x: t.x, y: t.y, confidence: t.confidence })),
        conf: { name: r.name?.confidence ?? 1, partNumber: r.partNumber?.confidence ?? 1, size: r.dimensionsMm?.confidence ?? 1 } });
      setWarn(r.warnings); setMsg(`Imported ${f.name}. Review highlighted fields: nothing is saved until you approve.`);
    } else if (f.type.startsWith('image/')) {
      const url = URL.createObjectURL(f), im = new Image(); im.onload = () => { setImg({ url, w: im.naturalWidth, h: im.naturalHeight }); setMmPerPx(0.2); setMsg('Underlay loaded. Calibrate the scale: click two points, then type their real distance.'); }; im.src = url;
    } else setMsg('Use a DXF or an image. (PDF import runs on the server.)');
  };

  const existing = lib()[slug(d)];
  const asBlock = (): Block => ({ id: slug(d), name: d.name, manufacturer: d.manufacturer, partNumber: d.partNumber, category: 'controller', dimensionsMm: { w: d.w, h: d.h }, mount: { type: d.mount }, terminals: d.terminals.map(({ key, name, group, x, y }) => ({ key, name, group, x, y })) } as Block);
  const diff = useMemo(() => { const prev = existing?.[existing.length - 1]; return prev ? diffBlocks(prev, asBlock()) : null; }, [d, existing]);
  const save = () => {
    if (!d.name.trim()) { setMsg('Give the block a name first.'); return; }
    const L = lib(), s = slug(d); L[s] = [...(L[s] ?? []), asBlock()]; localStorage.setItem(LIB, JSON.stringify(L));
    const local = L[s].length;
    if (!api) { setMsg(`Saved ${d.name} as version ${local}. Existing projects keep their pinned version.`); return; }
    api.saveBlock(asBlock()).then((r) => setMsg(`Saved ${d.name} to the team library as version ${r.version}. Existing projects keep their pinned version.`))
      .catch((e) => setMsg(`Saved in this browser only: ${(e as Error).message}`));
  };
  const low = (k: string) => (d.conf[k] ?? 1) < LOW_CONFIDENCE ? 'low' : '';

  return (
    <main className="work">
      <div className="stage">
        <div className="zoom">
          {(['select', 'place', 'cal1'] as Mode[]).map((m) => <button key={m} aria-pressed={mode === m || (m === 'cal1' && mode === 'cal2')} onClick={() => { setMode(m); setCalPts([]); }}>{({ select: 'Select', place: 'Place terminal', cal1: 'Calibrate' } as Record<string, string>)[m]}</button>)}
        </div>
        <div className="scroll"><svg ref={svg} className="paper" viewBox={`0 0 ${W} ${H}`} width={Math.min(900, W * 5)} style={{ cursor: mode === 'select' ? 'default' : 'crosshair' }} onClick={click} aria-label="Block canvas">
          <g transform={`translate(${pad} ${pad})`}>
            {img && <image href={img.url} x={0} y={0} width={img.w * mmPerPx} height={img.h * mmPerPx} opacity=".6" />}
            <rect data-testid="outline" x={0} y={0} width={d.w} height={d.h} fill="none" stroke="#2b2f33" strokeWidth={.5} />
            {d.terminals.map((t) => <circle key={t.key} data-term={t.key} cx={t.x} cy={t.y} r={1.2} fill={(t.confidence ?? 1) < LOW_CONFIDENCE ? '#f2c80f' : '#15181b'} stroke="#8a3409" strokeWidth={.25}><title>{t.name}</title></circle>)}
            {calPts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={1} fill="#f26a1b" />)}
            {calPts.length === 2 && <line x1={calPts[0].x} y1={calPts[0].y} x2={calPts[1].x} y2={calPts[1].y} stroke="#f26a1b" strokeWidth={.4} />}
          </g></svg></div>
      </div>
      <aside className="side">
        <section>
          <h2>Block</h2><p className="hint">{msg || 'Upload a DXF to draft a block, or an image to trace over. Nothing enters the library until you save.'}</p>
          {warn.map((w, i) => <p key={i} className="hint warn">⚠ {w}</p>)}
          <label htmlFor="file">Source file (DXF or image)</label><input id="file" type="file" accept=".dxf,image/*" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          <label htmlFor="bn">Name</label><input id="bn" className={low('name')} value={d.name} onChange={(e) => set({ name: e.target.value })} />
          <label htmlFor="bp">Part number</label><input id="bp" className={low('partNumber')} value={d.partNumber} onChange={(e) => set({ partNumber: e.target.value })} />
          <label htmlFor="bm">Manufacturer</label><input id="bm" value={d.manufacturer} onChange={(e) => set({ manufacturer: e.target.value })} />
          <div className="two"><div><label htmlFor="bw">Width (mm)</label><input id="bw" className={low('size')} type="number" value={d.w} onChange={(e) => set({ w: num(e.target.value) })} /></div>
            <div><label htmlFor="bh">Height (mm)</label><input id="bh" className={low('size')} type="number" value={d.h} onChange={(e) => set({ h: num(e.target.value) })} /></div></div>
          <label htmlFor="mt">Mount type</label>
          <select id="mt" value={d.mount} onChange={(e) => set({ mount: e.target.value as Draft['mount'] })}><option value="din35">DIN 35 rail</option><option value="panel">Panel</option><option value="field">Field</option></select>
        </section>
        {calPts.length === 2 && <section><h2>Calibrate</h2><label htmlFor="cd">Real distance between the two points (mm)</label>
          <input id="cd" type="number" value={calDist} onChange={(e) => setCalDist(e.target.value)} /><div className="btns"><button className="pri" onClick={applyScale}>Apply scale</button></div></section>}
        <section><h2>Terminals ({d.terminals.length})</h2>
          <p className="hint">Add a row along an edge with a pitch.</p>
          <div className="two"><div><label htmlFor="gc">Count</label><input id="gc" type="number" value={gen.count} onChange={(e) => setGen({ ...gen, count: num(e.target.value) })} /></div>
            <div><label htmlFor="gp">Pitch (mm)</label><input id="gp" type="number" step=".01" value={gen.pitch} onChange={(e) => setGen({ ...gen, pitch: num(e.target.value) })} /></div>
            <div><label htmlFor="gx">Start x</label><input id="gx" type="number" value={gen.x} onChange={(e) => setGen({ ...gen, x: num(e.target.value) })} /></div>
            <div><label htmlFor="gy">Start y</label><input id="gy" type="number" value={gen.y} onChange={(e) => setGen({ ...gen, y: num(e.target.value) })} /></div></div>
          <label htmlFor="gg">Group</label><input id="gg" value={gen.group} onChange={(e) => setGen({ ...gen, group: e.target.value })} />
          <div className="btns"><button onClick={generate}>Add row</button><button className="danger" onClick={() => set({ terminals: [] })}>Clear</button></div>
          <table><thead><tr><th>Key</th><th>Name</th><th>Group</th><th>x</th><th>y</th><th /></tr></thead><tbody>
            {d.terminals.map((t, i) => <tr key={t.key} className={(t.confidence ?? 1) < LOW_CONFIDENCE ? 'low' : ''}>
              <td>{t.key}</td><td><input aria-label={`${t.key} name`} value={t.name} onChange={(e) => upd(i, { name: e.target.value })} /></td>
              <td><input aria-label={`${t.key} group`} value={t.group} onChange={(e) => upd(i, { group: e.target.value })} /></td>
              <td><input aria-label={`${t.key} x`} type="number" value={t.x} onChange={(e) => upd(i, { x: num(e.target.value) })} /></td>
              <td><input aria-label={`${t.key} y`} type="number" value={t.y} onChange={(e) => upd(i, { y: num(e.target.value) })} /></td>
              <td><button aria-label={`Remove ${t.key}`} onClick={() => set({ terminals: d.terminals.filter((_, j) => j !== i) })}>×</button></td></tr>)}
          </tbody></table></section>
        <section><h2>Save</h2>
          {diff ? <p className="hint">Changes vs version {existing!.length}: +{diff.added.length} added, −{diff.removed.length} removed, {diff.renamed.length} renamed, {diff.moved.length} moved.{diff.removed.length ? ' Removed terminals will orphan any wires on them; they are listed, never re-mapped.' : ''}</p> : <p className="hint">New block.</p>}
          <div className="btns"><button className="pri" onClick={save}>Save as new version</button>
            <button onClick={() => setD({ ...blank(), name: BLOCKS[0].name, partNumber: BLOCKS[0].partNumber ?? '', manufacturer: BLOCKS[0].manufacturer ?? '', w: BLOCKS[0].dimensionsMm!.w, h: BLOCKS[0].dimensionsMm!.h, terminals: BLOCKS[0].terminals.map((t) => ({ key: t.key, name: t.name, group: t.group ?? '', x: t.x, y: t.y })) })}>Start from Door Hub</button></div>
        </section>
      </aside>
    </main>
  );
}
const slug = (d: { partNumber: string; name: string }) => (d.partNumber || d.name || 'new').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
