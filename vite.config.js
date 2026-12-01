import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import adminServer from './admin/server/vite-plugin.js'

// three.js / R3F are only reached through dynamic import() (hero, showcase,
// snapshot renderer), so they stay out of the critical path automatically.
// Adds <link rel="modulepreload"> for the 3D hero chunk and its dependencies, so the browser downloads them in
// parallel with the main bundle instead of discovering them after React has rendered.
function preloadHeroChunks() {
  return {
    name: 'preload-hero-chunks',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle
        if (!bundle) return html
        const entry = Object.values(bundle).find((c) => c.type === 'chunk' && c.facadeModuleId && /HeroScene.jsx$/.test(c.facadeModuleId))
        if (!entry) return html
        const files = new Set()
        const walk = (name) => {
          if (files.has(name) || !bundle[name]) return
          files.add(name)
          bundle[name].imports.forEach(walk)
        }
        walk(entry.fileName)
        const main = Object.values(bundle).find((c) => c.type === 'chunk' && c.isEntry)
        const tags = [...files]
          .filter((f) => !(main && (f === main.fileName || main.imports.includes(f))))
          .map((f) => `<link rel="modulepreload" crossorigin href="/${f}">`)
          .join('\n    ')
        return html.replace('</head>', `    ${tags}\n  </head>`)
      },
    },
  }
}

export default defineConfig({
  // the public website only; the panel has its own build (admin/vite.config.js)
  plugins: [react(), preloadHeroChunks(), adminServer()],
  server: { port: 5173, fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/admin/data/**'] }, watch: { ignored: ['**/admin/data/**', '**/admin/.env'] } },
  worker: { format: 'es' }, // snapshot renderer worker (OffscreenCanvas)
  // found at start-up, so the first floor plan read in the admin panel does not reload the page (dev only)
  optimizeDeps: { entries: ['index.html', 'admin/index.html'], include: ['tesseract.js', 'pdfjs-dist'] },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 900,
    modulePreload: { resolveDependencies: (_, deps, { hostType }) => (hostType === 'html' ? deps.filter((d) => !/three|r3f|Scene/.test(d)) : deps) },
  },
})
