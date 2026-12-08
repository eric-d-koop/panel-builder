import { Hono } from 'hono';
import { and, eq, desc, sql } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { BlockSchema, ProjectSchema, BLOCKS, computeBom, bomCsv, buildDxf, validate, upgradeImpact, alignEps } from '@panel/core';
import { renderSheets, zipSheets, pdfSheets } from './render';
import { orgs, blocks, blockVersions, projects, projectRevisions, files, exportsTbl } from '@panel/db';

export type Db = PgDatabase<any, any, any>;
export interface Auth { orgId: string; userId: string }
/** Resolves the caller. Production plugs Clerk in here; AUTH_MODE=dev trusts x-org-id / x-user-id headers (tests, local). */
export type Authenticate = (req: Request) => Promise<Auth | null>;

export const devAuth: Authenticate = async (req) => {
  const org = req.headers.get('x-org-id'); return org ? { orgId: org, userId: req.headers.get('x-user-id') ?? 'dev' } : null;
};

async function orgRow(db: Db, clerkOrgId: string) {
  const [o] = await db.select().from(orgs).where(eq(orgs.clerkOrgId, clerkOrgId));
  if (o) return o;
  const [n] = await db.insert(orgs).values({ clerkOrgId, name: clerkOrgId }).onConflictDoNothing().returning();
  return n ?? (await db.select().from(orgs).where(eq(orgs.clerkOrgId, clerkOrgId)))[0];
}

/** Seed an organisation's block library from data/blocks.json (idempotent). */
export async function seedOrg(db: Db, orgId: string) {
  for (const b of BLOCKS) {
    const [row] = await db.insert(blocks).values({ orgId, slug: b.id, category: b.category }).onConflictDoNothing().returning();
    if (row) await db.insert(blockVersions).values({ blockId: row.id, version: 1, data: b, createdBy: 'seed' });
  }
}

