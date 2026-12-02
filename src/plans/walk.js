import { flight } from './furnish.js'

/*
 * Plans a visit: in through the front door, room by room, around the furniture, always looking at
 * something worth seeing. Pure data (no three.js): `sample(t)` is a function of 0..1, so scrolling
 * back retraces the visit exactly.
 */
const FINE = 0.12
const EYE = 1.58
const RANK = { hall: 1, living: 2, dining: 3, kitchen: 4, terrace: 5, study: 6, master: 7, bed: 8, wardrobe: 9, bath: 9, wc: 9, garage: 11 }

export function planWalk(model, footprints, opts = {}) {
  const B = model.bounds
  // big floors use a coarser grid, so planning stays instant
  const RES = Math.max(FINE, Math.sqrt(((B.x1 - B.x0 + 3) * (B.z1 - B.z0 + 3)) / 260000))
  const m = 1.6
  const ox = B.x0 - m
  const oz = B.z0 - m
  const nx = Math.ceil((B.x1 - B.x0 + 2 * m) / RES)
  const nz = Math.ceil((B.z1 - B.z0 + 2 * m) / RES)
  const N = nx * nz
  const solid = new Uint8Array(N)
  const fill = (x0, z0, x1, z1, v = 1) => {
    for (let k = Math.max(0, Math.floor((z0 - oz) / RES)); k <= Math.min(nz - 1, Math.floor((z1 - oz) / RES)); k++)
      for (let i = Math.max(0, Math.floor((x0 - ox) / RES)); i <= Math.min(nx - 1, Math.floor((x1 - ox) / RES)); i++) solid[k * nx + i] = v
  }
  for (const w of model.walls) fill(w.x0, w.z0, w.x1, w.z1)
  for (const o of model.openings) if (o.kind === 'window') o.axis === 'x' ? fill(o.a, o.at - 0.08, o.b, o.at + 0.08) : fill(o.at - 0.08, o.a, o.at + 0.08, o.b)
  for (const o of model.openings)
    if (o.kind === 'slider') {
      // glass either side of the open leaf
      const c = (o.a + o.b) / 2
      for (const [a, b] of [[o.a, c - 0.55], [c + 0.55, o.b]]) if (b > a) o.axis === 'x' ? fill(a, o.at - 0.06, b, o.at + 0.06) : fill(o.at - 0.06, a, o.at + 0.06, b)
    }
  const walls = solid.slice()
  for (const { f } of footprints) fill(...f)

  // clearance: distance (cells) to the nearest obstacle, by two-pass chamfer
  const dist = new Float32Array(N)
  for (let i = 0; i < N; i++) dist[i] = solid[i] ? 0 : 1e3
  const relax = (a, b, c) => (dist[a] = Math.min(dist[a], dist[b] + c))
  for (let k = 1; k < nz - 1; k++) for (let i = 1; i < nx - 1; i++) { const p = k * nx + i; relax(p, p - 1, 1); relax(p, p - nx, 1); relax(p, p - nx - 1, 1.41); relax(p, p - nx + 1, 1.41) }
  for (let k = nz - 2; k > 0; k--) for (let i = nx - 2; i > 0; i--) { const p = k * nx + i; relax(p, p + 1, 1); relax(p, p + nx, 1); relax(p, p + nx + 1, 1.41); relax(p, p + nx - 1, 1.41) }

  const cell = (x, z) => Math.max(0, Math.min(nz - 1, Math.floor((z - oz) / RES))) * nx + Math.max(0, Math.min(nx - 1, Math.floor((x - ox) / RES)))
  const pos = (c) => [ox + ((c % nx) + 0.5) * RES, oz + (Math.floor(c / nx) + 0.5) * RES]
  const clear = (c) => dist[c] * RES
  const inRoom = (r, x, z) => r.tiles.some((t) => x > t[0] && x < t[2] && z > t[1] && z < t[3])
  const sees = (x, z, X, Z) => {
    const n = Math.ceil(Math.hypot(X - x, Z - z) / RES)
    for (let i = 1; i < n; i++) if (walls[cell(x + ((X - x) * i) / n, z + ((Z - z) * i) / n)]) return false
    return true
  }

  // open door leaves: not an obstacle to walk round, but nothing to stand behind either
  const leaves = model.openings
    .filter((o) => (o.kind === 'door' || o.kind === 'entry') && o.b - o.a < 1.35)
    // which way a leaf swings is not certain from a drawing: keep clear of every way it could
    .flatMap((o) => {
      const l = o.b - o.a - 0.1
      return o.axis === 'x'
        ? [[o.a + 0.05, o.at, o.a + 0.05, o.at - l], [o.a + 0.05, o.at, o.a + 0.05, o.at + l], [o.b - 0.05, o.at, o.b - 0.05, o.at - l], [o.b - 0.05, o.at, o.b - 0.05, o.at + l]]
        : [[o.at, o.a + 0.05, o.at - l, o.a + 0.05], [o.at, o.a + 0.05, o.at + l, o.a + 0.05], [o.at, o.b - 0.05, o.at - l, o.b - 0.05], [o.at, o.b - 0.05, o.at + l, o.b - 0.05]]
    })
  const toLeaf = (x, z) => {
    let best = 9
    for (const [x0, z0, x1, z1] of leaves) {
      if (Math.abs(x - x0) > 3 || Math.abs(z - z0) > 3) continue
      const dx = x1 - x0
      const dz = z1 - z0
      const u = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)))
      best = Math.min(best, Math.hypot(x - x0 - dx * u, z - z0 - dz * u))
    }
    return best
  }
  /** 0..1: how much of the view straight ahead is taken up by something close (a wardrobe, a wall) */
  const blocked = (x, z, fx, fz) => {
    // nine rays across the whole width of the picture (the walkthrough lens is wide)
    const base = Math.atan2(fz - z, fx - x)
    let hits = 0
    for (let i = -4; i <= 4; i++)
      for (let d = 0.3; d < 1.6; d += 0.1) {
        const px = x + Math.cos(base + i * 0.26) * d
        const pz = z + Math.sin(base + i * 0.26) * d
        if (solid[cell(px, pz)] || toLeaf(px, pz) < 0.07) {
          hits += (1 - d / 1.7) * (i === 0 ? 2 : 1)
          break
        }
      }
    return hits / 5
  }


  /* ------------------------------ which rooms, in which order ------------------------------ */
  const roomAt = (x, z) => model.rooms.find((r) => inRoom(r, x, z))
  // rooms joined by a door or an opening, and through which one
  const links = new Map(model.rooms.map((r) => [r.id, []]))
  for (const o of model.openings) {
    if (o.kind === 'window') continue
    const c = (o.a + o.b) / 2
    const d = o.t / 2 + 0.3
    const [p, q] = o.axis === 'x' ? [roomAt(c, o.at - d), roomAt(c, o.at + d)] : [roomAt(o.at - d, c), roomAt(o.at + d, c)]
    if (!p || !q || p === q) continue
    links.get(p.id).push({ to: q, o, side: 1 }) // side: which way is "into q"
    links.get(q.id).push({ to: p, o, side: -1 })
  }
  const focusOf = (r) => {
    const [x0, z0, x1, z1] = r.rect
    const fs = footprints.filter((q) => q.room === r.id).map((q) => q.f)
    let fx = (x0 + x1) / 2
    let fz = (z0 + z1) / 2
    if (fs.length) {
      const a = fs.map((f) => (f[2] - f[0]) * (f[3] - f[1]))
      const s = a.reduce((p, q) => p + q, 0)
      fx = (fs.reduce((p, f, i) => p + ((f[0] + f[2]) / 2) * a[i], 0) / s) * 0.6 + fx * 0.4
      fz = (fs.reduce((p, f, i) => p + ((f[1] + f[3]) / 2) * a[i], 0) / s) * 0.6 + fz * 0.4
    }
    return [fx, fz]
  }
  const worth = (r) =>
    !(r.type === 'stairs' && r.id !== model.start && (opts.from || opts.to)) &&
    // cupboards smaller than a person can stand in are seen from the room they open off, not as stops of their own
    r.area >= (['store', 'wardrobe'].includes(r.type) ? 2.4 : 0.9) &&
    // a space that is most of the floor and has no name of its own is a reading that leaked: never tour it
    !(model.rooms.length > 4 && r.area > model.area * 0.42 && ['hall', 'terrace'].includes(r.type))

  const startRoom =
    (opts.from && (roomAt(...opts.from) || model.rooms.find((r) => r.type === 'stairs'))) ||
    (model.entry && roomAt(model.entry.x - model.entry.nx * 0.5, model.entry.z - model.entry.nz * 0.5)) ||
    model.rooms.find((r) => r.id === model.start) ||
    [...model.rooms].filter(worth).sort((p, q) => (RANK[p.type] || 9) - (RANK[q.type] || 9) || q.area - p.area)[0]
  if (!startRoom) return null

  // like a person showing a home: from the door through the living spaces, then each bedroom with its own bath
  // and dressing room, always to the nearest next room by the doors (never back and forth across the home)
  const hops = (from) => {
    const prev = new Map([[from.id, null]])
    const q = [from]
    for (let i = 0; i < q.length; i++)
      for (const l of links.get(q[i].id))
        if (!prev.has(l.to.id)) {
          prev.set(l.to.id, { from: q[i], l })
          q.push(l.to)
        }
    return prev
  }
  const PUBLIC = new Set(['hall', 'living', 'dining', 'kitchen', 'terrace', 'study', 'stairs'])
  const order = [startRoom]
  const enter = new Map() // room → the opening one comes in by
  const left = new Set(model.rooms.filter((r) => r !== startRoom && worth(r)).map((r) => r.id))
  let cur = startRoom
  while (left.size) {
    const tree = hops(cur)
    const dist = (r) => {
      let n = 0
      for (let k = tree.get(r.id); k; k = tree.get(k.from.id)) n++
      return tree.has(r.id) ? n : 99
    }
    const cands = model.rooms.filter((r) => left.has(r.id))
    const pub = cands.filter((r) => PUBLIC.has(r.type) && dist(r) < 99)
    // a bedroom's own bath and dressing room come right after it
    const own = !PUBLIC.has(cur.type) && cands.filter((r) => ['bath', 'wc', 'wardrobe'].includes(r.type) && links.get(cur.id).some((l) => l.to === r))
    const pool = own && own.length ? own : pub.length ? pub : cands
    const next = pool.sort((p, q) => dist(p) - dist(q) || (RANK[p.type] || 10) - (RANK[q.type] || 10) || q.area - p.area)[0]
    const way = tree.get(next.id)
    if (way) enter.set(next.id, way.l)
    order.push(next)
    left.delete(next.id)
    cur = next
  }
  /* ------------------------------ where to stand in each room ------------------------------ */
  const small = (r) => r.area < 6.5 || Math.min(r.rect[2] - r.rect[0], r.rect[3] - r.rect[1]) < 1.9
  const spotOf = (r) => {
    let [fx, fz] = focusOf(r)
    // in a small room look down its length from the door, not into the worktop or the wardrobe beside it
    const e = enter.get(r.id)
    if (e && small(r)) {
      const [x0, z0, x1, z1] = r.rect
      let [ex, ez] = [(x0 + x1) / 2, (z0 + z1) / 2]
      if (e.o.axis === 'x') ez = e.side > 0 ? z1 - 0.2 : z0 + 0.2
      else ex = e.side > 0 ? x1 - 0.2 : x0 + 0.2
      const has = footprints.some((q) => q.room === r.id)
      fx = has ? (fx + ex) / 2 : ex
      fz = has ? (fz + ez) / 2 : ez
    }
    const cx = (r.rect[0] + r.rect[2]) / 2
    const cz = (r.rect[1] + r.rect[3]) / 2
    const free = (x, z, leaf = 0.55, room = 0.3) => inRoom(r, x, z) && clear(cell(x, z)) >= room && toLeaf(x, z) > leaf
    const l = enter.get(r.id)
    let tries = []
    if (l && r.area < 2.4) {
      const c = (l.o.a + l.o.b) / 2
      const [x, z] = l.o.axis === 'x' ? [c, l.o.at - l.side * 0.75] : [l.o.at - l.side * 0.75, c]
      const [x2, z2] = l.o.axis === 'x' ? [c, l.o.at - l.side * 0.45] : [l.o.at - l.side * 0.45, c]
      const [ix, iz] = l.o.axis === 'x' ? [c, l.o.at + l.side * 0.6] : [l.o.at + l.side * 0.6, c]
      for (const [px, pz] of [[x, z], [x2, z2]]) if (clear(cell(px, pz)) >= 0.15) return { room: r, x: px, z: pz, fx: ix, fz: iz, small: true }
    }
    if (l) {
      // just inside the doorway one came through, a little further in for a large room
      const c = (l.o.a + l.o.b) / 2
      const n = l.side
      const [dx, dz] = l.o.axis === 'x' ? [0, n] : [n, 0]
      const [ox0, oz0] = l.o.axis === 'x' ? [c, l.o.at] : [l.o.at, c]
      const deep = small(r) ? [0.45, 0.6, 0.3] : [Math.min(1.6, 0.35 * Math.hypot(fx - ox0, fz - oz0) + 0.6), 0.9, 1.3, 2, 0.6]
      for (const d of deep)
        for (const side of [0, 0.25, -0.25, 0.5, -0.5, 0.85, -0.85]) {
          const x = ox0 + dx * d + (l.o.axis === 'x' ? side : 0)
          const z = oz0 + dz * d + (l.o.axis === 'x' ? 0 : side)
          tries.push([x, z])
        }
    }
    tries.push([(cx + fx) / 2, (cz + fz) / 2], [cx, cz])
    // the first place that is clear and sees the room openly; then the best of the rest
    for (const [lim, leaf, room] of [[0.1, 0.55, 0.5], [0.22, 0.5, 0.4], [0.35, 0.35, 0.3], [0.5, 0.2, 0.2], [2, 0, 0.12]])
      for (const [x, z] of tries) if (free(x, z, leaf, room) && sees(x, z, fx, fz) && blocked(x, z, fx, fz) < lim) return { room: r, x, z, fx, fz, small: small(r) }
    // somewhere free with a view, as close to the middle as possible
    let best = null
    for (let z = r.rect[1] + 0.3; z < r.rect[3] - 0.2; z += RES * 2)
      for (let x = r.rect[0] + 0.3; x < r.rect[2] - 0.2; x += RES * 2) {
        if (!free(x, z, 0.3) || !sees(x, z, fx, fz)) continue
        const score = -Math.hypot(x - cx, z - cz) - blocked(x, z, fx, fz) * 3
        if (!best || score > best.score) best = { x, z, score }
      }
    // a room filled by its furniture: stand in the doorway, just outside, and look in across it
    if (e && (!best || best.score < -2.5)) {
      const c = (e.o.a + e.o.b) / 2
      for (const d of [0.35, 0.6, 0.15]) {
        const [x, z] = e.o.axis === 'x' ? [c, e.o.at - e.side * d] : [e.o.at - e.side * d, c]
        if (clear(cell(x, z)) >= 0.18 && toLeaf(x, z) > 0.3) return { room: r, x, z, fx, fz, small: false }
      }
    }
    if (best) return { room: r, x: best.x, z: best.z, fx, fz, small: small(r) }
    // the doorway itself, as a last resort: one can always look into a room from its door
    if (e) {
      const c = (e.o.a + e.o.b) / 2
      const [x, z] = e.o.axis === 'x' ? [c, e.o.at + e.side * 0.1] : [e.o.at + e.side * 0.1, c]
      return { room: r, x, z, fx, fz, small: true }
    }
    return { room: r, x: cx, z: cz, fx, fz, small: small(r) }
  }
  // arriving up the stairs, the landing is passed through rather than toured
  /** The far side of a large room from where one first stood: the corners the first look could not reach. */
  const farSide = (s) => {
    let best = null
    const r = s.room
    for (let z = r.rect[1] + 0.4; z < r.rect[3] - 0.3; z += RES * 2)
      for (let x = r.rect[0] + 0.4; x < r.rect[2] - 0.3; x += RES * 2) {
        if (!inRoom(r, x, z) || clear(cell(x, z)) < 0.35 || toLeaf(x, z) < 0.4 || !sees(x, z, s.x, s.z)) continue
        const d = Math.hypot(x - s.x, z - s.z)
        if (d < 2.4) continue
        const score = d - blocked(x, z, s.x, s.z) * 3
        if (!best || score > best.score) best = { x, z, score }
      }
    return best
  }
  const visit = order.filter((r) => !(opts.from && r.type === 'stairs')).slice(0, 40).map(spotOf).filter(Boolean)
  if (!visit.length && !opts.to) return null

  const path = (from, to) => astar(from, to, nx, nz, dist, RES)
  const start = model.entry

  /* ---------------------------- camera samples ---------------------------- */
  const P = [] // { x, y, z, lx, ly, lz, room, stop }
  let wide = 0 // 0..1: a little more lens in small rooms
  const push = (x, y, z, lx, ly, lz, room, stop) => P.push({ x, y, z, lx, ly, lz, room, stop, wide })
  const cx = (B.x0 + B.x1) / 2
  const cz = (B.z0 + B.z1) / 2
  const span = Math.max(B.x1 - B.x0, B.z1 - B.z0)
  const aerial = { x: cx + span * 0.55, y: span * 0.95 + 2, z: cz + span * 0.8 }
  const door = start ? [start.x + start.nx * 1.15, start.z + start.nz * 1.15] : [visit[0].x, visit[0].z]
  const inside = start ? [start.x - start.nx * 2, start.z - start.nz * 2] : [visit[0].fx, visit[0].fz]
  const ease = (t) => t * t * (3 - 2 * t)
  /** from angle a towards b by k, the short way round */
  const turn = (a, b, k) => {
    let d = b - a
    while (d > Math.PI) d -= 2 * Math.PI
    while (d < -Math.PI) d += 2 * Math.PI
    return a + d * k
  }
  let here = door
  if (opts.from) {
    // coming up the stairs: the walk starts where the flight ends, eyes still on the way up
    here = opts.from
    const [dx, dz] = opts.fromDir || [1, 0]
    push(here[0], EYE, here[1], here[0] + dx * 2.4, EYE - 0.2, here[1] + dz * 2.4, null)
  } else {
    for (let i = 0; i < 10; i++) push(aerial.x, aerial.y, aerial.z, cx, 0, cz, null, 'aerial')
    for (let i = 1; i <= 34; i++) {
      const t = ease(i / 34)
      push(aerial.x + (door[0] - aerial.x) * t, aerial.y + (EYE - aerial.y) * t, aerial.z + (door[1] - aerial.z) * t, cx + (inside[0] - cx) * t, 1.35 * t, cz + (inside[1] - cz) * t, null)
    }
  }
  let look = [inside[0], inside[1]]
  for (const s of visit) {
    wide = 0
    let pts = path(cell(...here), cell(s.x, s.z))
    if (!pts) {
      // furniture closed every way round: go straight through the doorway into the room
      const e = enter.get(s.room.id)
      if (e) {
        const c = (e.o.a + e.o.b) / 2
        const before = e.o.axis === 'x' ? [c, e.o.at - e.side * 0.5] : [e.o.at - e.side * 0.5, c]
        const into = path(cell(...here), cell(...before))
        pts = [...(into || [cell(...before)]), cell(e.o.axis === 'x' ? c : e.o.at, e.o.axis === 'x' ? e.o.at : c)]
      }
    }
    if (pts) {
      const line = resample([here, ...pts.map(pos), [s.x, s.z]], 0.12)
      const L = line.length
      line.forEach(([x, z], i) => {
        // eyes on the way ahead while walking, turning to the room as one arrives in it; turns are made by angle, never through the camera
        const ahead = line[Math.min(L - 1, i + 14)]
        const toAhead = Math.hypot(ahead[0] - x, ahead[1] - z) > 0.05 ? Math.atan2(ahead[1] - z, ahead[0] - x) : null
        const last = P[P.length - 1]
        const was = Math.atan2(last.lz - last.z, last.lx - last.x)
        const toRoom = Math.atan2(s.fz - z, s.fx - x)
        const k0 = i ? ease(Math.min(1, i / 18)) : 0
        const k = ease(Math.max(0, Math.min(1, (i - (L - 22)) / 22)))
        let ang = turn(was, toAhead ?? toRoom, k0)
        ang = turn(ang, toRoom, k)
        push(x, EYE, z, x + Math.cos(ang) * 2.4, 1.3 - 0.2 * k, z + Math.sin(ang) * 2.4, k > 0.5 ? s.room.id : null)
      })
    } else continue // no way in on this drawing: better left out than flown into through a wall
    // stand still and take the room in: one slow turn from one side to the other and back
    wide = s.small ? 1 : 0
    const base = Math.atan2(s.fz - s.z, s.fx - s.x)
    const r = Math.max(2.4, Math.hypot(s.fx - s.x, s.fz - s.z))
    const swing = s.small ? 0.5 : s.room.area > 18 ? 1.05 : 0.85
    const n = s.small ? 22 : s.room.area > 18 ? 46 : 36
    for (let i = 0; i < n; i++) {
      const a = base + Math.sin((i / (n - 1)) * Math.PI * 2) * swing
      push(s.x, EYE, s.z, s.x + Math.cos(a) * r, 1.1, s.z + Math.sin(a) * r, s.room.id, i === 0 ? s.room.id : undefined)
    }
    here = [s.x, s.z]
    const back = !s.small && s.room.area > 13 && farSide(s)
    if (back) {
      const pts2 = path(cell(...here), cell(back.x, back.z))
      if (pts2) {
        const line = resample([here, ...pts2.map(pos), [back.x, back.z]], 0.12)
        const L = line.length
        line.forEach(([x, z], i) => {
          const last = P[P.length - 1]
          const was = Math.atan2(last.lz - last.z, last.lx - last.x)
          const toBack = Math.atan2(s.z - z, s.x - x)
          const k = ease(Math.min(1, i / Math.max(1, L - 1)))
          const ang = turn(was, toBack, k)
          push(x, EYE, z, x + Math.cos(ang) * 2.4, 1.15, z + Math.sin(ang) * 2.4, s.room.id)
        })
        const b0 = Math.atan2(s.z - back.z, s.x - back.x)
        for (let i = 0; i < 30; i++) {
          const a = b0 + Math.sin((i / 29) * Math.PI * 2) * 0.9
          push(back.x, EYE, back.z, back.x + Math.cos(a) * 2.4, 1.1, back.z + Math.sin(a) * 2.4, s.room.id)
        }
        here = [back.x, back.z]
      }
    }
    look = [s.fx, s.fz]
  }
  void look
  // on to the foot of the stairs, to go up
  if (opts.to) {
    const pts = path(cell(...here), cell(...opts.to))
    const line = resample([here, ...(pts ? pts.map(pos) : []), opts.to], 0.12)
    const L = line.length
    line.forEach(([x, z], i) => {
      const ahead = line[Math.min(L - 1, i + 14)]
      const last = P[P.length - 1]
      const was = Math.atan2(last.lz - last.z, last.lx - last.x)
      const toAhead = Math.hypot(ahead[0] - x, ahead[1] - z) > 0.05 ? Math.atan2(ahead[1] - z, ahead[0] - x) : was
      const up = Math.atan2(opts.toDir[1], opts.toDir[0])
      const k0 = i ? ease(Math.min(1, i / 18)) : 0
      const k = ease(Math.max(0, Math.min(1, (i - (L - 18)) / 18)))
      const ang = turn(turn(was, toAhead, k0), up, k)
      push(x, EYE, z, x + Math.cos(ang) * 2.4, 1.3 + 0.5 * k, z + Math.sin(ang) * 2.4, null)
    })
  }
  // round the corners, but never at the cost of brushing a wall
  smooth(P, ['x', 'z'], 4, 3, (q) => q.y < EYE + 0.02, (x, z) => clear(cell(x, z)) >= 0.2)
  // the gaze is smoothed as a direction (unwrapped angle), so it can never fold back through the camera
  // (aerial frames keep their own look: they aim at the whole home)
  let prevA = null
  for (const q of P) {
    const raw = Math.atan2(q.lz - q.z, q.lx - q.x)
    let a = raw
    if (prevA != null) {
      while (a - prevA > Math.PI) a -= 2 * Math.PI
      while (a - prevA < -Math.PI) a += 2 * Math.PI
    }
    q.ang = a
    q.far = q.y > EYE + 0.6
    prevA = a
  }
  smooth(P, ['ang', 'ly'], 10, 3, (q) => !q.far)
  for (const q of P) {
    if (q.far) continue
    q.lx = q.x + Math.cos(q.ang) * 2.4
    q.lz = q.z + Math.sin(q.ang) * 2.4
  }
  smooth(P, ['wide'], 9, 2)

  if (opts.raw) return { P, clearance: (q) => clear(cell(q.x, q.z)) }
  const last = P.length - 1
  const stops = []
  P.forEach((q, i) => {
    if (q.stop && q.stop !== 'aerial') stops.push({ id: q.stop, t: i / last, name: model.rooms.find((r) => r.id === q.stop).name })
  })
  return {
    stops,
    samples: P.length,
    seconds: P.length * 0.11,
    sample(t, out) {
      const f = Math.max(0, Math.min(1, t)) * last
      const i = Math.min(last - 1, Math.floor(f))
      const u = f - i
      const a = P[i]
      const b = P[i + 1]
      for (const k of ['x', 'y', 'z', 'lx', 'ly', 'lz', 'wide']) out[k] = a[k] + (b[k] - a[k]) * u
      out.room = (u < 0.5 ? a : b).room
      return out
    },
    /** minimum clearance along the way (metres) — used by tests */
    clearance: () => Math.min(...P.filter((q) => q.y < EYE + 0.02 && q.x > B.x0 + 0.3 && q.x < B.x1 - 0.3 && q.z > B.z0 + 0.3 && q.z < B.z1 - 0.3).map((q) => clear(cell(q.x, q.z)))),
  }
}

