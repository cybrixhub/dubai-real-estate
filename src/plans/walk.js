/*
 * Plans a visit: in through the front door, room by room, around the furniture, always looking at
 * something worth seeing. Pure data (no three.js): `sample(t)` is a function of 0..1, so scrolling
 * back retraces the visit exactly.
 */
const RES = 0.12
const EYE = 1.58
const RANK = { hall: 1, living: 2, dining: 3, kitchen: 4, terrace: 5, study: 6, master: 7, bed: 8, wardrobe: 9, bath: 9, wc: 9, garage: 11 }

export function planWalk(model, footprints) {
  const B = model.bounds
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

  /** 0..1: how much of the view straight ahead is taken up by something close (a wardrobe, a wall) */
  const blocked = (x, z, fx, fz) => {
    const base = Math.atan2(fz - z, fx - x)
    let hits = 0
    for (let i = -3; i <= 3; i++)
      for (let d = 0.35; d < 1.15; d += 0.1)
        if (solid[cell(x + Math.cos(base + i * 0.17) * d, z + Math.sin(base + i * 0.17) * d)]) {
          hits += 1 - d / 1.4
          break
        }
    return hits / 5
  }

  // where to stand in each room, and what to look at
  const spots = new Map()
  for (const r of model.rooms) {
    if (['store', 'laundry', 'stairs'].includes(r.type) && r.id !== model.start) continue
    if (r.area < (r.type === 'wardrobe' ? 4.2 : 2.2)) continue
    const [x0, z0, x1, z1] = r.rect
    const fs = footprints.filter((q) => q.room === r.id).map((q) => q.f)
    let fx = (x0 + x1) / 2
    let fz = (z0 + z1) / 2
    if (fs.length) {
      const a = fs.map((f) => (f[2] - f[0]) * (f[3] - f[1]))
      const s = a.reduce((p, q) => p + q, 0)
      fx = fs.reduce((p, f, i) => p + ((f[0] + f[2]) / 2) * a[i], 0) / s
      fz = fs.reduce((p, f, i) => p + ((f[1] + f[3]) / 2) * a[i], 0) / s
      fx = fx * 0.7 + ((x0 + x1) / 2) * 0.3
      fz = fz * 0.7 + ((z0 + z1) / 2) * 0.3
    }
    let best = null
    for (let z = z0 + 0.3; z < z1 - 0.2; z += RES * 2)
      for (let x = x0 + 0.3; x < x1 - 0.2; x += RES * 2) {
        const c = cell(x, z)
        const cl = clear(c)
        if (cl < 0.22 || !inRoom(r, x, z) || !sees(x, z, fx, fz)) continue
        const score = Math.min(3.9, Math.hypot(x - fx, z - fz)) + Math.min(0.75, cl) * 2.4 - blocked(x, z, fx, fz) * 2.6
        if (!best || score > best.score) best = { x, z, score }
      }
    // a small room is seen from its doorway, the way one looks into it in life
    const small = r.area < 6.5 || Math.min(x1 - x0, z1 - z0) < 1.9
    if (small)
      for (const o of model.openings) {
        if (o.kind !== 'door' && o.kind !== 'open') continue
        const m = (o.a + o.b) / 2
        for (const s of [1, -1]) {
          const [x, z] = o.axis === 'x' ? [m, o.at + s * 0.16] : [o.at + s * 0.16, m]
          if (!inRoom(r, ...(o.axis === 'x' ? [x, z + s * 0.2] : [x + s * 0.2, z])) || clear(cell(x, z)) < 0.2 || !sees(x, z, fx, fz)) continue
          const score = Math.hypot(x - fx, z - fz) * 1.5 + 1 - blocked(x, z, fx, fz) * 2.6
          if (!best || score > best.score) best = { x, z, score }
        }
      }
    if (best) spots.set(r.id, { room: r, x: best.x, z: best.z, fx, fz, small })
  }
  if (!spots.size) return null

  const path = (from, to) => astar(from, to, nx, nz, dist)

  // order of the visit: public rooms first, then the private wing; always the nearest next
  const start = model.entry
  let at
  const visit = []
  const left = new Set(spots.keys())
  const first = model.entry ? [...spots.values()].find((s) => inRoom(s.room, model.entry.x - model.entry.nx * 0.5, model.entry.z - model.entry.nz * 0.5)) : spots.get(model.start) || [...spots.values()].sort((a, b) => (RANK[a.room.type] || 9) - (RANK[b.room.type] || 9))[0]
  at = start ? [start.x - start.nx * 0.6, start.z - start.nz * 0.6] : [first.x, first.z]
  if (first) {
    visit.push(first)
    left.delete(first.room.id)
    at = [first.x, first.z]
  }
  while (left.size && visit.length < 12) {
    let pick = null
    for (const id of left) {
      const s = spots.get(id)
      const rank = RANK[s.room.type] || 10
      const group = rank <= 5 ? 0 : rank <= 10 ? 8 : 20
      const cost = group + Math.hypot(s.x - at[0], s.z - at[1]) + (rank === 9 ? (Math.hypot(s.x - at[0], s.z - at[1]) < 5 ? -1 : 3) : rank * 0.25)
      if (!pick || cost < pick.cost) pick = { s, cost }
    }
    visit.push(pick.s)
    left.delete(pick.s.room.id)
    at = [pick.s.x, pick.s.z]
  }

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
  for (let i = 0; i < 10; i++) push(aerial.x, aerial.y, aerial.z, cx, 0, cz, null, 'aerial')
  for (let i = 1; i <= 34; i++) {
    const t = ease(i / 34)
    push(aerial.x + (door[0] - aerial.x) * t, aerial.y + (EYE - aerial.y) * t, aerial.z + (door[1] - aerial.z) * t, cx + (inside[0] - cx) * t, 1.35 * t, cz + (inside[1] - cz) * t, null)
  }
  let here = door
  for (const s of visit) {
    wide = 0
    const pts = path(cell(...here), cell(s.x, s.z))
    if (pts) {
      const line = resample([here, ...pts.map(pos), [s.x, s.z]], 0.14)
      line.forEach(([x, z], i) => {
        const ahead = line[Math.min(line.length - 1, i + 11)]
        const arrived = inRoom(s.room, x, z) || i > line.length - 10
        const ax = ahead[0] - x
        const az = ahead[1] - z
        const al = Math.hypot(ax, az) || 1
        // glance ahead while walking; settle on the room's focus once inside it
        if (arrived) push(x, EYE, z, s.fx, 1.05, s.fz, s.room.id)
        else push(x, EYE, z, x + (ax / al) * 2.2, 1.35, z + (az / al) * 2.2, null)
      })
    } else {
      // a room with no doorway drawn: lift over the walls instead of walking through them
      for (let i = 1; i <= 26; i++) {
        const t = ease(i / 26)
        push(here[0] + (s.x - here[0]) * t, EYE + Math.sin(Math.PI * t) * (model.height + 1.6), here[1] + (s.z - here[1]) * t, s.fx, 0.9, s.fz, t > 0.8 ? s.room.id : null)
      }
    }
    // a slow look around
    wide = s.small ? 1 : 0
    const base = Math.atan2(s.fz - s.z, s.fx - s.x)
    const r = Math.max(1.6, Math.hypot(s.fx - s.x, s.fz - s.z))
    const n = s.room.area > 9 ? 22 : 13
    for (let i = 0; i < n; i++) {
      const a = base + Math.sin((i / (n - 1)) * Math.PI * 2) * (s.small ? 0.16 : 0.3)
      push(s.x, EYE, s.z, s.x + Math.cos(a) * r, 1.05, s.z + Math.sin(a) * r, s.room.id, i === 0 ? s.room.id : undefined)
    }
    here = [s.x, s.z]
  }
  // round the corners, but never at the cost of brushing a wall
  smooth(P, ['x', 'z'], 3, 2, (q) => q.y < EYE + 0.02, (x, z) => clear(cell(x, z)) >= 0.2)
  smooth(P, ['lx', 'ly', 'lz'], 7, 3)
  smooth(P, ['wide'], 9, 2)

  const last = P.length - 1
  const stops = []
  P.forEach((q, i) => {
    if (q.stop && q.stop !== 'aerial') stops.push({ id: q.stop, t: i / last, name: model.rooms.find((r) => r.id === q.stop).name })
  })
  return {
    stops,
    samples: P.length,
    seconds: P.length * 0.105,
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
function astar(start, goal, nx, nz, dist) {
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
