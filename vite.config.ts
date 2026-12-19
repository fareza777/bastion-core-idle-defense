import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
    target: 'es2020',
    minify: 'esbuild',
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