function smooth(P, keys, r, passes, ok, accept) {
  for (let p = 0; p < passes; p++) {
    const src = P.map((q) => keys.map((k) => q[k]))
    for (let i = 0; i < P.length; i++) {
      if (ok && !ok(P[i])) continue
      let w = 0
      const acc = keys.map(() => 0)
      for (let j = Math.max(0, i - r); j <= Math.min(P.length - 1, i + r); j++) {
        const g = r + 1 - Math.abs(i - j)
        w += g
        keys.forEach((_, n) => (acc[n] += src[j][n] * g))
      }
      const v = acc.map((x) => x / w)
      if (accept && !accept(...v)) continue
      keys.forEach((k, n) => (P[i][k] = v[n]))
    }
  }
}

function resample(pts, step) {
  const out = [pts[0]]
  let carry = 0
  for (let i = 1; i < pts.length; i++) {
    const [x0, z0] = pts[i - 1]
    const [x1, z1] = pts[i]
    const d = Math.hypot(x1 - x0, z1 - z0)
    let s = step - carry
    while (s <= d && d > 0) {
      out.push([x0 + ((x1 - x0) * s) / d, z0 + ((z1 - z0) * s) / d])
      s += step
    }
    carry = d - (s - step)
  }
  return out
}

/** Grid A* that prefers the middle of rooms and doorways; a little body width, less if the plan is tight. */
function astar(start, goal, nx, nz, dist, RES) {
  for (const body of [0.26, 0.16]) {
    const r = search(start, goal, nx, nz, dist, body / RES)
    if (r) return r
  }
  return null
}
function search(start, goal, nx, nz, dist, body) {
  const N = nx * nz
  const G = new Float32Array(N).fill(Infinity)
  const from = new Int32Array(N).fill(-1)
  const done = new Uint8Array(N)
  const heap = []
  const gx = goal % nx
  const gz = Math.floor(goal / nx)
  const h = (c) => Math.hypot((c % nx) - gx, Math.floor(c / nx) - gz)
  const up = (f, c) => {
    heap.push([f, c])
    let i = heap.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (heap[p][0] <= heap[i][0]) break
      ;[heap[p], heap[i]] = [heap[i], heap[p]]
      i = p
    }
  }
  const pop = () => {
    const top = heap[0]
    const end = heap.pop()
    if (heap.length) {
      heap[0] = end
      let i = 0
      for (;;) {
        let m = i
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c][0] < heap[m][0]) m = c
        if (m === i) break
        ;[heap[m], heap[i]] = [heap[i], heap[m]]
        i = m
      }
    }
    return top[1]
  }
  G[start] = 0
  up(h(start), start)
  const free = (c) => dist[c] >= body || (Math.hypot((c % nx) - (start % nx), Math.floor(c / nx) - Math.floor(start / nx)) < 6 && dist[c] > 0)
  while (heap.length) {
    const c = pop()
    if (c === goal) {
      const out = []
      for (let q = c; q !== -1; q = from[q]) out.push(q)
      return out.reverse()
    }
    if (done[c]) continue
    done[c] = 1
    const x = c % nx
    const z = Math.floor(c / nx)
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dz) || x + dx < 0 || x + dx >= nx || z + dz < 0 || z + dz >= nz) continue
        const n = (z + dz) * nx + x + dx
        if (done[n] || !free(n)) continue
        const cost = G[c] + Math.hypot(dx, dz) * (1 + 5 / (1 + dist[n]))
        if (cost < G[n]) {
          G[n] = cost
          from[n] = c
          up(cost + h(n), n)
        }
      }
  }
  return null
}

