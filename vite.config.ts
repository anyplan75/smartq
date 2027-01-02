import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  root: path.resolve(__dirname, 'hub'),
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'shared'),
      '@proto': path.resolve(__dirname, 'ui-prototype/src'),
    },
  },
  server: {
    port: 43630,
    proxy: {
      '/api': 'http://127.0.0.1:43600',
      '/health': 'http://127.0.0.1:43600',
      '/media': 'http://127.0.0.1:43600',
      '/stage-display': 'http://127.0.0.1:43600',
      '/ws': {
        target: 'ws://127.0.0.1:43600',
        ws: true,
      },
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist-hub'),
    emptyOutDir: true,
  },
});
