import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { createApp, devAuth, type Authenticate } from './app';
import { clerkAuth } from './clerk';

const { DATABASE_URL, CLERK_SECRET_KEY, CLERK_PUBLISHABLE_KEY, AUTH_MODE, NODE_ENV, RENDER_EXTERNAL_URL } = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL is required');
const port = +(process.env.PORT ?? 3000);

let auth: Authenticate;
if (AUTH_MODE === 'dev') {
  if (NODE_ENV === 'production' || RENDER_EXTERNAL_URL) throw new Error('AUTH_MODE=dev trusts request headers and must never run on a deployed server');
  auth = devAuth;
} else {
  if (!CLERK_SECRET_KEY || !CLERK_PUBLISHABLE_KEY) throw new Error('CLERK_SECRET_KEY and CLERK_PUBLISHABLE_KEY are required');
  const parties = RENDER_EXTERNAL_URL ? [RENDER_EXTERNAL_URL] : ['http://localhost:5173', `http://localhost:${port}`];
  auth = clerkAuth(CLERK_SECRET_KEY, CLERK_PUBLISHABLE_KEY, parties);
}

const db = drizzle(new pg.Pool({ connectionString: DATABASE_URL }));
const root = new Hono();
root.route('/', createApp(db, auth));
root.use('/*', serveStatic({ root: '../web/dist' }));
root.get('*', serveStatic({ path: '../web/dist/index.html' }));
serve({ fetch: root.fetch, port }, (i) => console.log('listening on', i.port));