export function createApp(db: Db, authenticate: Authenticate = devAuth) {
  const app = new Hono<{ Variables: { auth: Auth; org: typeof orgs.$inferSelect } }>();
  app.get('/healthz', (c) => c.text('ok'));

  app.use('/api/*', async (c, next) => {
    const a = await authenticate(c.req.raw);
    if (!a) return c.json({ error: 'Not signed in' }, 401);
    c.set('auth', a); c.set('org', await orgRow(db, a.orgId)); await next();
  });

  /* ---------- blocks ---------- */
  app.post('/api/seed', async (c) => { await seedOrg(db, c.get('org').id); return c.json({ ok: true }); });
  app.get('/api/blocks', async (c) => {
    const rows = await db.select({ slug: blocks.slug, category: blocks.category, latest: sql<number>`max(${blockVersions.version})` })
      .from(blocks).innerJoin(blockVersions, eq(blockVersions.blockId, blocks.id)).where(eq(blocks.orgId, c.get('org').id)).groupBy(blocks.slug, blocks.category);
    return c.json(rows);
  });
  const blockBySlug = async (orgId: string, slug: string) => (await db.select().from(blocks).where(and(eq(blocks.orgId, orgId), eq(blocks.slug, slug))))[0];
  app.post('/api/blocks', async (c) => {
    const body = BlockSchema.safeParse(await c.req.json()); if (!body.success) return c.json({ error: body.error.flatten() }, 400);
    const org = c.get('org');
    if (await blockBySlug(org.id, body.data.id)) return c.json({ error: 'Block exists; post a new version instead' }, 409);
    const [b] = await db.insert(blocks).values({ orgId: org.id, slug: body.data.id, category: body.data.category }).returning();
    await db.insert(blockVersions).values({ blockId: b.id, version: 1, data: body.data, createdBy: c.get('auth').userId });
    return c.json({ slug: b.slug, version: 1 }, 201);
  });
  app.get('/api/blocks/:slug/versions', async (c) => {
    const b = await blockBySlug(c.get('org').id, c.req.param('slug')); if (!b) return c.json({ error: 'Not found' }, 404);
    return c.json(await db.select().from(blockVersions).where(eq(blockVersions.blockId, b.id)).orderBy(desc(blockVersions.version)));
  });
  /** New version of a block. Projects keep their pinned version; nothing changes silently. */
  app.post('/api/blocks/:slug/versions', async (c) => {
    const body = BlockSchema.safeParse(await c.req.json()); if (!body.success) return c.json({ error: body.error.flatten() }, 400);
    const b = await blockBySlug(c.get('org').id, c.req.param('slug')); if (!b) return c.json({ error: 'Not found' }, 404);
    const [{ v }] = await db.select({ v: sql<number>`coalesce(max(${blockVersions.version}),0)` }).from(blockVersions).where(eq(blockVersions.blockId, b.id));
    await db.insert(blockVersions).values({ blockId: b.id, version: v + 1, data: { ...body.data, id: b.slug }, createdBy: c.get('auth').userId });
    return c.json({ slug: b.slug, version: v + 1 }, 201);
  });
  /** Preview what upgrading a project's devices to the latest block version would orphan. Never applies anything. */
  app.get('/api/projects/:id/upgrade-preview/:slug', async (c) => {
    const org = c.get('org'), p = await loadProject(org.id, c.req.param('id')); if (!p) return c.json({ error: 'Not found' }, 404);
    const b = await blockBySlug(org.id, c.req.param('slug')); if (!b) return c.json({ error: 'Not found' }, 404);
    const vs = await db.select().from(blockVersions).where(eq(blockVersions.blockId, b.id)).orderBy(desc(blockVersions.version));
    const pinned = (p.pinned as Record<string, number>)[b.slug] ?? 1, from = vs.find((v) => v.version === pinned), to = vs[0];
    if (!from || !to) return c.json({ error: 'Version missing' }, 404);
    const devs = c.req.query('devs')?.split(',') ?? [];
    return c.json({ from: from.version, to: to.version, ...upgradeImpact(p.data, devs, BlockSchema.parse(from.data), BlockSchema.parse(to.data)) });
  });

  /* ---------- projects ---------- */
  async function loadProject(orgId: string, id: string) {
    const [p] = await db.select().from(projects).where(and(eq(projects.id, id), eq(projects.orgId, orgId))); if (!p) return null;
    const [r] = await db.select().from(projectRevisions).where(and(eq(projectRevisions.projectId, id), eq(projectRevisions.revision, p.headRevision)));
    return { row: p, data: ProjectSchema.parse(r.data), revision: p.headRevision, pinned: r.pinnedBlocks as Record<string, number> };
  }
  app.get('/api/projects', async (c) => c.json(await db.select({ id: projects.id, name: projects.name, head: projects.headRevision }).from(projects).where(eq(projects.orgId, c.get('org').id))));
  app.post('/api/projects', async (c) => {
    const b = z.object({ name: z.string().min(1), data: ProjectSchema }).safeParse(await c.req.json()); if (!b.success) return c.json({ error: b.error.flatten() }, 400);
    const p = await db.transaction(async (tx) => {
      const [row] = await tx.insert(projects).values({ orgId: c.get('org').id, name: b.data.name, headRevision: 1 }).returning();
      await tx.insert(projectRevisions).values({ projectId: row.id, revision: 1, data: b.data.data, createdBy: c.get('auth').userId, pinnedBlocks: Object.fromEntries(BLOCKS.map((x) => [x.id, 1])) });
      return row;
    });
    return c.json({ id: p.id, revision: 1 }, 201);
  });
  app.patch('/api/projects/:id', async (c) => {
    const b = z.object({ name: z.string().trim().min(1).max(120) }).safeParse(await c.req.json()); if (!b.success) return c.json({ error: 'Give the project a name (up to 120 characters)' }, 400);
    const hit = await db.update(projects).set({ name: b.data.name }).where(and(eq(projects.id, c.req.param('id')), eq(projects.orgId, c.get('org').id))).returning({ id: projects.id });
    return hit.length ? c.json({ ok: true }) : c.json({ error: 'Not found' }, 404);
  });
  /** Permanently removes a project with its revisions and stored exports. */
  app.delete('/api/projects/:id', async (c) => {
    const id = c.req.param('id');
    const found = await db.transaction(async (tx) => {
      const [p] = await tx.select({ id: projects.id }).from(projects).where(and(eq(projects.id, id), eq(projects.orgId, c.get('org').id)));
      if (!p) return false;
      const old = await tx.select({ fileId: exportsTbl.fileId }).from(exportsTbl).where(eq(exportsTbl.projectId, id));
      await tx.delete(exportsTbl).where(eq(exportsTbl.projectId, id));
      for (const o of old) await tx.delete(files).where(eq(files.id, o.fileId));
      await tx.delete(projectRevisions).where(eq(projectRevisions.projectId, id));
      await tx.delete(projects).where(eq(projects.id, id));
      return true;
    });
    return found ? c.json({ ok: true }) : c.json({ error: 'Not found' }, 404);
  });
  app.get('/api/projects/:id', async (c) => {
    const p = await loadProject(c.get('org').id, c.req.param('id')); if (!p) return c.json({ error: 'Not found' }, 404);
    return c.json({ id: p.row.id, name: p.row.name, revision: p.revision, data: p.data, pinnedBlocks: p.pinned });
  });
  /**
   * Append a revision. baseRevision must equal the current head, enforced atomically in SQL, so a stale tab gets
   * 409 and the newer work is never overwritten.
   */
  app.post('/api/projects/:id/revisions', async (c) => {
    const b = z.object({ baseRevision: z.number().int(), data: ProjectSchema, label: z.string().optional() }).safeParse(await c.req.json());
    if (!b.success) return c.json({ error: b.error.flatten() }, 400);
    const org = c.get('org'), id = c.req.param('id');
    // one transaction: the head never points at a revision that was not stored
    const saved = await db.transaction(async (tx) => {
      const bumped = await tx.update(projects).set({ headRevision: b.data.baseRevision + 1 })
        .where(and(eq(projects.id, id), eq(projects.orgId, org.id), eq(projects.headRevision, b.data.baseRevision))).returning({ head: projects.headRevision });
      if (!bumped.length) return null;
      const [prev] = await tx.select().from(projectRevisions).where(and(eq(projectRevisions.projectId, id), eq(projectRevisions.revision, b.data.baseRevision)));
      await tx.insert(projectRevisions).values({ projectId: id, revision: bumped[0].head, data: b.data.data, label: b.data.label, createdBy: c.get('auth').userId, pinnedBlocks: prev?.pinnedBlocks ?? {} });
      return bumped[0].head;
    });
    if (saved === null) {
      const [p] = await db.select().from(projects).where(and(eq(projects.id, id), eq(projects.orgId, org.id)));
      if (!p) return c.json({ error: 'Not found' }, 404);
      return c.json({ error: `Conflict: you edited revision ${b.data.baseRevision}, but the project is now at revision ${p.headRevision}. Reload to see the latest, then reapply your change.`, head: p.headRevision }, 409);
    }
    return c.json({ revision: saved }, 201);
  });
  app.get('/api/projects/:id/revisions', async (c) => {
    const p = await loadProject(c.get('org').id, c.req.param('id')); if (!p) return c.json({ error: 'Not found' }, 404);
    return c.json(await db.select({ revision: projectRevisions.revision, label: projectRevisions.label, by: projectRevisions.createdBy, at: projectRevisions.createdAt }).from(projectRevisions).where(eq(projectRevisions.projectId, p.row.id)).orderBy(desc(projectRevisions.revision)));
  });
  app.get('/api/projects/:id/revisions/:n', async (c) => {
    const p = await loadProject(c.get('org').id, c.req.param('id')); if (!p) return c.json({ error: 'Not found' }, 404);
    const [r] = await db.select().from(projectRevisions).where(and(eq(projectRevisions.projectId, p.row.id), eq(projectRevisions.revision, +c.req.param('n'))));
    return r ? c.json(r) : c.json({ error: 'Not found' }, 404);
  });

  /* ---------- derived ---------- */
  app.get('/api/projects/:id/bom', async (c) => {
    const p = await loadProject(c.get('org').id, c.req.param('id')); if (!p) return c.json({ error: 'Not found' }, 404);
    alignEps(p.data); const rows = computeBom(p.data);
    return c.req.query('format') === 'csv' ? c.text(bomCsv(rows), 200, { 'content-type': 'text/csv' }) : c.json({ revision: p.revision, rows });
  });
  app.get('/api/projects/:id/validate', async (c) => {
    const p = await loadProject(c.get('org').id, c.req.param('id')); if (!p) return c.json({ error: 'Not found' }, 404);
    return c.json({ revision: p.revision, issues: validate(p.data) });
  });
  /* ---------- files (stored in Postgres) ---------- */
  const MAX_UPLOAD = 10 * 1024 * 1024, KEEP_EXPORTS = 20;
  app.post('/api/files', async (c) => {
    const buf = Buffer.from(await c.req.arrayBuffer());
    if (!buf.length) return c.json({ error: 'Empty upload' }, 400);
    if (buf.length > MAX_UPLOAD) return c.json({ error: `File is over the ${MAX_UPLOAD / 1048576} MB limit` }, 413);
    const [f] = await db.insert(files).values({ orgId: c.get('org').id, name: c.req.query('name') ?? 'upload', contentType: c.req.header('content-type') ?? 'application/octet-stream', size: buf.length, data: buf }).returning({ id: files.id });
    return c.json({ id: f.id, size: buf.length }, 201);
  });
  app.get('/api/files/:id', async (c) => {
    const [f] = await db.select().from(files).where(and(eq(files.id, c.req.param('id')), eq(files.orgId, c.get('org').id)));
    if (!f) return c.json({ error: 'Not found' }, 404);
    return new Response(f.data, { headers: { 'content-type': f.contentType, 'content-disposition': `attachment; filename="${f.name}"` } });
  });

  /** Exports are rendered on demand, tagged with the revision they came from, and the newest few are kept in Postgres. */
  app.get('/api/projects/:id/export.:ext', async (c) => {
    const org = c.get('org'), p = await loadProject(org.id, c.req.param('id')); if (!p) return c.json({ error: 'Not found' }, 404);
    const ext = c.req.param('ext'); if (ext !== 'zip' && ext !== 'pdf') return c.json({ error: 'Use .zip or .pdf' }, 400);
    const date = c.req.query('date') ?? new Date().toISOString().slice(0, 10), sheets = renderSheets(p.data, date);
    alignEps(p.data);
    const bytes = ext === 'zip' ? zipSheets(sheets, { 'bom.csv': new TextEncoder().encode(bomCsv(computeBom(p.data))), 'lv-panel.dxf': new TextEncoder().encode(buildDxf(p.data, date)) }) : await pdfSheets(sheets);
    const type = ext === 'zip' ? 'application/zip' : 'application/pdf', name = `panel-rev${p.revision}.${ext}`;
    const [f] = await db.insert(files).values({ orgId: org.id, name, contentType: type, size: bytes.length, data: Buffer.from(bytes) }).returning({ id: files.id });
    await db.insert(exportsTbl).values({ projectId: p.row.id, revision: p.revision, kind: ext, fileId: f.id });
    const old = (await db.select({ id: exportsTbl.id, fileId: exportsTbl.fileId }).from(exportsTbl).where(eq(exportsTbl.projectId, p.row.id)).orderBy(desc(exportsTbl.createdAt))).slice(KEEP_EXPORTS);
    for (const o of old) { await db.delete(exportsTbl).where(eq(exportsTbl.id, o.id)); await db.delete(files).where(eq(files.id, o.fileId)); }
    return new Response(Buffer.from(bytes), { headers: { 'x-revision': String(p.revision), 'x-file-id': f.id, 'content-type': type, 'content-disposition': `attachment; filename="${name}"` } });
  });
  app.get('/api/projects/:id/exports', async (c) => {
    const p = await loadProject(c.get('org').id, c.req.param('id')); if (!p) return c.json({ error: 'Not found' }, 404);
    return c.json(await db.select({ revision: exportsTbl.revision, kind: exportsTbl.kind, fileId: exportsTbl.fileId, at: exportsTbl.createdAt }).from(exportsTbl).where(eq(exportsTbl.projectId, p.row.id)).orderBy(desc(exportsTbl.createdAt)));
  });
  return app;
}