/** Samples → the walk object the scene uses (shared by one floor and a whole home). */
function makeWalk(P, stops) {
  const last = P.length - 1
  return {
    stops,
    samples: P.length,
    seconds: P.length * 0.11,
    sample(t, out) {
      const f = Math.max(0, Math.min(1, t)) * last
      const i = Math.min(last - 1, Math.floor(f))
      const u = f - i
      const a = P[i]
      const b = P[i + 1]
      for (const k of ['x', 'y', 'z', 'lx', 'ly', 'lz', 'wide']) out[k] = a[k] + (b[k] - a[k]) * u
      out.room = (u < 0.5 ? a : b).room
      out.level = (u < 0.5 ? a : b).level
      return out
    },
  }
}

/**
 * One visit through every floor of a home: each floor room by room, then along to the stairs, up the flight,
 * and on through the floor above. floors: [{ name, model, footprints }], at: [[dx, dz]] where each floor sits,
 * lift: height from one floor to the next.
 */
export function planTour(floors, at, lift) {
  const P = []
  const stops = []
  let from = null
  let fromDir = null
  for (let i = 0; i < floors.length; i++) {
    const f = floors[i]
    const up = floors[i + 1]
    const stairs = f.model.rooms.find((r) => r.type === 'stairs')
    const fl = stairs && up && up.model.rooms.some((r) => r.type === 'stairs') ? flight(stairs) : null
    const part = planWalk(f.model, f.footprints, { raw: true, from, fromDir, to: fl?.low, toDir: fl && [fl.high[0] - fl.low[0], fl.high[1] - fl.low[1]].map((v, _, a) => v / Math.hypot(...a)) })
    if (!part) break
    const [dx, dz] = at[i]
    const y = i * lift
    const first = P.length
    for (const q of part.P) {
      if (q.stop && q.stop !== 'aerial') stops.push({ id: `${i}:${q.stop}`, i: P.length, name: f.model.rooms.find((r) => r.id === q.stop).name, floor: i })
      P.push({ ...q, x: q.x + dx, z: q.z + dz, lx: q.lx + dx, lz: q.lz + dz, y: q.y + y, ly: q.ly + y, room: q.room && `${i}:${q.room}`, level: i })
    }
    // after the climb, the eyes turn from the stairs to where this floor's walk looks first
    if (i > 0) pivot(P, first, 14)
    if (!fl) break
    // turn to face up the flight before taking the first step
    turnInPlace(P, Math.atan2(fl.high[1] - fl.low[1], fl.high[0] - fl.low[0]), 16)
    // up the flight: rising with the steps, looking up the stairs, then level again at the top
    const [ax, az] = [fl.low[0] + dx, fl.low[1] + dz]
    const [bx, bz] = [fl.high[0] + dx, fl.high[1] + dz]
    const len = Math.hypot(bx - ax, bz - az)
    const n = Math.max(24, Math.round((len / 0.12) * 1.5))
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len]
    const ease = (t) => t * t * (3 - 2 * t)
    for (let k = 1; k <= n; k++) {
      const t = k / n
      const e = ease(t)
      const yy = y + 1.58 + lift * e
      const pitch = Math.sin(Math.PI * t) * 0.9
      P.push({ x: ax + (bx - ax) * e, z: az + (bz - az) * e, y: yy, lx: ax + (bx - ax) * e + ux * 2.4, lz: az + (bz - az) * e + uz * 2.4, ly: yy + pitch - 0.1, wide: 0, room: null, level: e > 0.6 ? i + 1 : i })
    }
    // the next floor starts here, in its own coordinates
    const [nx, nz] = at[i + 1]
    from = [bx - nx, bz - nz]
    fromDir = [ux, uz]
  }
  if (P.length < 2) return null
  const last = P.length - 1
  return makeWalk(P, stops.map((s) => ({ ...s, t: s.i / last })))
}

