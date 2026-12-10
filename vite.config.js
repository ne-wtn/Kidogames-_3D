import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// One Vite project: the launcher plus one page per game. Each game folder is
// self-contained (index.html, src/, models/).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022', // games use top-level await to load models
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        launcher: resolve(import.meta.dirname, 'index.html'),
        'gravity-glider': resolve(import.meta.dirname, 'gravity-glider/index.html'),
        'toybox-heist': resolve(import.meta.dirname, 'toybox-heist/index.html'),
        'arena-crafter': resolve(import.meta.dirname, 'arena-crafter/index.html'),
      },
    },
  },
});
