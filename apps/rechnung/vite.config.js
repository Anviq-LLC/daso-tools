import {defineConfig} from 'vite';

export default defineConfig({
  publicDir: false,
  // The Aufmaß export is compiled from the neighbouring app, but its libraries are installed here.
  resolve: {dedupe: ['pdf-lib', '@pdf-lib/fontkit', 'pdfjs-dist']},
  build: {outDir: 'dist', emptyOutDir: true},
});