const shortTurn = (a, b, k) => {
  let d = b - a
  while (d > Math.PI) d -= 2 * Math.PI
  while (d < -Math.PI) d += 2 * Math.PI
  return a + d * k
}
const angleOf = (q) => Math.atan2(q.lz - q.z, q.lx - q.x)
/** Stand still and turn to face a direction. */
function turnInPlace(P, to, n) {
  const q = P[P.length - 1]
  const a0 = angleOf(q)
  for (let k = 1; k <= n; k++) {
    const t = k / n
    const a = shortTurn(a0, to, t * t * (3 - 2 * t))
    P.push({ ...q, stop: undefined, lx: q.x + Math.cos(a) * 2.4, lz: q.z + Math.sin(a) * 2.4, ly: q.ly + (q.y + 0.2 - q.ly) * t })
  }
}
/** Ease the gaze of the samples from index i on out of the direction of the sample before them. */
function pivot(P, i, n) {
  const a0 = angleOf(P[i - 1])
  for (let k = 0; k < n && i + k < P.length; k++) {
    const q = P[i + k]
    const t = (k + 1) / (n + 1)
    const a = shortTurn(a0, angleOf(q), t * t * (3 - 2 * t))
    const d = Math.hypot(q.lx - q.x, q.lz - q.z) || 2.4
    q.lx = q.x + Math.cos(a) * d
    q.lz = q.z + Math.sin(a) * d
  }
}
