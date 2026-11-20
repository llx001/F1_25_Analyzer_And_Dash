import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const HTTP_PORT = process.env.HTTP_PORT ?? '3025';
// Fixed frontend port. strictPort: fail loudly instead of drifting to another port.
const WEB_PORT = Number(process.env.WEB_PORT ?? 5025);

export default defineConfig({
  root: 'web',
  plugins: [react(), tailwindcss()],
  // The dashboard connects its WebSocket straight to the server (no proxy hop).
  define: { __SERVER_PORT__: JSON.stringify(HTTP_PORT) },
  server: {
    host: true, // reachable from other devices on the LAN (tablet / second screen)
    port: WEB_PORT,
    strictPort: true,
    proxy: {
      '/ws': { target: `ws://localhost:${HTTP_PORT}`, ws: true },
      '/api': { target: `http://localhost:${HTTP_PORT}` },
    },
  },
  preview: { host: true, port: WEB_PORT, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});
