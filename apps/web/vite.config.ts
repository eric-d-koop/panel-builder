import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // Only the PUBLISHABLE key (public by design) is ever compiled into the browser bundle.
  const env = loadEnv(mode, '../..', '');
  return {
    plugins: [react()],
    define: {
      __CLERK_PK__: JSON.stringify(process.env.CLERK_PUBLISHABLE_KEY ?? env.CLERK_PUBLISHABLE_KEY ?? ''),
      __DEV_AUTH__: JSON.stringify(process.env.VITE_AUTH === 'dev' && mode !== 'production'),
      __LOCAL_ONLY__: JSON.stringify(process.env.VITE_AUTH === 'local'),
    },
    server: { fs: { allow: ['../..'] }, proxy: { '/api': process.env.API_URL ?? 'http://localhost:3000' } },
  };
});
