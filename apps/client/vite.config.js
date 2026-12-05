import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Keep the browser's Host header (changeOrigin: false) so the API's same-origin check
    // sees Origin and Host agree. The string shorthand would rewrite Host to :4000 → 403.
    proxy: { '/api': { target: 'http://localhost:4000', changeOrigin: false } },
  },
});
