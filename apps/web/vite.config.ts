import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// De rekenkern en de parameterbibliotheek staan buiten deze map; Vite mag ze lezen.
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  plugins: [react()],
  server: {
    fs: { allow: [repoRoot] },
    // Zelfde route als de rewrite op Vercel: de app praat met PDOK via /pdok.
    proxy: { '/pdok': { target: 'https://api.pdok.nl', changeOrigin: true, rewrite: (path) => path.replace(/^\/pdok/, '') } },
  },
  build: { outDir: 'dist', sourcemap: true },
});
