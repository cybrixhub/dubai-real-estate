/*
 * The floor-plan model shared by sample listings and visitors' own plans (metres; x → right, z → down the page).
 *   walls    [{ x0, z0, x1, z1, kind: 'wall' | 'rail' }]
 *   openings [{ kind: 'door' | 'entry' | 'window' | 'slider' | 'open', axis, at, a, b, t }]   axis 'x' = runs along x at z = at
 *   rooms    [{ id, type, name, rect: [x0, z0, x1, z1], area, tiles: [rect…] }]
 *   entry    { x, z, nx, nz } | null   (outside the front door, normal pointing out)
 */

export const ROOM_TYPES = {
  living: 'Living',
  dining: 'Dining',
  kitchen: 'Kitchen',
  master: 'Master bedroom',
  bed: 'Bedroom',
  bath: 'Bathroom',
  wc: 'Powder room',
  hall: 'Hall',
  study: 'Study',
  wardrobe: 'Dressing room',
  laundry: 'Laundry',
  store: 'Store',
  stairs: 'Stairs',
  garage: 'Garage',
  terrace: 'Terrace',
}
export const WET = new Set(['bath', 'wc', 'laundry'])

const T_EXT = 0.2
const T_INT = 0.12
const EPS = 1e-3
const near = (a, b) => Math.abs(a - b) < EPS

/** Rooms given as tiling rectangles → walls, openings, windows. */
export function compile(plan) {
  const rooms = plan.rooms.map((r) => ({
    id: r.id,
    type: r.type,
    name: r.name || ROOM_TYPES[r.type],
    rect: [r.x, r.z, r.x + r.w, r.z + r.d],
    area: +(r.w * r.d).toFixed(1),
    tiles: [[r.x, r.z, r.x + r.w, r.z + r.d]],
  }))
  const open = new Set((plan.open || []).map(([a, b]) => [a, b].sort().join('|')))
  const segs = [...edges(rooms, 'z'), ...edges(rooms, 'x')]
  const openings = []
  const cut = (seg, kind, c, w) => {
    const half = Math.min(w / 2, (seg.b - seg.a) / 2 - 0.1)
    const mid = Math.max(seg.a + half + 0.1, Math.min(seg.b - half - 0.1, c))
    const o = { kind, axis: seg.axis, at: seg.at, a: mid - half, b: mid + half, t: seg.t }
    seg.cuts.push(o)
    openings.push(o)
    return o
  }

  for (const s of segs) {
    s.cuts = []
    const L = s.L
    const R = s.R
    const terr = [L, R].filter((r) => r?.type === 'terrace')
    if (L && R && terr.length === 0) {
      s.kind = open.has([L.id, R.id].sort().join('|')) ? 'open' : 'wall'
      s.t = T_INT
    } else if (L && R && terr.length === 1) {
      s.kind = 'wall'
      s.t = T_EXT
      s.glazed = true
    } else if (L && R) s.kind = 'open'
    else {
      s.kind = terr.length ? 'rail' : 'wall'
      s.t = terr.length ? 0.06 : T_EXT
      s.ext = true
    }
    if (s.kind === 'open') openings.push({ kind: 'open', axis: s.axis, at: s.at, a: s.a, b: s.b, t: T_INT })
  }

  const byPair = (a, b) => segs.filter((s) => s.L && s.R && ((s.L.id === a && s.R.id === b) || (s.L.id === b && s.R.id === a)) && s.kind === 'wall').sort((p, q) => q.b - q.a - (p.b - p.a))[0]
  for (const [a, b, f = 0.5, w = 0.95] of plan.doors || []) {
    const s = byPair(a, b)
    if (s) cut(s, 'door', s.a + (s.b - s.a) * f, w)
  }
  for (const s of segs) if (s.glazed && !s.cuts.length) cut(s, 'slider', (s.a + s.b) / 2, Math.min((s.b - s.a) * 0.86, 4.4))

  // front door
  let entry = null
  if (plan.entry) {
    const { room, side, at = 0.5 } = plan.entry
    const s = segs.filter((q) => q.ext && q.kind === 'wall' && sideOf(q) === side && (q.L || q.R).id === room).sort((p, q) => q.b - q.a - (p.b - p.a))[0]
    if (s) {
      const o = cut(s, 'entry', s.a + (s.b - s.a) * at, 1.1)
      entry = entryAt(o, side)
    }
  }
  // windows on the remaining outside walls
  for (const s of segs) {
    if (!s.ext || s.kind !== 'wall' || s.cuts.length || (plan.blind || []).includes(sideOf(s))) continue
    const r = s.L || s.R
    const len = s.b - s.a
    if (['store', 'wardrobe', 'stairs', 'garage'].includes(r.type) || len < 1.1) continue
    const w = WET.has(r.type) ? 0.7 : r.type === 'kitchen' ? Math.min(len * 0.5, 1.8) : ['living', 'dining'].includes(r.type) ? Math.min(len * 0.86, 6) : Math.min(len * 0.68, 3.2)
    cut(s, 'window', (s.a + s.b) / 2, w)
  }
  return dressWindows(finish({ ...plan, rooms, walls: solids(segs), openings, entry }))
}

