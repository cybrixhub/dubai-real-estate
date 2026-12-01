import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'

/*
 * Where the admin panel keeps its data: files in admin/data on your computer, Vercel Blob online.
 * Each save is a new version; the newest is live and the last 20 can be restored.
 */
const KEEP = 20
const DIR = process.env.AURELLE_DATA || path.join(process.cwd(), 'admin', 'data')
const ID = /^\d{15}-[0-9a-f]{24}\.json$/
const newId = () => `${String(Date.now()).padStart(15, '0')}-${crypto.randomBytes(12).toString('hex')}.json`
const at = (id) => +id.slice(0, 15)
const online = () => !!process.env.BLOB_READ_WRITE_TOKEN
export const writable = () => online() || !process.env.VERCEL
const fail = (status, message) => Object.assign(new Error(message), { status })

const files = {
  async list() {
    const names = await fs.readdir(path.join(DIR, 'versions')).catch(() => [])
    return names.filter((n) => ID.test(n)).sort().reverse().map((id) => ({ id, at: at(id) }))
  },
  read: async (id) => JSON.parse(await fs.readFile(path.join(DIR, 'versions', id), 'utf8')),
  async write(id, text) {
    const d = path.join(DIR, 'versions')
    await fs.mkdir(d, { recursive: true })
    const tmp = path.join(d, `${id}.tmp`)
    await fs.writeFile(tmp, text)
    await fs.rename(tmp, path.join(d, id))
  },
  drop: (ids) => Promise.all(ids.map((id) => fs.rm(path.join(DIR, 'versions', id), { force: true }))),
  async media(name, buf) {
    await fs.mkdir(path.join(DIR, 'media'), { recursive: true })
    await fs.writeFile(path.join(DIR, 'media', name), buf)
    return `/api/media/${name}`
  },
}

const sdk = () => import('@vercel/blob')
const PRE = 'aurelle/versions/'
const cloud = {
  async list() {
    const { list } = await sdk()
    const { blobs } = await list({ prefix: PRE, limit: 200 })
    return blobs
      .map((b) => ({ id: b.pathname.slice(PRE.length), url: b.url }))
      .filter((b) => ID.test(b.id))
      .map((b) => ({ ...b, at: at(b.id) }))
      .sort((a, b) => b.at - a.at)
  },
  async read(id) {
    const v = (await this.list()).find((q) => q.id === id)
    if (!v) throw fail(404, 'That version no longer exists')
    const r = await fetch(v.url)
    if (!r.ok) throw fail(502, 'Storage did not answer')
    return r.json()
  },
  async write(id, text) {
    const { put } = await sdk()
    await put(PRE + id, text, { access: 'public', addRandomSuffix: false, contentType: 'application/json' })
  },
  async drop(ids) {
    const { del } = await sdk()
    const urls = (await this.list()).filter((v) => ids.includes(v.id)).map((v) => v.url)
    if (urls.length) await del(urls)
  },
  async media(name, buf, type) {
    const { put } = await sdk()
    const r = await put(`aurelle/media/${name}`, buf, { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: type, cacheControlMaxAge: 31536000 })
    return r.url
  },
}
const db = () => (online() ? cloud : files)

export const versions = async () => (await db().list()).slice(0, KEEP).map((v) => ({ id: v.id, at: v.at }))
export async function latest() {
  const [v] = await db().list()
  return v ? { id: v.id, at: v.at, site: await db().read(v.id) } : { id: '', at: 0, site: null }
}
export async function version(id) {
  if (!ID.test(id)) throw fail(400, 'Unknown version')
  return db().read(id)
}
export async function save(site) {
  if (!writable()) throw fail(503, 'Storage is not connected yet. See admin/README.md.')
  const id = newId()
  await db().write(id, JSON.stringify(site))
  const old = (await db().list()).slice(KEEP).map((v) => v.id)
  if (old.length) await db().drop(old).catch(() => {})
  return { id, at: at(id) }
}

const KINDS = [
  ['webp', 'image/webp', (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'],
  ['jpg', 'image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['png', 'image/png', (b) => b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG'],
]
/** Stores a picture under the hash of its contents; its type is checked by content, not by name. */
export async function saveMedia(buf) {
  if (!writable()) throw fail(503, 'Storage is not connected yet. See admin/README.md.')
  const k = buf.length > 100 && KINDS.find(([, , test]) => test(buf))
  if (!k) throw fail(400, 'Please use a JPG, PNG or WebP picture.')
  return db().media(`${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32)}.${k[0]}`, buf, k[1])
}
export async function readMedia(name) {
  if (!/^[0-9a-f]{32}\.(webp|jpg|png)$/.test(name)) return null
  const buf = await fs.readFile(path.join(DIR, 'media', name)).catch(() => null)
  return buf && { buf, type: KINDS.find(([e]) => name.endsWith(`.${e}`))[1] }
}
