/// <reference types="node" />
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react()],
    base: '/',
    server: {
      port: 5276,
      strictPort: true,
      /* Development only: API calls go to invoice_api through this server, so the browser stays on one origin. */
      proxy: { '/api': { target: env.VITE_API_PROXY_TARGET || 'http://localhost:5201', changeOrigin: true } },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./tests/setup.ts'],
    },
  };
});