const SIDES = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }
const entryAt = (o, side) => {
  const m = (o.a + o.b) / 2
  const [nx, nz] = SIDES[side]
  return { x: o.axis === 'x' ? m : o.at, z: o.axis === 'x' ? o.at : m, nx, nz }
}
// the side of the building an outside segment faces
const sideOf = (s) => (s.axis === 'x' ? (s.L ? 's' : 'n') : s.L ? 'e' : 'w')

/** Every stretch of room boundary along one axis, with the rooms on both sides. */
function edges(rooms, axis) {
  const [lo, hi, s0, s1] = axis === 'z' ? [0, 2, 1, 3] : [1, 3, 0, 2]
  const out = []
  const lines = [...new Set(rooms.flatMap((r) => [r.rect[lo], r.rect[hi]].map((v) => +v.toFixed(3))))]
  for (const at of lines) {
    const A = rooms.filter((r) => near(r.rect[hi], at))
    const B = rooms.filter((r) => near(r.rect[lo], at))
    const cuts = [...new Set([...A, ...B].flatMap((r) => [+r.rect[s0].toFixed(3), +r.rect[s1].toFixed(3)]))].sort((a, b) => a - b)
    for (let i = 0; i + 1 < cuts.length; i++) {
      const m = (cuts[i] + cuts[i + 1]) / 2
      const cov = (r) => r.rect[s0] < m && r.rect[s1] > m
      const L = A.find(cov) || null
      const R = B.find(cov) || null
      if (!L && !R) continue
      const last = out[out.length - 1]
      if (last && last.at === at && near(last.b, cuts[i]) && last.L === L && last.R === R) last.b = cuts[i + 1]
      else out.push({ axis, at, a: cuts[i], b: cuts[i + 1], L, R })
    }
  }
  return out
}

/** Wall rectangles left after cutting the openings; joined so corners close. */
function solids(segs) {
  const out = []
  for (const s of segs) {
    if (s.kind === 'open') continue
    let a = s.a
    const add = (p, q) => q - p > 0.01 && out.push({ axis: s.axis, at: s.at, a: p, b: q, t: s.t, kind: s.kind })
    for (const c of [...s.cuts].sort((p, q) => p.a - q.a)) {
      add(a, c.a)
      a = c.b
    }
    add(a, s.b)
    // corner posts: half a thickness past each end
    const e = s.t / 2
    const mine = out.filter((w) => w.axis === s.axis && w.at === s.at)
    for (const w of mine) {
      if (near(w.a, s.a)) w.a -= e
      if (near(w.b, s.b)) w.b += e
    }
  }
  return out.map((w) => (w.axis === 'x' ? { x0: w.a, x1: w.b, z0: w.at - w.t / 2, z1: w.at + w.t / 2, kind: w.kind } : { x0: w.at - w.t / 2, x1: w.at + w.t / 2, z0: w.a, z1: w.b, kind: w.kind }))
}

/** Bathrooms and kitchens get high windows, so worktops and privacy work. */
export function dressWindows(m) {
  const room = (x, z) => m.rooms.find((r) => r.tiles.some((t) => x > t[0] && x < t[2] && z > t[1] && z < t[3]))
  return {
    ...m,
    openings: m.openings.map((o) => {
      if (o.kind !== 'window') return o
      const c = (o.a + o.b) / 2
      const r = [-0.35, 0.35].map((d) => (o.axis === 'x' ? room(c, o.at + d) : room(o.at + d, c))).find(Boolean)
      return { ...o, high: !!r && (WET.has(r.type) || r.type === 'kitchen') }
    }),
  }
}

/** Fills derived numbers. */
export function finish(m) {
  const xs = m.walls.flatMap((w) => [w.x0, w.x1])
  const zs = m.walls.flatMap((w) => [w.z0, w.z1])
  m.bounds = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }
  m.height = m.height || 3
  m.palette = m.palette || 'oak'
  m.area = Math.round(m.rooms.filter((r) => r.type !== 'terrace' && r.type !== 'garage').reduce((a, r) => a + r.area, 0))
  return m
}

const feet = (a, b) => (+a + Math.min(11, +b) / 12) * 0.3048

