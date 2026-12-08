import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { createApp, devAuth } from './app';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
if (process.env.AUTH_MODE !== 'dev') console.warn('AUTH_MODE is not "dev" and no Clerk verifier is wired yet: every /api call returns 401. See SETUP.md.');
const db = drizzle(new pg.Pool({ connectionString: process.env.DATABASE_URL }));
const api = createApp(db, process.env.AUTH_MODE === 'dev' ? devAuth : async () => null);
const root = new Hono();
root.route('/', api);
root.use('/*', serveStatic({ root: '../web/dist' }));
root.get('*', serveStatic({ path: '../web/dist/index.html' }));
serve({ fetch: root.fetch, port: +(process.env.PORT ?? 3000) }, (i) => console.log('listening on', i.port));
