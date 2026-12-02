/*
 * A floor drawn with stairs leads somewhere. When only that floor was given, this suggests the floor above:
 * the same outer walls and the same structure (walls above walls, as houses are built), the stairs in the same
 * place, and rooms that belong upstairs: bedrooms, baths, a family lounge, a landing and open terraces over the
 * garage or porch.
 */
const NAMES = { master: 'Master bedroom', bed: 'Bedroom', bath: 'Bathroom', living: 'Family lounge', study: 'Study', hall: 'Landing', terrace: 'Terrace', stairs: 'Stairs', store: 'Store', wardrobe: 'Dressing room' }

export const hasStairs = (m) => m.rooms.some((r) => r.type === 'stairs')

export function suggestUpper(m) {
  if (!hasStairs(m)) return null
  const rooms = m.rooms.map((r) => ({ ...r, tiles: r.tiles.map((t) => [...t]), rect: [...r.rect] }))
  const living = rooms.filter((r) => r.type === 'living').sort((a, b) => b.area - a.area)[0]
  let landing = false
  for (const r of rooms) {
    const t = r.type
    if (t === 'stairs' || t === 'store' || t === 'wardrobe') continue
    if (t === 'garage' || t === 'terrace') r.type = 'terrace'
    else if (t === 'bath' || t === 'wc' || t === 'laundry') r.type = 'bath'
    else if (r === living) r.type = 'living'
    else if (t === 'hall') r.type = landing ? 'hall' : ((landing = true), 'hall')
    else if (t === 'living' || t === 'dining' || t === 'kitchen' || t === 'study' || t === 'bed' || t === 'master') r.type = r.area >= 8.5 ? 'bed' : r.area >= 4.5 ? 'study' : 'store'
  }
  const beds = rooms.filter((r) => r.type === 'bed').sort((a, b) => b.area - a.area)
  if (beds[0]) beds[0].type = 'master'
  // names: "Bedroom 2", "Bathroom 2"… in size order
  const count = {}
  for (const r of [...rooms].sort((a, b) => b.area - a.area)) {
    const n = NAMES[r.type] || 'Room'
    count[n] = (count[n] || 0) + 1
    r.name = n + (count[n] > 1 ? ` ${count[n]}` : '')
    if (r.type === 'hall' && r.name === 'Landing 2') r.name = 'Hall'
  }

  const at = (x, z) => rooms.find((r) => r.tiles.some((t) => x > t[0] && x < t[2] && z > t[1] && z < t[3]))
  const sides = (axis, at0, c, half) => (axis === 'x' ? [at(c, at0 - half), at(c, at0 + half)] : [at(at0 - half, c), at(at0 + half, c)])
  const open = (r) => !r || r.type === 'terrace'
  // walls round a terrace that face the outside become glass balustrades; walls between rooms stay
  const walls = m.walls.map((w) => {
    const X = w.x1 - w.x0 >= w.z1 - w.z0
    const t = X ? w.z1 - w.z0 : w.x1 - w.x0
    const mid = X ? (w.z0 + w.z1) / 2 : (w.x0 + w.x1) / 2
    const len = X ? w.x1 - w.x0 : w.z1 - w.z0
    let rail = 0
    let n = 0
    for (let k = 0.1; k < 1; k += 0.2) {
      const c = (X ? w.x0 : w.z0) + len * k
      const [p, q] = sides(X ? 'x' : 'z', mid, c, t / 2 + 0.25)
      if (!p && !q) continue
      n++
      if (open(p) && open(q)) rail++
    }
    return n && rail >= n * 0.6 ? { ...w, kind: 'rail' } : { ...w }
  })
  const openings = []
  for (const o of m.openings) {
    const c = (o.a + o.b) / 2
    const [p, q] = sides(o.axis, o.at, c, o.t / 2 + 0.25)
    if (open(p) && open(q)) continue // no glass in a balustrade
    let kind = o.kind
    if (kind === 'entry') kind = 'window' // no front door upstairs
    const priv = (x) => ['master', 'bed', 'bath', 'study'].includes(x?.type)
    if (kind === 'open' && p && q && (priv(p) || priv(q))) {
      // bedrooms and baths are closed rooms upstairs: an open passage below becomes a wall with a door
      const t = Math.max(0.1, o.t) / 2
      const wide = o.b - o.a
      const d0 = c - Math.min(0.45, wide / 2)
      const d1 = c + Math.min(0.45, wide / 2)
      for (const [a, b] of [[o.a, d0], [d1, o.b]]) if (b - a > 0.05) walls.push(o.axis === 'x' ? { x0: a, x1: b, z0: o.at - t, z1: o.at + t, kind: 'wall' } : { x0: o.at - t, x1: o.at + t, z0: a, z1: b, kind: 'wall' })
      openings.push({ ...o, kind: 'door', a: d0, b: d1 })
      continue
    }
    if (['door', 'open', 'entry'].includes(o.kind) && (p?.type === 'terrace') !== (q?.type === 'terrace') && p && q) kind = o.b - o.a > 1.2 ? 'slider' : 'door' // out onto the terrace
    else if ((!p || !q) && kind === 'slider') kind = 'window'
    openings.push({ ...o, kind, out: undefined })
  }
  // a terrace edge with nothing built on it gets a balustrade
  for (const r of rooms.filter((q) => q.type === 'terrace')) {
    const [x0, z0, x1, z1] = r.rect
    for (const [axis, at0, a, b, out] of [['x', z0, x0, x1, -1], ['x', z1, x0, x1, 1], ['z', x0, z0, z1, -1], ['z', x1, z0, z1, 1]]) {
      const c = (a + b) / 2
      const probe = axis === 'x' ? at(c, at0 + out * 0.3) : at(at0 + out * 0.3, c)
      const built = walls.some((w) => (axis === 'x' ? Math.abs((w.z0 + w.z1) / 2 - at0) < 0.3 && w.x0 < c && w.x1 > c : Math.abs((w.x0 + w.x1) / 2 - at0) < 0.3 && w.z0 < c && w.z1 > c))
      if (!probe && !built && b - a > 0.6) walls.push(axis === 'x' ? { x0: a, x1: b, z0: at0 - 0.03, z1: at0 + 0.03, kind: 'rail' } : { x0: at0 - 0.03, x1: at0 + 0.03, z0: a, z1: b, kind: 'rail' })
    }
  }
  const stairs = rooms.find((r) => r.type === 'stairs')
  return { ...m, rooms, walls, openings, entry: null, start: stairs?.id, upper: true, area: Math.round(rooms.filter((r) => r.type !== 'terrace').reduce((a, r) => a + r.area, 0)), suggested: true }
}
