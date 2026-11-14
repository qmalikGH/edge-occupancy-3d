import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' keeps all asset paths relative, so the build runs from any sub-path (e.g. GitHub Pages).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1200 },
});
