import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const server = `http://127.0.0.1:${process.env.VIDEO_EDITOR_PORT ?? 4747}`;

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: Number(process.env.VIDEO_EDITOR_UI_PORT ?? 5173),
    strictPort: true,
    // Same origin in the browser. The project server still checks the Origin header.
    proxy: {
      '/api': { target: server, changeOrigin: true },
      '/ws': { target: server, changeOrigin: true, ws: true },
    },
  },
});