/** One printed length (a dimension line): 30'  52'-6"  12.4 m  12400 → metres, or 0. */
export function lengthFromLabel(s) {
  const t = s.replace(/[’‘′°`]/g, "'").replace(/[”“″]/g, '"').trim()
  let m = /^(\d{1,3})'\s*-?\s*(\d{1,2})?"?$/.exec(t)
  if (m) return feet(m[1], m[2] || 0)
  m = /^(\d{1,3}[.,]\d{1,2})\s*m?$/.exec(t) || /^(\d{1,3})\s*m$/.exec(t)
  if (m) return +m[1].replace(',', '.')
  m = /^(\d{1,3}[ ,]?\d{3})$/.exec(t)
  return m ? +m[1].replace(/\D/g, '') / 1000 : 0
}

/** A printed size such as 9'-0" x 12'-0", 3.2 x 4.1 m or 3200 x 4100 → [a, b] in metres, or null. */
export function sizeFromLabel(s) {
  const t = s.replace(/[’‘′°`]/g, "'").replace(/[”“″]/g, '"').replace(/[×X*]/g, 'x')
  // 14'-3"x12'   13' x 12'   8'x4'-3"   (fractions of an inch are ignored)
  let m = /(\d{1,3})'\s*-?\s*(\d{1,2})?[^x\d]{0,3}x\s*(\d{1,3})'\s*-?\s*(\d{1,2})?/.exec(t)
  if (m) return [feet(m[1], m[2] || 0), feet(m[3], m[4] || 0)]
  m = /(\d{1,2})\D{0,3}[-.]\s*(\d{1,2})\D{0,3}x\s*(\d{1,2})\D{0,4}[-.]\s*(\d{1,2})(?!\d)/.exec(t)
  if (m && /["'-]/.test(t)) return [feet(m[1], m[2]), feet(m[3], m[4])]
  m = /(\d{1,2}[.,]\d{1,2})\s*m?\s*x\s*(\d{1,2}[.,]\d{1,2})/.exec(t)
  if (m) return [+m[1].replace(',', '.'), +m[2].replace(',', '.')]
  m = /\b(\d{4,5})\s*(?:mm)?\s*x\s*(\d{4,5})\b/.exec(t)
  if (m) return [+m[1] / 1000, +m[2] / 1000]
  return null
}

/** "MASTER BEDROOM" → "Master bedroom", "BEDROOM #2" → "Bedroom 2" */
export function tidyLabel(s) {
  const t = s.replace(/[^A-Za-z0-9&' ]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
  const u = t.replace(/dinning/, 'dining').replace(/^ashroom/, 'washroom')
  return u ? u[0].toUpperCase() + u.slice(1) : ''
}

/** Room label text (as drawn on plans) → room type. */
export function typeFromLabel(s) {
  const t = s.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t || t.length > 26 || t.split(' ').length > 4 || /\b(plan|floor|section|elevation|scale|floor area|level|detail|note|north|total|sheet|from|to|down|shall|comply|refer|provide|minimum|steps?|equal|drawing no|project)\b/.test(t)) return null // a note, not a room name
  const rules = [
    [/\b(m ?bed|master|principal|primary)\b/, 'master'],
    [/\b(bed|bedroom|bdrm|guest(?! room)|maid|servant|kids?|suite)\b/, 'bed'],
    [/\b(ens|ensuite|bath|bathroom|shower|toilets?|ladies|gents|male|female)\b/, 'bath'],
    [/(\b(wc|powder|toilet|pdr|rest ?room)\b|w?ashroom)/, 'wc'],
    [/\b(w ?i ?r|w ?i ?c|walk in|robe|wardrobe|dressing|closet)\b/, 'wardrobe'],
    [/\b(kitchen|kitchenette|pantry|scullery)\b/, 'kitchen'],
    [/\b(din+ing|meals)\b/, 'dining'],
    [/\b(living|lounge|family|majlis|rumpus|sitting|salon|media|drawing|d ?r(?= room)|tv|reception|waiting|guest room|great room|hall room|showroom|shop|retail)\b/, 'living'],
    [/\b(study|office|library|cabin|meeting|conference|workstations?|manager|director|prayer|pooja|puja|classroom|clinic|consult\w*)\b/, 'study'],
    [/\b(l dry|ldry|laundry|utility|washer)\b/, 'laundry'],
    [/\b(store|storage|linen|mud|lift|elevator|shaft|duct|electrical|server|plant|pump|lumber)\b/, 'store'],
    [/\b(garage|carport|parking)\b/, 'garage'],
    [/\b(alfresco|balcony|terrace|patio|porch|deck|veranda|verandah|open|o ?t ?s|courtyard|court|lawn|garden|sit ?out|lightwell|skylight)\b/, 'terrace'],
    [/\b(stairs?|staircase)\b/, 'stairs'],
    [/\b(hall|hallway|entry|entrance|foyer|lobby|corridor|passage|circulation|landing)\b/, 'hall'],
  ]
  return rules.find(([re]) => re.test(t))?.[1] || null
}
