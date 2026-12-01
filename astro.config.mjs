import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  integrations: [react()],
  // HTML, CSS, dan JS produksi selalu diminify; opsi di bawah dibuat eksplisit
  // supaya output build tidak bergantung pada default tool.
  compressHTML: true,
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  build: { inlineStylesheets: 'auto' },
  vite: {
    plugins: [tailwindcss()],
    // Minifier bawaan Vite/Astro (aktif otomatis di build produksi).
    build: { sourcemap: false, reportCompressedSize: false },
  },
});
