import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

const BRIDGE = 'http://127.0.0.1:17380';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/ws': { target: BRIDGE, ws: true },
      '/api': BRIDGE,
      '/img': BRIDGE,
    },
  },
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 1500,
  },
});
