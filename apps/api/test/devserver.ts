/** Throwaway API for browser tests: in-memory Postgres, header auth. Never deployed. */
import { serve } from '@hono/node-server';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../packages/db/migrations');
const main = async () => {
  const pg = new PGlite();
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) for (const s of readFileSync(path.join(dir, f), 'utf8').split('--> statement-breakpoint')) await pg.exec(s);
  serve({ fetch: createApp(drizzle(pg) as any).fetch, port: 3999 });
};
main();
