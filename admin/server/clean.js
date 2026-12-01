import { DEFAULTS, merge } from '../../src/content/defaults.js'
import { listings } from '../../src/plans/data.js'
import { ROOM_TYPES } from '../../src/plans/model.js'

/* Nothing reaches storage (and so the website) without passing through here: known fields only, typed and limited. */
const str = (v, n = 120) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, n) : '')
const num = (v) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 200) throw Object.assign(new Error('This plan has a measurement that is not valid'), { status: 400 })
  return Math.round(v * 1000) / 1000
}
const list = (v, max) => {
  if (!Array.isArray(v) || v.length > max) throw Object.assign(new Error('This plan is too detailed to save'), { status: 400 })
  return v
}
const one = (v, set, or) => (set.includes(v) ? v : or)
const rect = (v) => list(v, 4).map(num)

function cleanModel(m) {
  if (!m || typeof m !== 'object') return null
  return {
    walls: list(m.walls, 400).map((w) => ({ x0: num(w.x0), x1: num(w.x1), z0: num(w.z0), z1: num(w.z1), kind: one(w.kind, ['wall', 'rail'], 'wall') })),
    openings: list(m.openings, 200).map((o) => ({
      kind: one(o.kind, ['door', 'entry', 'window', 'slider', 'open'], 'door'),
      axis: one(o.axis, ['x', 'z'], 'x'),
      at: num(o.at),
      a: num(o.a),
      b: num(o.b),
      t: num(o.t ?? 0.12),
      ...(o.out ? { out: o.out > 0 ? 1 : -1 } : {}),
      ...(o.high ? { high: true } : {}),
    })),
    rooms: list(m.rooms, 60).map((r) => ({
      id: str(r.id, 20),
      type: one(r.type, Object.keys(ROOM_TYPES), 'hall'),
      name: str(r.name, 40),
      area: num(r.area),
      rect: rect(r.rect),
      tiles: list(r.tiles, 300).map(rect),
    })),
    entry: m.entry ? { x: num(m.entry.x), z: num(m.entry.z), nx: num(m.entry.nx), nz: num(m.entry.nz) } : null,
    bounds: { x0: num(m.bounds?.x0), x1: num(m.bounds?.x1), z0: num(m.bounds?.z0), z1: num(m.bounds?.z1) },
    area: num(m.area),
    height: Math.min(5, Math.max(2.4, num(m.height ?? 2.9))),
  }
}

const BUILT = new Set(listings.map((l) => l.id))
const PICTURE = /^(\/plans\/[a-z0-9-]+\.webp|\/api\/media\/[0-9a-f]{32}\.(webp|jpg|png)|https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/aurelle\/media\/[0-9a-f]{32}\.(webp|jpg|png))$/

function cleanPlan(p) {
  const id = str(p?.id, 40)
  if (!/^[a-z0-9-]{2,40}$/.test(id)) throw Object.assign(new Error('A plan has no valid id'), { status: 400 })
  const builtin = BUILT.has(id)
  const beds = Math.round(Number(p.beds))
  const out = {
    id,
    name: str(p.name, 60) || 'Untitled',
    place: str(p.place, 60),
    kind: str(p.kind, 30),
    beds: beds >= 0 && beds <= 12 ? beds : 0,
    price: str(p.price, 30),
    note: str(p.note, 300),
    palette: one(p.palette, ['oak', 'walnut', 'travertine'], 'oak'),
    outside: one(p.outside, ['city', 'garden'], 'city'),
    published: p.published === true,
    cover: PICTURE.test(p.cover || '') ? p.cover : '',
  }
  if (!builtin) {
    out.model = cleanModel(p.model)
    if (!out.model || !out.model.rooms.length || !out.model.walls.length) throw Object.assign(new Error(`“${out.name}” has no plan`), { status: 400 })
  }
  return out
}

export function cleanSite(s) {
  const plans = list(s?.plans || [], 60).map(cleanPlan)
  if (new Set(plans.map((p) => p.id)).size !== plans.length) throw Object.assign(new Error('Two plans share the same id'), { status: 400 })
  return { content: merge(DEFAULTS, s?.content), plans }
}

/** What visitors receive: published plans only. */
export const publicSite = (site) => (site ? { content: site.content, plans: site.plans.filter((p) => p.published) } : {})
