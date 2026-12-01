import crypto from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(crypto.scrypt)
const COST = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 }
const HOURS = 12
const env = (k) => process.env[k] || ''

export const configured = () => !!(env('ADMIN_EMAIL') && env('ADMIN_PASSWORD_HASH') && env('SESSION_SECRET').length >= 32)
export const adminEmail = () => env('ADMIN_EMAIL')

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16)
  const key = await scrypt(pw.normalize('NFKC'), salt, 64, COST)
  return `s1.${salt.toString('base64url')}.${key.toString('base64url')}`
}
const DUMMY = `s1.${Buffer.alloc(16).toString('base64url')}.${Buffer.alloc(64).toString('base64url')}`

async function verify(pw, stored) {
  const [v, salt, key] = String(stored).split('.')
  if (v !== 's1' || !salt || !key) return false
  const want = Buffer.from(key, 'base64url')
  const got = await scrypt(pw.normalize('NFKC'), Buffer.from(salt, 'base64url'), 64, COST)
  return want.length === got.length && crypto.timingSafeEqual(want, got)
}
const digest = (s) => crypto.createHash('sha256').update(s).digest()
const same = (a, b) => crypto.timingSafeEqual(digest(a), digest(b))

/** The same work is done whether or not the email is right, so timing gives nothing away. */
export async function login(email, password) {
  if (!configured()) return false
  const known = same(email.trim().toLowerCase(), env('ADMIN_EMAIL').trim().toLowerCase())
  const ok = await verify(password, known ? env('ADMIN_PASSWORD_HASH') : DUMMY)
  return known && ok
}

// the password hash is part of the key: changing the password signs every session out
const key = () => digest(`${env('SESSION_SECRET')}|${env('ADMIN_PASSWORD_HASH')}`)
const sign = (s) => crypto.createHmac('sha256', key()).update(s).digest('base64url')

export function createSession() {
  const body = Buffer.from(JSON.stringify({ exp: Date.now() + HOURS * 3600e3, id: crypto.randomBytes(9).toString('base64url') })).toString('base64url')
  return `${body}.${sign(body)}`
}
export function readSession(token) {
  const [body, mac] = String(token || '').split('.')
  if (!body || !mac || !configured() || !same(mac, sign(body))) return null
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString())
    return s.exp > Date.now() ? s : null
  } catch {
    return null
  }
}

const cookieName = (secure) => (secure ? '__Host-aurelle_admin' : 'aurelle_admin')
export const sessionCookie = (token, secure) =>
  `${cookieName(secure)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? HOURS * 3600 : 0}${secure ? '; Secure' : ''}`
export function tokenFrom(req, secure) {
  const n = `${cookieName(secure)}=`
  const c = (req.headers.cookie || '').split(/;\s*/).find((q) => q.startsWith(n))
  return c ? c.slice(n.length) : ''
}

/* five wrong tries per address, then a growing wait (kept per server instance) */
const tries = new Map()
export function waitFor(ip) {
  const t = tries.get(ip)
  return t && t.until > Date.now() ? Math.ceil((t.until - Date.now()) / 1000) : 0
}
export function failed(ip) {
  if (tries.size > 5000) tries.clear()
  const t = tries.get(ip) || { n: 0, until: 0 }
  t.n++
  if (t.n >= 5) t.until = Date.now() + Math.min(900, 30 * 2 ** (t.n - 5)) * 1000
  tries.set(ip, t)
}
export const passed = (ip) => tries.delete(ip)
