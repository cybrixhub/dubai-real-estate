import * as auth from './auth.js'
import * as store from './store.js'
import { cleanSite, publicSite } from './clean.js'

/*
 * The whole API. Public: GET /api/content, GET /api/media/<file>. Everything under /api/admin needs a session,
 * and every change must come from the panel itself (same origin + a header no other site can send).
 */
const MAX = 4 * 1024 * 1024
const fail = (status, message) => Object.assign(new Error(message), { status })

function body(req) {
  return new Promise((resolve, reject) => {
    const parts = []
    let n = 0
    req.on('data', (c) => {
      n += c.length
      if (n > MAX) {
        reject(fail(413, 'That is too large to save (4 MB limit).'))
        req.destroy()
      } else parts.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(parts)))
    req.on('error', reject)
  })
}
async function json(req) {
  try {
    return JSON.parse((await body(req)).toString('utf8'))
  } catch (e) {
    throw e.status ? e : fail(400, 'The request could not be read.')
  }
}

const isSecure = (req) => !!process.env.VERCEL || req.headers['x-forwarded-proto'] === 'https'
const clientIp = (req) => (process.env.VERCEL ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : req.socket?.remoteAddress) || 'unknown'
const isLocal = (req) => !process.env.VERCEL && !req.headers['x-forwarded-for'] && /^(::1|127\.|::ffff:127\.)/.test(req.socket?.remoteAddress || '') && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '')

function sameOrigin(req) {
  if (req.headers['x-aurelle-admin'] !== '1') return false
  try {
    return new URL(req.headers.origin).host === req.headers.host
  } catch {
    return false
  }
}

export default async function handler(req, res) {
  const secure = isSecure(req)
  const send = (status, data, headers = {}) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v)
    res.end(JSON.stringify(data))
  }
  try {
    const path = new URL(req.url, 'http://x').pathname.replace(/\/+$/, '')
    const get = req.method === 'GET'

    if (path === '/api/content' && get) {
      const { site } = await store.latest()
      const cache = process.env.VERCEL ? 'public, max-age=0, s-maxage=20, stale-while-revalidate=86400' : 'no-store'
      return send(200, publicSite(site), { 'Cache-Control': cache })
    }
    if (path.startsWith('/api/media/') && get) {
      const m = await store.readMedia(path.slice('/api/media/'.length))
      if (!m) return send(404, { error: 'Not found' })
      res.statusCode = 200
      res.setHeader('Content-Type', m.type)
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
      return res.end(m.buf)
    }
    if (!path.startsWith('/api/admin/')) return send(404, { error: 'Not found' })
    const route = `${req.method} ${path.slice('/api/admin'.length)}`
    if (!get && !sameOrigin(req)) return send(403, { error: 'This request did not come from the admin panel.' })
    const session = auth.readSession(auth.tokenFrom(req, secure))

    if (route === 'GET /session') return send(200, { signedIn: !!session, email: session ? auth.adminEmail() : undefined, configured: auth.configured(), canSetUp: !auth.configured() && isLocal(req) })
    if (route === 'POST /login') {
      const ip = clientIp(req)
      const wait = auth.waitFor(ip)
      if (wait) return send(429, { error: `Too many tries. Please wait ${wait} seconds.` })
      const { email, password } = await json(req)
      if (typeof email !== 'string' || typeof password !== 'string' || password.length > 200 || !(await auth.login(email, password))) {
        auth.failed(ip)
        return send(401, { error: 'The email or password is not right.' })
      }
      auth.passed(ip)
      return send(200, { ok: true, email: auth.adminEmail() }, { 'Set-Cookie': auth.sessionCookie(auth.createSession(), secure) })
    }
    if (route === 'POST /setup') {
      // only ever on the owner's own computer, and only while no account exists
      if (auth.configured() || !isLocal(req)) return send(403, { error: 'The account already exists.' })
      const { email, password } = await json(req)
      if (!/^[^\s@]{1,60}@[^\s@]+\.[^\s@]{2,}$/.test(email || '')) return send(400, { error: 'Please enter a valid email.' })
      if (typeof password !== 'string' || password.length < 10 || password.length > 200) return send(400, { error: 'Please use a password of at least 10 characters.' })
      const { createAccount } = await import('./account.js')
      await createAccount(email, password)
      return send(200, { ok: true, email: auth.adminEmail() }, { 'Set-Cookie': auth.sessionCookie(auth.createSession(), secure) })
    }
    if (route === 'POST /logout') return send(200, { ok: true }, { 'Set-Cookie': auth.sessionCookie('', secure) })

    if (!session) return send(401, { error: 'Please sign in again.' })
    if (route === 'GET /site') {
      const v = await store.latest()
      return send(200, { id: v.id, at: v.at, site: v.site && cleanSite(v.site), writable: store.writable() })
    }
    if (route === 'PUT /site') {
      const { base, site } = await json(req)
      const now = await store.versions()
      if ((now[0]?.id || '') !== (base || '')) return send(409, { error: 'This was changed in another window. Reload to see the newest version.' })
      const clean = cleanSite(site)
      return send(200, { ...(await store.save(clean)), site: clean })
    }
    if (route === 'POST /media') return send(200, { url: await store.saveMedia(await body(req)) })
    if (route === 'GET /versions') return send(200, { versions: await store.versions() })
    if (route === 'POST /restore') {
      const { id } = await json(req)
      const clean = cleanSite(await store.version(String(id)))
      return send(200, { ...(await store.save(clean)), site: clean })
    }
    return send(404, { error: 'Not found' })
  } catch (e) {
    if (!e.status) console.error('[admin api]', e)
    if (!res.headersSent) send(e.status || 500, { error: e.status ? e.message : 'Something went wrong on the server.' })
  }
}
