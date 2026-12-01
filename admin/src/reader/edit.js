import { finish } from '../../../src/plans/model.js'

/* Small corrections to a plan that was read. All return a new model. */
const n3 = (v) => +v.toFixed(3)

export function scaled(m, k) {
  const n = (v) => n3(v * k)
  return {
    ...m,
    walls: m.walls.map((w) => ({ ...w, x0: n(w.x0), x1: n(w.x1), z0: n(w.z0), z1: n(w.z1) })),
    openings: m.openings.map((o) => ({ ...o, at: n(o.at), a: n(o.a), b: n(o.b), t: n(o.t) })),
    rooms: m.rooms.map((r) => ({ ...r, rect: r.rect.map(n), tiles: r.tiles.map((t) => t.map(n)), area: +(r.area * k * k).toFixed(1) })),
    entry: m.entry && { ...m.entry, x: n(m.entry.x), z: n(m.entry.z) },
    bounds: Object.fromEntries(Object.entries(m.bounds).map(([a, v]) => [a, n(v)])),
    area: Math.round(m.area * k * k),
  }
}

const inside = (m, x, z) => m.rooms.some((r) => r.tiles.some((t) => x > t[0] && x < t[2] && z > t[1] && z < t[3]))
/** which side of an opening is outdoors: 1, -1, or 0 when both sides are rooms */
function outSide(m, o) {
  const c = (o.a + o.b) / 2
  const d = o.t / 2 + 0.3
  const [p, q] = o.axis === 'x' ? [inside(m, c, o.at - d), inside(m, c, o.at + d)] : [inside(m, o.at - d, c), inside(m, o.at + d, c)]
  return p === q ? 0 : p ? 1 : -1
}
function withEntry(m) {
  const o = m.openings.find((q) => q.kind === 'entry')
  if (!o) return { ...m, entry: null }
  const c = (o.a + o.b) / 2
  const s = outSide(m, o) || o.out || 1
  return { ...m, entry: o.axis === 'x' ? { x: c, z: o.at, nx: 0, nz: s } : { x: o.at, z: c, nx: s, nz: 0 } }
}

/** kind: door | entry | window | slider | open | wall (closes it) */
export function setOpening(m, i, kind) {
  const o = m.openings[i]
  if (kind === 'wall') {
    const t = Math.max(0.1, o.t) / 2
    const w = o.axis === 'x' ? { x0: o.a, x1: o.b, z0: o.at - t, z1: o.at + t } : { x0: o.at - t, x1: o.at + t, z0: o.a, z1: o.b }
    return withEntry({ ...m, openings: m.openings.filter((_, k) => k !== i), walls: [...m.walls, { ...w, kind: 'wall' }] })
  }
  return withEntry({
    ...m,
    // one front door
    openings: m.openings.map((q, k) => (k === i ? { ...q, kind, high: undefined, out: outSide(m, q) || undefined } : kind === 'entry' && q.kind === 'entry' ? { ...q, kind: outSide(m, q) ? 'slider' : 'door' } : q)),
  })
}

/** Cuts a door or window into a wall, centred where it was clicked. */
export function addOpening(m, i, [x, z], kind) {
  const w = m.walls[i]
  const X = w.x1 - w.x0 >= w.z1 - w.z0
  const [s, e] = X ? [w.x0, w.x1] : [w.z0, w.z1]
  const width = Math.min(e - s - 0.1, kind === 'window' ? 1.5 : kind === 'slider' ? 2.4 : 0.9)
  if (width < 0.5) return m
  const c = Math.min(e - 0.05 - width / 2, Math.max(s + 0.05 + width / 2, X ? x : z))
  const a = n3(c - width / 2)
  const b = n3(c + width / 2)
  const part = (p, q) => (q - p > 0.02 ? [X ? { ...w, x0: p, x1: q } : { ...w, z0: p, z1: q }] : [])
  const o = { kind, axis: X ? 'x' : 'z', at: n3(X ? (w.z0 + w.z1) / 2 : (w.x0 + w.x1) / 2), a, b, t: n3(X ? w.z1 - w.z0 : w.x1 - w.x0) }
  const next = { ...m, walls: [...m.walls.slice(0, i), ...part(s, a), ...part(b, e), ...m.walls.slice(i + 1)], openings: [...m.openings, o] }
  return kind === 'entry' ? setOpening(next, next.openings.length - 1, 'entry') : next
}

export const refresh = (m) => finish({ ...m, rooms: m.rooms, walls: m.walls })
