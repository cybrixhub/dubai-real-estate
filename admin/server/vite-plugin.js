import { loadEnv } from './account.js'

/** Runs the admin API inside `npm run dev` and `npm run preview`, so nothing else has to be started. */
export default function adminServer() {
  const attach = (load) => async (server) => {
    server.middlewares.use(async (req, res, next) => {
      const url = (req.url || '').split('?')[0]
      if (url === '/admin') {
        res.statusCode = 302
        res.setHeader('Location', '/admin/')
        return res.end()
      }
      if (!url.startsWith('/api/')) return next()
      try {
        if (url.startsWith('/api/admin/')) await loadEnv()
        const { default: handler } = await load(server)
        await handler(req, res)
      } catch (e) {
        next(e)
      }
    })
  }
  return {
    name: 'aurelle-admin',
    configureServer: attach(() => import('./handler.js')),
    configurePreviewServer: attach(() => import('./handler.js')),
  }
}
