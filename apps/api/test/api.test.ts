import { describe, it, expect, beforeAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { createApp } from '../src/app';

const ref = JSON.parse(readFileSync('data/reference-project.json', 'utf8'));
let app: ReturnType<typeof createApp>;
const call = (method: string, path: string, body?: unknown, org = 'org_a') =>
  app.request(path, { method, headers: { 'x-org-id': org, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });

beforeAll(async () => {
  const pg = new PGlite();
  const dir = 'packages/db/migrations';
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) for (const stmt of readFileSync(`${dir}/${f}`, 'utf8').split('--> statement-breakpoint')) await pg.exec(stmt);
  app = createApp(drizzle(pg) as any);
});

describe('API on real Postgres (PGlite)', () => {
  it('rejects unauthenticated calls', async () => { expect((await app.request('/api/projects')).status).toBe(401); });
  it('seeds the org library from blocks.json', async () => {
    await call('POST', '/api/seed');
    const rows = await (await call('GET', '/api/blocks')).json();
    expect(rows.map((r: any) => r.slug)).toContain('ua-hub-door'); expect(rows.every((r: any) => r.latest === 1)).toBe(true);
  });
  let id = '';
  it('creates a project from the reference data and computes its BOM', async () => {
    const r = await call('POST', '/api/projects', { name: 'Reference', data: ref }); expect(r.status).toBe(201);
    id = (await r.json()).id;
    const bom = await (await call('GET', `/api/projects/${id}/bom?format=csv`)).text();
    expect(bom.trim().split('\n')).toHaveLength(18);
    expect((await (await call('GET', `/api/projects/${id}/validate`)).json()).issues).toEqual([]);
  });
  it('appends revisions and rejects a stale tab with 409 without losing newer work', async () => {
    const edited = { ...ref, wires: ref.wires.slice(0, 5) };
    expect((await call('POST', `/api/projects/${id}/revisions`, { baseRevision: 1, data: edited, label: 'Trimmed' })).status).toBe(201);
    const stale = await call('POST', `/api/projects/${id}/revisions`, { baseRevision: 1, data: ref });
    expect(stale.status).toBe(409); expect((await stale.json()).head).toBe(2);
    const head = await (await call('GET', `/api/projects/${id}`)).json();
    expect(head.revision).toBe(2); expect(head.data.wires).toHaveLength(5);
    const hist = await (await call('GET', `/api/projects/${id}/revisions`)).json();
    expect(hist.map((h: any) => h.revision)).toEqual([2, 1]); expect(hist[0].label).toBe('Trimmed');
  });
  it('two simultaneous saves: exactly one wins', async () => {
    const [a, b] = await Promise.all([1, 2].map(() => call('POST', `/api/projects/${id}/revisions`, { baseRevision: 2, data: ref })));
    expect([a.status, b.status].sort()).toEqual([201, 409]);
  });
  it('exports a zip of 5 PNG + 5 SVG + BOM, and a 5-page PDF, tagged with the revision', async () => {
    const { unzipSync } = await import('fflate'); const { PDFDocument } = await import('pdf-lib');
    const z = await call('GET', `/api/projects/${id}/export.zip?date=2026-12-04`); expect(z.status).toBe(200);
    const rev = z.headers.get('x-revision'); expect(+rev!).toBeGreaterThanOrEqual(2);
    const files = unzipSync(new Uint8Array(await z.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual(['bom.csv', 'lv-panel-1-wiring.png', 'lv-panel-1-wiring.svg', 'lv-panel-2-layout.png', 'lv-panel-2-layout.svg', 'lv-panel-3-detail-a.png', 'lv-panel-3-detail-a.svg', 'lv-panel-4-bom.png', 'lv-panel-4-bom.svg', 'lv-panel-5-dimensions.png', 'lv-panel-5-dimensions.svg', 'lv-panel.dxf']);
    expect(Array.from(files['lv-panel-1-wiring.png'].slice(1, 4))).toEqual([80, 78, 71]);
    const svgText = new TextDecoder().decode(files['lv-panel-1-wiring.svg']);
    expect(svgText.match(/@font-face/g)).toHaveLength(5); expect(svgText).toContain('base64,AAEAAA'); // TrueType data present
    const pdf = await PDFDocument.load(new Uint8Array(await (await call('GET', `/api/projects/${id}/export.pdf`)).arrayBuffer()));
    expect(pdf.getPageCount()).toBe(5);
  }, 60000);
  it('stores uploads in Postgres, enforces the size limit and org isolation', async () => {
    const bytes = new Uint8Array([1, 2, 3, 250, 0, 7]);
    const up = await app.request('/api/files?name=sample.bin', { method: 'POST', headers: { 'x-org-id': 'org_a', 'content-type': 'application/octet-stream' }, body: bytes });
    expect(up.status).toBe(201); const { id: fid } = await up.json();
    const back = await call('GET', `/api/files/${fid}`); expect(Array.from(new Uint8Array(await back.arrayBuffer()))).toEqual(Array.from(bytes));
    expect((await call('GET', `/api/files/${fid}`, undefined, 'org_b')).status).toBe(404);
    const big = await app.request('/api/files', { method: 'POST', headers: { 'x-org-id': 'org_a' }, body: new Uint8Array(10 * 1024 * 1024 + 1) });
    expect(big.status).toBe(413);
  });
  it('records exports against their revision and lists them', async () => {
    const list = await (await call('GET', `/api/projects/${id}/exports`)).json();
    expect(list.length).toBeGreaterThanOrEqual(2); expect(list.every((x: any) => x.revision >= 2)).toBe(true);
    const f = await call('GET', `/api/files/${list[0].fileId}`); expect(f.status).toBe(200);
  });
  it('renames and deletes a project, only within its own organisation', async () => {
    const pid = (await (await call('POST', '/api/projects', { name: 'Temp', data: ref })).json()).id;
    await call('POST', `/api/projects/${pid}/revisions`, { baseRevision: 1, data: ref });
    expect((await call('GET', `/api/projects/${pid}/export.zip`)).status).toBe(200);
    const fileId = (await (await call('GET', `/api/projects/${pid}/exports`)).json())[0].fileId;
    expect((await call('PATCH', `/api/projects/${pid}`, { name: 'Renamed' }, 'org_b')).status).toBe(404);
    expect((await call('DELETE', `/api/projects/${pid}`, undefined, 'org_b')).status).toBe(404);
    expect((await call('PATCH', `/api/projects/${pid}`, { name: '   ' })).status).toBe(400);
    expect((await call('PATCH', `/api/projects/${pid}`, { name: 'Renamed' })).status).toBe(200);
    expect((await (await call('GET', `/api/projects/${pid}`)).json()).name).toBe('Renamed');
    expect((await call('DELETE', `/api/projects/${pid}`)).status).toBe(200);
    expect((await call('GET', `/api/projects/${pid}`)).status).toBe(404);
    expect((await call('GET', `/api/files/${fileId}`)).status).toBe(404);
    expect((await (await call('GET', '/api/projects')).json()).some((p: any) => p.id === pid)).toBe(false);
  }, 60000);
  it('isolates organisations', async () => {
    expect((await call('GET', `/api/projects/${id}`, undefined, 'org_b')).status).toBe(404);
    expect(await (await call('GET', '/api/projects', undefined, 'org_b')).json()).toEqual([]);
  });
  it('block versions: new version keeps project pinned; upgrade preview lists orphans', async () => {
    const cur = (await (await call('GET', '/api/blocks/ua-hub-door/versions')).json())[0].data;
    cur.terminals = cur.terminals.filter((t: any) => t.key !== 't1');
    expect((await call('POST', '/api/blocks/ua-hub-door/versions', cur)).status).toBe(201);
    const head = await (await call('GET', `/api/projects/${id}`)).json();
    expect(head.pinnedBlocks['ua-hub-door']).toBe(1);
    const prev = await (await call('GET', `/api/projects/${id}/upgrade-preview/ua-hub-door?devs=hub1,hub2`)).json();
    expect(prev.from).toBe(1); expect(prev.to).toBe(2); expect(prev.safe).toBe(false); expect(prev.diff.removed).toEqual(['t1']);
  });
  it('rejects invalid blocks', async () => { expect((await call('POST', '/api/blocks', { id: 'x' })).status).toBe(400); });
});
