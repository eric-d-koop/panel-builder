import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'e2e', workers: 1,
  webServer: [
    { command: 'npx tsx apps/api/test/devserver.ts', url: 'http://localhost:3999/healthz' },
    { command: 'cd apps/web && VITE_AUTH=local npx vite --port 5173 --strictPort', url: 'http://localhost:5173' },
    { command: 'cd apps/web && VITE_AUTH=dev API_URL=http://localhost:3999 npx vite --port 5174 --strictPort', url: 'http://localhost:5174' },
  ],
});
