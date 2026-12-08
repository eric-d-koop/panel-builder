import { pgTable, uuid, text, integer, jsonb, timestamp, unique, index, customType } from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

export const orgs = pgTable('orgs', { id: uuid('id').primaryKey().defaultRandom(), clerkOrgId: text('clerk_org_id').notNull().unique(), name: text('name').notNull() });

/** A block is a stable identity; each edit is an immutable row in block_versions. */
export const blocks = pgTable('blocks', {
  id: uuid('id').primaryKey().defaultRandom(), orgId: uuid('org_id').references(() => orgs.id).notNull(),
  slug: text('slug').notNull(), category: text('category').notNull(),
}, (t) => ({ u: unique().on(t.orgId, t.slug) }));

export const blockVersions = pgTable('block_versions', {
  id: uuid('id').primaryKey().defaultRandom(), blockId: uuid('block_id').references(() => blocks.id).notNull(),
  version: integer('version').notNull(),
  data: jsonb('data').notNull(), // validated by BlockSchema (dimensions, terminals, artwork, bom rule, confidences)
  sourceFiles: jsonb('source_files').default([]),
  createdBy: text('created_by'), createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => ({ u: unique().on(t.blockId, t.version) }));

export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(), orgId: uuid('org_id').references(() => orgs.id).notNull(),
  name: text('name').notNull(), headRevision: integer('head_revision').notNull().default(0),
});
/** Append-only. Saves carry baseRevision; the server rejects with 409 if it is not the head (no stale-tab overwrites). */
export const projectRevisions = pgTable('project_revisions', {
  id: uuid('id').primaryKey().defaultRandom(), projectId: uuid('project_id').references(() => projects.id).notNull(),
  revision: integer('revision').notNull(), data: jsonb('data').notNull(), // ProjectSchema
  pinnedBlocks: jsonb('pinned_blocks').notNull().default({}), // slug -> block version
  label: text('label'), createdBy: text('created_by'), createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => ({ u: unique().on(t.projectId, t.revision) }));

/** Uploads and generated exports live in Postgres (Neon free: 0.5 GB). The API keeps only the newest exports per project. */
export const files = pgTable('files', {
  id: uuid('id').primaryKey().defaultRandom(), orgId: uuid('org_id').references(() => orgs.id).notNull(),
  name: text('name').notNull(), contentType: text('content_type').notNull(), size: integer('size').notNull(),
  data: bytea('data').notNull(), createdAt: timestamp('created_at').defaultNow().notNull(),
});
export const exportsTbl = pgTable('exports', {
  id: uuid('id').primaryKey().defaultRandom(), projectId: uuid('project_id').references(() => projects.id).notNull(),
  revision: integer('revision').notNull(), kind: text('kind').notNull(), // zip|pdf
  fileId: uuid('file_id').references(() => files.id).notNull(), createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => ({ i: index().on(t.projectId) }));

export const importJobs = pgTable('import_jobs', {
  id: uuid('id').primaryKey().defaultRandom(), orgId: uuid('org_id').references(() => orgs.id).notNull(),
  fileId: uuid('file_id').references(() => files.id), status: text('status').notNull().default('queued'), progress: integer('progress').default(0),
  draft: jsonb('draft'), // proposed block/assembly + per-field confidence; never enters the library until approved
});
