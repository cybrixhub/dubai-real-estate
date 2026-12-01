import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// Built on its own, so the panel never adds a byte to what website visitors download.
const here = import.meta.dirname
export default defineConfig({
  root: here,
  base: '/admin/',
  publicDir: false,
  plugins: [react()],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    outDir: path.join(here, '..', 'dist', 'admin'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
    // the text reader looks its language file up by name
    rollupOptions: { output: { assetFileNames: (a) => (/traineddata/.test(a.names?.[0] || '') ? 'assets/eng.traineddata.gz' : 'assets/[name]-[hash][extname]') } },
  },
})
