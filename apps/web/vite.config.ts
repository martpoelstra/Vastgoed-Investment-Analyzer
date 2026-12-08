import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// De rekenkern en de parameterbibliotheek staan buiten deze map; Vite mag ze lezen.
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  plugins: [react()],
  server: {
    fs: { allow: [repoRoot] },
    // Zelfde routes als de rewrites op Vercel: de app praat met PDOK via /pdok en met CBS via /cbs.
    proxy: {
      '/pdok': { target: 'https://api.pdok.nl', changeOrigin: true, rewrite: (path) => path.replace(/^\/pdok/, '') },
      '/cbs': { target: 'https://opendata.cbs.nl', changeOrigin: true, rewrite: (path) => path.replace(/^\/cbs/, '') },
    },
  },
  build: { outDir: 'dist', sourcemap: true },
});
