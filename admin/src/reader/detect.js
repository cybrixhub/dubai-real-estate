import { finish, lengthFromLabel, ROOM_TYPES, sizeFromLabel, tidyLabel, typeFromLabel } from '../../../src/plans/model.js'
import { rasterLines, trimGlass, wallsFromLines } from './lines.js'

/*
 * Reads a drawn floor plan (pixels) and returns the plan model. Pure and synchronous: runs in a worker.
 *   1. ink → thick, straight strokes = walls            4. flood fill = rooms
 *   2. gaps in a wall line = windows (thin lines in      5. printed labels (PDF) or size = room types
 *      the gap) or doors (nothing / a swing in it)       6. largest rectangle per room, for furnishing
 *   3. keep the biggest connected drawing
 */
const CELL = 0.05

/** → the best reading of one drawing. Several ways of drawing walls are tried; the one that explains the sheet best wins. */
export function detectPlan(job) {
  const { w, h } = job
  const ink = inkOf(job, false)
  const ways = []
  const outline = (lines, colour) => {
    const r = wallsFromLines(lines, { mPerPx: job.mPerPx, colour })
    if (r.segs.length > 5) ways.push({ ...r, outline: true })
  }
  if (job.lines?.length > 30) {
    outline(job.lines, false)
    if (job.lines.some((l) => !l[4])) outline(job.lines, true)
  }
  let best = null
  let problem = 'no-walls'
  const attempt = (way) => {
    try {
      const m = fitted(job, ink, way)
      if (!best || m.quality > best.quality) best = m
    } catch (e) {
      if (e.message === 'no-rooms') problem = 'no-rooms'
    }
  }
  ways.forEach(attempt)
  // exact CAD lines that already explain the sheet need no second opinion
  if (!best || best.quality < 0.8) {
    attempt({ solid: true })
    if (!best || best.quality < 0.6) {
      if (!job.lines?.length) {
        ways.length = 0
        outline(rasterLines(inkOf(job, true), w, h, Math.max(4, Math.round(Math.max(w, h) / 420))), true)
        outline(rasterLines(ink, w, h, Math.max(4, Math.round(Math.max(w, h) / 420))), true)
        ways.forEach(attempt)
      }
      if (!best || best.quality < 0.45) attempt({ solid: true, closed: true })
    }
  }
  if (!best) throw new Error(problem)
  if (best.quality < 0.2) throw new Error('unclear')
  return best
}

/** Where the separate drawings on a sheet are: [[x0, y0, x1, y1]…] in pixels, the biggest first. */
export function findDrawings(job) {
  const ink = inkOf(job, false)
  const sets = []
  if (job.lines?.length > 30) sets.push(wallsFromLines(job.lines, { mPerPx: job.mPerPx }).segs)
  try {
    sets.push(solidWalls(ink, job.w, job.h, job.mPerPx, false))
  } catch {
    /* nothing solid on this sheet */
  }
  if (!job.lines?.length) sets.push(wallsFromLines(rasterLines(inkOf(job, true), job.w, job.h), {}).segs)
  const out = []
  for (const set of sets) {
    if (set.length < 4) continue
    const thick = median(set.map((s) => s.t))
    const groups = clusters(join(set, thick), thick * 9)
    const top = groups[0]?.len || 0
    for (const g of groups) {
      if (g.len < top * 0.18 || g.segs.length < 5) continue
      const b = [Math.min(...g.segs.map((s) => s.x0)), Math.min(...g.segs.map((s) => s.y0)), Math.max(...g.segs.map((s) => s.x1)), Math.max(...g.segs.map((s) => s.y1))]
      const [bw, bh] = [b[2] - b[0], b[3] - b[1]]
      if (Math.min(bw, bh) < Math.max(job.w, job.h) * 0.06 || Math.max(bw, bh) / Math.min(bw, bh) > 9) continue
      const area = (q) => (q[2] - q[0]) * (q[3] - q[1])
      const same = out.find((q) => {
        const ix = Math.min(q.box[2], b[2]) - Math.max(q.box[0], b[0])
        const iy = Math.min(q.box[3], b[3]) - Math.max(q.box[1], b[1])
        return ix > 0 && iy > 0 && ix * iy > 0.45 * Math.min(area(q.box), area(b))
      })
      if (same) same.box = [Math.min(same.box[0], b[0]), Math.min(same.box[1], b[1]), Math.max(same.box[2], b[2]), Math.max(same.box[3], b[3])]
      else out.push({ box: b, len: g.len })
    }
  }
  return out.sort((p, q) => (q.box[2] - q.box[0]) * (q.box[3] - q.box[1]) - (p.box[2] - p.box[0]) * (p.box[3] - p.box[1])).slice(0, 8).map((q) => q.box)
}

function inkOf({ data, w, h }, neutral) {
  const ink = new Uint8Array(w * h)
  for (let i = 0, p = 0; i < ink.length; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2]
    const a = data[p + 3] / 255
    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) * a + 255 * (1 - a)
    if (l < (neutral ? 190 : 178) && !(neutral && Math.max(r, g, b) - Math.min(r, g, b) > 48)) ink[i] = 1
  }
  return ink
}

/** Read once, compare with the printed sizes, and read again at the true scale. */
function fitted(job, ink, way) {
  const model = detect({ ...job, ink, way })
  if (!job.mPerPx && !job.widthM && model.fit && Math.abs(model.fit - 1) > 0.02 && model.fit > 0.15 && model.fit < 6) {
    try {
      const again = detect({ ...job, ink, way, scaleHint: model.scale * model.fit })
      return { ...again, sized: true }
    } catch {
      return model
    }
  }
  // a sheet printed at another size than its "1:100" says: the sizes written in the rooms win
  if (job.mPerPx && model.fitRooms && Math.abs(Math.log(model.fitRooms)) > 0.14 && model.rooms.filter((r) => r.size).length > 2) {
    try {
      return { ...detect({ ...job, ink, way, mPerPx: job.mPerPx * model.fitRooms }), sized: true }
    } catch {
      return model
    }
  }
  return { ...model, sized: !!model.fit || !!job.mPerPx }
}

/** Solid strokes: opening first wipes out hatching, dimension lines, text and furniture. */
function solidWalls(ink, w, h, mPerPx, closed) {
  const solid = [1, 2, 3].map((r) => strokes(open(ink, w, h, r), w, h))
  const [s1, s2, s3] = solid.map((s) => score(s, w, h))
  // a printed scale tells how thick a wall must be (thin partitions are ~90 mm)
  const byScale = mPerPx ? Math.max(1, Math.min(6, Math.floor(((0.085 / mPerPx - 1) / 2) * 0.85))) : 0
  let best = byScale ? solid[byScale - 1] || strokes(open(ink, w, h, byScale), w, h) : s3 > s2 * 0.8 && s3 > s1 * 0.4 ? solid[2] : s2 > s1 * 0.4 ? solid[1] : solid[0]
  if (closed)
    for (const r of [2, 4, 6]) {
      const c = strokes(open(close(ink, w, h, r), w, h, 1), w, h)
      if (score(c, w, h) > score(best, w, h) * 1.25) best = c
    }
  return best
}

function detect({ ink, way, w, h, mPerPx = 0, widthM = 0, scaleHint = 0, labels = [] }) {
  let segs = way.outline ? way.segs.map((s) => ({ ...s })) : solidWalls(ink, w, h, mPerPx, way.closed)
  if (segs.length < 4) throw new Error('no-walls')

  let thick = median(segs.map((s) => s.t))
  segs = clusters(join(segs, thick), scaleHint || mPerPx ? 3.6 / (scaleHint || mPerPx) : thick * 24)[0].segs
  // islands of furniture: short pieces that touch nothing
  const parts = clusters(segs, way.outline ? way.main * 6 : 1e9)
  const total = parts.reduce((a, g) => a + g.len, 0)
  segs = parts.filter((g) => g.len > total * 0.03 || g.segs.length > 5).flatMap((g) => g.segs)
  if (segs.length < 4) throw new Error('no-walls')
  if (way.outline) segs = trimGlass(segs)
  thick = median(segs.map((s) => s.t))
  const X0 = Math.min(...segs.map((s) => s.x0))
  const X1 = Math.max(...segs.map((s) => s.x1))
  const Z0 = Math.min(...segs.map((s) => s.y0))
  const Z1 = Math.max(...segs.map((s) => s.y1))
  let scale = mPerPx || scaleHint
  if (widthM) scale = widthM / (X1 - X0)
  if (!scale) scale = (way.outline ? 0.2 : 0.14) / thick
  if ((X1 - X0) * scale > 200) scale = 200 / (X1 - X0)
  if ((X1 - X0) * scale < 3) scale = 3 / (X1 - X0)

  const gaps = findGaps(segs, ink, w, h, thick, scale, way.outline)
  const M = (v, o) => +((v - o) * scale).toFixed(3)
  // glass drawn inside a wall is a window exactly where it was drawn
  const panes = segs.filter((s) => s.glass).map((s) => ({ kind: 'window', glass: true, axis: s.dir ? 'z' : 'x', at: mid(s), a: lo(s), b: hi(s), t: s.t }))
  let walls = segs.filter((s) => !s.glass).map((s) => ({ x0: M(s.x0, X0), x1: M(s.x1, X0), z0: M(s.y0, Z0), z1: M(s.y1, Z0), kind: 'wall' }))
  let openings = [...gaps, ...panes].map((g) => ({ kind: g.kind, glass: g.glass, axis: g.axis, at: g.axis === 'x' ? M(g.at, Z0) : M(g.at, X0), a: g.axis === 'x' ? M(g.a, X0) : M(g.a, Z0), b: g.axis === 'x' ? M(g.b, X0) : M(g.b, Z0), t: Math.max(0.1, +(g.t * scale).toFixed(3)) }))

  // what is already solid wall is not an opening: cut each opening back to what is really open
  openings = openings.flatMap((o) => {
    let parts = [[o.a, o.b]]
    for (const q of walls) {
      const [c0, c1, a, b] = o.axis === 'x' ? [q.z0, q.z1, q.x0, q.x1] : [q.x0, q.x1, q.z0, q.z1]
      if (Math.min(c1, o.at + o.t / 2) - Math.max(c0, o.at - o.t / 2) < o.t * 0.5) continue
      parts = parts.flatMap(([s, e]) => (b <= s || a >= e ? [[s, e]] : [[s, a], [b, e]].filter(([x, y]) => y - x > 0.3)))
    }
    return parts.map(([a, b]) => ({ ...o, a, b }))
  })
  // a window found both as glass and as a gap is one window
  openings = openings.filter((o, i) => !openings.some((q, k) => k !== i && q.axis === o.axis && Math.abs(q.at - o.at) < 0.3 && Math.min(q.b, o.b) - Math.max(q.a, o.a) > 0.5 * (o.b - o.a) && (q.glass && !o.glass ? true : q.glass === o.glass && (q.b - q.a > o.b - o.a || (q.b - q.a === o.b - o.a && k < i)))))
  // a doorway set back in a niche is found twice, on both lines of the niche: keep the narrower
  openings = openings.filter(
    (o) =>
      o.kind !== 'door' ||
      !openings.some((q) => {
        if (q === o || q.kind !== 'door' || q.axis !== o.axis || Math.abs(q.at - o.at) < 0.12 || Math.abs(q.at - o.at) > 0.8) return false
        const over = Math.min(q.b, o.b) - Math.max(q.a, o.a)
        const [lq, lo] = [q.b - q.a, o.b - o.a]
        return over > Math.min(lq, lo) * 0.7 && (lq < lo - 0.01 || (Math.abs(lq - lo) <= 0.01 && q.at < o.at))
      })
  )
  // a short stub that leads nowhere is furniture, not a wall
  const ends = (q) => (q.x1 - q.x0 > q.z1 - q.z0 ? [[q.x0, (q.z0 + q.z1) / 2], [q.x1, (q.z0 + q.z1) / 2]] : [[(q.x0 + q.x1) / 2, q.z0], [(q.x0 + q.x1) / 2, q.z1]])
  const held = (q, [x, z]) =>
    walls.some((o) => o !== q && x > o.x0 - 0.16 && x < o.x1 + 0.16 && z > o.z0 - 0.16 && z < o.z1 + 0.16) ||
    openings.some((o) => (o.axis === 'x' ? x > o.a - 0.2 && x < o.b + 0.2 && Math.abs(z - o.at) < 0.3 : z > o.a - 0.2 && z < o.b + 0.2 && Math.abs(x - o.at) < 0.3))
  const stub = (q) => way.outline && Math.max(q.x1 - q.x0, q.z1 - q.z0) < 1 && !ends(q).every((e) => held(q, e))
  walls = walls.filter((q) => !stub(q))
  const marks = labels.map((l) => ({ ...l, x: M(l.x, X0), z: M(l.y, Z0), type: typeFromLabel(l.text) })).filter((l) => l.type)
  const sizes = labels.map((l) => ({ x: M(l.x, X0), z: M(l.y, Z0), size: sizeFromLabel(l.text) })).filter((l) => l.size)
  for (const m of marks) {
    m.label = tidyLabel(m.text)
    // the size is printed right under (or over) the name
    const near = sizes.filter((q) => Math.abs(q.x - m.x) < 0.9 && Math.abs(q.z - m.z) < 0.8).sort((a, b) => Math.abs(a.z - m.z) - Math.abs(b.z - m.z))[0]
    if (near) m.size = near.size
  }
  // a washer and a dryer make a laundry of whatever the room is called
  const machines = labels.filter((l) => /^[WD]$/i.test(l.text.trim())).map((l) => ({ x: M(l.x, X0), z: M(l.y, Z0) }))
  for (const s of way.stairs || []) {
    const [x, z] = [M(s.x, X0), M(s.y, Z0)]
    if (!marks.some((m) => m.type === 'stairs' && Math.hypot(m.x - x, m.z - z) < 2.5)) marks.push({ x, z, type: 'stairs', label: 'Stairs', drawn: true })
  }
  const { rooms, inside, cuts } = findRooms(walls, openings, marks, machines, (X1 - X0) * scale, (Z1 - Z0) * scale)
  if (!rooms.length) throw new Error('no-rooms')

  // strokes that enclose nothing (dimension lines, roofs, fences) are not part of the home
  const beside = (q) => {
    const X = q.x1 - q.x0 > q.z1 - q.z0
    const n = Math.max(3, Math.ceil((X ? q.x1 - q.x0 : q.z1 - q.z0) / 0.2))
    for (let i = 0; i <= n; i++) {
      const u = X ? q.x0 + ((q.x1 - q.x0) * i) / n : q.z0 + ((q.z1 - q.z0) * i) / n
      if (X ? inside(u, q.z0 - 0.15) || inside(u, q.z1 + 0.15) : inside(q.x0 - 0.15, u) || inside(q.x1 + 0.15, u)) return true
    }
    return false
  }
  const home = walls.filter(beside)

  // windows and doors by what is really on each side of them
  const kept = []
  for (const o of openings) {
    const m = (o.a + o.b) / 2
    const d = o.t / 2 + 0.22
    const [p, q] = o.axis === 'x' ? [inside(m, o.at - d), inside(m, o.at + d)] : [inside(o.at - d, m), inside(o.at + d, m)]
    if (!p && !q) continue
    const outdoors = (x, z) => ['terrace'].includes(rooms.find((r) => r.tiles.some((t) => x > t[0] && x < t[2] && z > t[1] && z < t[3]))?.type)
    const [P, Q] = o.axis === 'x' ? [outdoors(m, o.at - d), outdoors(m, o.at + d)] : [outdoors(o.at - d, m), outdoors(o.at + d, m)]
    if (p && q && P !== Q) {
      // onto a porch or patio: glass stays glass, a door is an outside door
      if (o.kind !== 'window') {
        o.kind = o.b - o.a > 1.5 ? 'slider' : 'entry'
        o.out = Q ? 1 : -1
        o.porch = true
      }
    } else if (p !== q && (P || Q) && o.kind === 'door') o.kind = 'open' // the porch's own edge
    else if (p && q && o.glass) o.kind = 'window'
    else if (p && q) o.kind = o.b - o.a > 1.5 ? 'open' : 'door'
    else if (o.kind === 'door') {
      o.kind = o.b - o.a > 1.5 ? 'slider' : 'entry'
      o.out = p ? 1 : -1
    } else o.kind = 'window'
    kept.push(o)
  }
  // where one open space was divided by its names, nothing is built: furniture must not lean on it
  kept.push(...cuts)
  // a wide gap into a cupboard has folding doors: leave it open rather than hang one huge leaf
  const small = (x, z) => rooms.some((r) => r.area < 2.5 && r.tiles.some((t) => x > t[0] && x < t[2] && z > t[1] && z < t[3]))
  for (const o of kept) {
    if (o.kind !== 'door' || o.b - o.a < 1.02) continue
    const m = (o.a + o.b) / 2
    if ([-0.3, 0.3].some((d) => (o.axis === 'x' ? small(m, o.at + d) : small(o.at + d, m)))) o.kind = 'open'
  }
  // one front door: prefer the one into a hall or living room
  const doors = kept.filter((o) => o.kind === 'entry')
  const roomAt = (x, z) => rooms.find((r) => r.tiles.some((t) => x > t[0] && x < t[2] && z > t[1] && z < t[3]))
  const front = doors
    .map((o) => {
      const m = (o.a + o.b) / 2
      const r = o.axis === 'x' ? roomAt(m, o.at - o.out * 0.5) : roomAt(o.at - o.out * 0.5, m)
      return { o, m, s: r ? ({ hall: 3, living: 2, dining: 1 }[r.type] || 0) + (o.b - o.a > 1.05 ? 1.5 : 0) : -1 }
    })
    .sort((a, b) => b.s - a.s)[0]
  // only one front door; the other doors onto a porch are ordinary doors
  for (const o of doors) if (o !== front?.o && o.porch) o.kind = 'door'
  for (const o of kept) {
    delete o.porch
    delete o.glass
  }
  const entry = front ? (front.o.axis === 'x' ? { x: front.m, z: front.o.at, nx: 0, nz: front.o.out } : { x: front.o.at, z: front.m, nx: front.o.out, nz: 0 }) : null
  const model = finish({ rooms, walls: home, openings: kept, entry })
  const box = { w: (X1 - X0) * scale, d: (Z1 - Z0) * scale }
  return { ...model, quality: judge(model, marks, walls.length, box), scale, fitRooms: fitOf(rooms), fit: bestFit(fitOf(rooms), mPerPx ? 0 : overall(labels, [X0, Z0, X1, Z1], scale)), box: [X0, Z0, X1, Z1], labelled: marks.length > 0 }
}

/** 0..1: how well the reading explains the sheet */
function judge(m, marks, strokes, box) {
  const named = marks.filter((l) => !l.drawn)
  const hit = new Set()
  let placed = 0
  for (const l of named) {
    const r = m.rooms.find((q) => q.label === l.label && !hit.has(q) && l.x > q.rect[0] - 2 && l.x < q.rect[2] + 2 && l.z > q.rect[1] - 2 && l.z < q.rect[3] + 2)
    if (r) {
      hit.add(r)
      placed++
    }
  }
  const covered = Math.min(1, m.rooms.reduce((a, r) => a + r.area, 0) / (box.w * box.d) / 0.8)
  const good = m.rooms.filter((r) => r.area > 2.2).length / m.rooms.length
  const kept = Math.min(1, m.walls.length / Math.max(1, strokes))
  const sized = m.rooms.filter((r) => r.size && !r.part)
  const close = sized.filter((r) => Math.abs(Math.log(r.area / (r.size[0] * r.size[1]))) < 0.35).length
  const named01 = named.length > 2 ? placed / named.length : 0.5
  const sized01 = sized.length > 1 ? close / sized.length : 0.5
  // many little walls and gaps per room: hatching, furniture or notes were taken for walls
  const calm = Math.min(1, (m.rooms.length * 5 + 6) / (m.walls.length + 1)) * Math.min(1, (m.rooms.length * 3.2 + 4) / (m.openings.length + 1))
  return 0.34 * named01 + 0.12 * sized01 + 0.2 * covered + 0.13 * good + 0.05 * kept + 0.16 * calm
}

/** The drawing's own overall dimension (30' along the top) ÷ what was measured. */
function overall(labels, [x0, y0, x1, y1], scale) {
  const all = []
  for (const l of labels) {
    const v = lengthFromLabel(l.text)
    if (v < 3 || v > 300) continue
    const beyondY = l.y < y0 || l.y > y1
    const beyondX = l.x < x0 || l.x > x1
    if (beyondY && !beyondX && Math.abs(l.x - (x0 + x1) / 2) < (x1 - x0) * 0.1) all.push(v / ((x1 - x0) * scale))
    else if (beyondX && !beyondY && Math.abs(l.y - (y0 + y1) / 2) < (y1 - y0) * 0.1) all.push(v / ((y1 - y0) * scale))
  }
  return all.length ? Math.max(...all) : 0
}

/** the overall dimension is the more exact one, when the rooms agree with it */
const bestFit = (rooms, all) => (rooms && all && Math.abs(Math.log(rooms / all)) > 0.14 ? rooms : all || rooms)

/** printed size ÷ measured size, over every enclosed room that has one */
function fitOf(rooms) {
  const all = []
  for (const r of rooms) {
    if (!r.size || r.part) continue
    const w = r.rect[2] - r.rect[0]
    const d = r.rect[3] - r.rect[1]
    const [a, b] = r.size
    const best = [[a / w, b / d], [b / w, a / d]].sort((p, q) => Math.abs(Math.log(p[0] / p[1])) - Math.abs(Math.log(q[0] / q[1])))[0]
    if (Math.abs(Math.log(best[0] / best[1])) < 0.2) all.push(Math.sqrt(best[0] * best[1]))
  }
  return all.length ? median(all) : 0
}

const median = (a) => [...a].sort((p, q) => p - q)[a.length >> 1]
/** total wall length relative to the drawing size */
const score = (s, w, h) => s.reduce((a, q) => a + q.len, 0) / Math.max(w, h)

/** Elongated ink strokes, as axis-aligned rectangles. */
function strokes(ink, w, h) {
  const hr = runs(ink, w, h, false)
  const vr = runs(ink, w, h, true)
  const min = 3
  const max = Math.max(w, h) / 22
  const long = Math.max(18, Math.max(w, h) / 70)
  const out = []
  for (const dir of [0, 1]) {
    const A = dir ? vr : hr // along
    const B = dir ? hr : vr // across
    const mask = new Uint8Array(w * h)
    for (let i = 0; i < mask.length; i++) mask[i] = B[i] >= min && B[i] <= max && A[i] >= long && A[i] >= B[i] * 1.4 ? 1 : 0
    // junctions: bridge the short breaks where another wall crosses
    const n = dir ? h : w
    const m = dir ? w : h
    const id = (u, v) => (dir ? u * w + v : v * w + u)
    for (let v = 0; v < m; v++) {
      let last = -1
      for (let u = 0; u < n; u++) {
        const p = id(u, v)
        if (!mask[p]) continue
        if (last >= 0 && u - last > 1 && u - last < max * 1.6) {
          let solid = true
          for (let k = last + 1; k < u; k++) if (!ink[id(k, v)]) solid = false
          if (solid) for (let k = last + 1; k < u; k++) mask[id(k, v)] = 1
        }
        last = u
      }
    }
    out.push(...boxes(mask, w, h, dir, min, long))
  }
  return out
}

function runs(ink, w, h, vertical) {
  const R = new Uint16Array(w * h)
  const n = vertical ? h : w
  const m = vertical ? w : h
  const step = vertical ? w : 1
  for (let v = 0; v < m; v++) {
    let u = 0
    while (u < n) {
      const p = vertical ? u * w + v : v * w + u
      if (!ink[p]) {
        u++
        continue
      }
      let e = u
      while (e < n && ink[vertical ? e * w + v : v * w + e]) e++
      for (let k = u, q = p; k < e; k++, q += step) R[q] = e - u
      u = e
    }
  }
  return R
}

/** Connected pieces of a mask → rectangles, if they are straight and well filled. */
function boxes(mask, w, h, dir, min, long) {
  const out = []
  const seen = new Uint8Array(w * h)
  const queue = new Int32Array(w * h)
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue
    let x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0, end = 1
    queue[0] = i
    seen[i] = 1
    while (n < end) {
      const p = queue[n]
      const x = p % w
      const y = (p / w) | 0
      n++
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      if (x > 0 && mask[p - 1] && !seen[p - 1]) (seen[p - 1] = 1), (queue[end++] = p - 1)
      if (x < w - 1 && mask[p + 1] && !seen[p + 1]) (seen[p + 1] = 1), (queue[end++] = p + 1)
      if (y > 0 && mask[p - w] && !seen[p - w]) (seen[p - w] = 1), (queue[end++] = p - w)
      if (y < h - 1 && mask[p + w] && !seen[p + w]) (seen[p + w] = 1), (queue[end++] = p + w)
    }
    // a wall and the window drawn in it can touch: keep the stretches that are solid right across
    const from = dir ? y0 : x0
    const size = (dir ? y1 : x1) - from + 1
    if (size < long || n < min * long * 0.6) continue
    const fill = new Uint16Array(size)
    const lo = new Int32Array(size).fill(1e6)
    const hi = new Int32Array(size).fill(-1)
    for (let q = 0; q < n; q++) {
      const p = queue[q]
      const u = (dir ? (p / w) | 0 : p % w) - from
      const v = dir ? p % w : (p / w) | 0
      fill[u]++
      if (v < lo[u]) lo[u] = v
      if (v > hi[u]) hi[u] = v
    }
    const ref = [...fill].sort((a, b) => a - b)[Math.floor(size * 0.85)]
    const need = Math.max(min, ref * 0.7)
    let a = -1
    let gap = 0
    for (let u = 0; u <= size; u++) {
      const on = u < size && fill[u] >= need
      if (on) {
        if (a < 0) a = u
        gap = 0
        continue
      }
      if (a < 0) continue
      if (u < size && ++gap <= Math.max(2, ref * 0.3)) continue
      const b = u < size ? u - gap + 1 : u - gap
      emit(a, b)
      a = -1
      gap = 0
    }
    function emit(a, b) {
      const len = b - a
      const los = [...lo.subarray(a, b)].sort((p, q) => p - q)
      const his = [...hi.subarray(a, b)].sort((p, q) => p - q)
      const v0 = los[los.length >> 1]
      const v1 = his[his.length >> 1] + 1
      const t = v1 - v0
      let area = 0
      for (let u = a; u < b; u++) area += fill[u]
      // short jambs count when they belong to a longer wall
      if (len < long || t < min || len < t * (size > len * 1.5 ? 1.1 : 1.6) || area < len * t * 0.62) return
      out.push(dir ? { dir, x0: v0, x1: v1, y0: from + a, y1: from + b, len, t } : { dir, x0: from + a, x1: from + b, y0: v0, y1: v1, len, t })
    }
  }
  return out
}

/** Square dilation / erosion via running sums; closing fills gaps, opening removes thin marks. */
const close = (ink, w, h, r) => morph(morph(ink, w, h, r, true), w, h, r, false)
const open = (ink, w, h, r) => morph(morph(ink, w, h, r, false), w, h, r, true)
function morph(src, w, h, r, grow) {
    const tmp = new Uint8Array(w * h)
    const out = new Uint8Array(w * h)
    const line = (S, D, n, start, step) => {
      let c = 0
      for (let k = 0; k < Math.min(r, n); k++) c += S[start + k * step]
      for (let k = 0; k < n; k++) {
        if (k + r < n) c += S[start + (k + r) * step]
        if (k - r - 1 >= 0) c -= S[start + (k - r - 1) * step]
        const full = Math.min(n - 1, k + r) - Math.max(0, k - r) + 1
        D[start + k * step] = grow ? (c > 0 ? 1 : 0) : c === full ? 1 : 0
      }
    }
    for (let y = 0; y < h; y++) line(src, tmp, w, y * w, 1)
    for (let x = 0; x < w; x++) line(tmp, out, h, x, w)
    return out
}

const mid = (s) => (s.dir ? (s.x0 + s.x1) / 2 : (s.y0 + s.y1) / 2)
const lo = (s) => (s.dir ? s.y0 : s.x0)
const hi = (s) => (s.dir ? s.y1 : s.x1)

/** Pieces of the same wall that almost touch become one. */
function join(segs, thick) {
  const out = []
  for (const dir of [0, 1]) {
    const list = segs.filter((s) => s.dir === dir && s.t < thick * 4 && s.t > thick * 0.4).sort((a, b) => lo(a) - lo(b))
    for (const s of list) {
      const m = out.find((o) => o.dir === dir && !o.glass === !s.glass && Math.abs(mid(o) - mid(s)) < Math.max(o.t, s.t) * 0.75 && lo(s) - hi(o) < thick * 0.9 && hi(s) > lo(o))
      if (!m) {
        out.push({ ...s })
        continue
      }
      // keep the position of the longer piece
      if (dir) {
        if (s.len > m.len) (m.x0 = s.x0), (m.x1 = s.x1), (m.t = s.t)
        m.y0 = Math.min(m.y0, s.y0)
        m.y1 = Math.max(m.y1, s.y1)
      } else {
        if (s.len > m.len) (m.y0 = s.y0), (m.y1 = s.y1), (m.t = s.t)
        m.x0 = Math.min(m.x0, s.x0)
        m.x1 = Math.max(m.x1, s.x1)
      }
      m.len = hi(m) - lo(m)
    }
  }
  return out
}

/** Groups of strokes that belong together, the biggest first (titles, logos and scales fall away). */
function clusters(segs, reach) {
  const parent = segs.map((_, i) => i)
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++) {
      const a = segs[i]
      const b = segs[j]
      if (a.x0 - reach < b.x1 && b.x0 - reach < a.x1 && a.y0 - reach < b.y1 && b.y0 - reach < a.y1) parent[find(i)] = find(j)
    }
  const groups = new Map()
  segs.forEach((s, i) => {
    const k = find(i)
    if (!groups.has(k)) groups.set(k, { segs: [], len: 0 })
    groups.get(k).segs.push(s)
    groups.get(k).len += s.len
  })
  return [...groups.values()].sort((a, b) => b.len - a.len)
}

/** Openings: gaps between collinear walls, and between a wall's end and the wall it points at. */
function findGaps(segs, ink, w, h, thick, scale, outline) {
  const out = []
  const doorMax = 1.5 / scale
  const winMax = 4.6 / scale
  const tiny = Math.max(thick * 1.2, 0.3 / scale)
  const covered = (dir, at, t, a, b) => {
    let hits = 0
    let n = 0
    const r = Math.max(2, Math.round(t * 0.8))
    for (let u = Math.round(a) + 2; u < b - 2; u++) {
      n++
      for (let v = -r; v <= r; v++) {
        const x = dir ? Math.round(at) + v : u
        const y = dir ? u : Math.round(at) + v
        if (x >= 0 && y >= 0 && x < w && y < h && ink[y * w + x]) {
          hits++
          break
        }
      }
    }
    return n ? hits / n : 1
  }
  const crossed = (dir, at, a, b) => segs.some((s) => s.dir !== dir && (dir ? s.x0 < at && s.x1 > at : s.y0 < at && s.y1 > at) && mid(s) > a && mid(s) < b)
  const add = (dir, at, t, a, b) => {
    const len = b - a
    const glass = covered(dir, at, t, a, b) > 0.86
    if (glass ? len > winMax : len > doorMax) return false
    out.push({ kind: glass ? 'window' : 'door', axis: dir ? 'z' : 'x', at, a, b, t })
    return true
  }
  for (const dir of [0, 1]) {
    const list = segs.filter((s) => s.dir === dir)
    for (const s of list) {
      for (const end of [1, -1]) {
        const from = end > 0 ? hi(s) : lo(s)
        // next wall on the same line
        let next = null
        for (const o of list) {
          if (o === s || Math.abs(mid(o) - mid(s)) > Math.max(o.t, s.t) * 0.8) continue
          const g = end > 0 ? lo(o) - from : from - hi(o)
          if (g > 0 && (!next || g < next.g)) next = { g, o, to: end > 0 ? lo(o) : hi(o) }
        }
        // a crossing wall straight ahead
        let cross = null
        for (const o of segs) {
          if (o.dir === dir) continue
          if (!(dir ? o.x0 - 2 <= mid(s) && o.x1 + 2 >= mid(s) : false) && !(dir ? false : o.y0 - 2 <= mid(s) && o.y1 + 2 >= mid(s))) {
            const A = dir ? [o.x0, o.x1] : [o.y0, o.y1]
            if (mid(s) < A[0] - 2 || mid(s) > A[1] + 2) continue
          }
          const near = dir ? (end > 0 ? o.y0 : o.y1) : end > 0 ? o.x0 : o.x1
          const far = dir ? (end > 0 ? o.y1 : o.y0) : end > 0 ? o.x1 : o.x0
          if ((far - from) * end < 2) continue // already through this one
          const g = (near - from) * end
          if (g > -thick && (!cross || g < cross.g)) cross = { g, to: near }
        }
        const pick = next && (!cross || next.g <= cross.g + thick) ? { ...next, line: true } : cross
        if (!pick) continue
        // a wall that ends by turning a corner does not go on as a doorway in its old direction
        if (outline && !pick.line && pick.g > tiny) {
          const [ex, ey] = dir ? [mid(s), from] : [from, mid(s)]
          const turns = segs.some((o) => o.dir !== dir && ex > o.x0 - 2 && ex < o.x1 + 2 && ey > o.y0 - thick * 0.6 && ey < o.y1 + thick * 0.6 && o.len > o.t * 1.4)
          if (turns) continue
        }
        if (pick.g <= tiny) {
          // just a drawing gap: close it
          if (!pick.line && pick.g > 0) {
            if (dir) end > 0 ? (s.y1 = pick.to) : (s.y0 = pick.to)
            else end > 0 ? (s.x1 = pick.to) : (s.x0 = pick.to)
          } else if (pick.line) {
            if (dir) end > 0 ? (s.y1 = pick.to) : (s.y0 = pick.to)
            else end > 0 ? (s.x1 = pick.to) : (s.x0 = pick.to)
          }
          continue
        }
        if (pick.line && end < 0) continue // seen from the other side already
        const a = end > 0 ? from : pick.to
        const b = end > 0 ? pick.to : from
        if (crossed(dir, mid(s), a + thick, b - thick)) continue
        if (out.some((q) => q.axis === (dir ? 'z' : 'x') && Math.abs(q.at - mid(s)) < thick * 1.5 && q.a < b - 2 && q.b > a + 2)) continue
        add(dir, mid(s), s.t, a, b)
      }
    }
  }
  return out
}

/** Flood fill between the walls (doors and windows closed) on a 5 cm grid. */
function findRooms(walls, openings, marks, machines, W, D) {
  const pad = 22
  const nx = Math.ceil(W / CELL) + pad * 2
  const nz = Math.ceil(D / CELL) + pad * 2
  const solid = new Uint8Array(nx * nz)
  const fill = (x0, z0, x1, z1) => {
    for (let k = Math.max(0, Math.round(z0 / CELL) + pad); k < Math.min(nz, Math.round(z1 / CELL) + pad); k++)
      for (let i = Math.max(0, Math.round(x0 / CELL) + pad); i < Math.min(nx, Math.round(x1 / CELL) + pad); i++) solid[k * nx + i] = 1
  }
  for (const q of walls) fill(q.x0 - 0.01, q.z0 - 0.01, q.x1 + 0.01, q.z1 + 0.01)
  for (const o of openings) o.axis === 'x' ? fill(o.a - 0.05, o.at - 0.06, o.b + 0.05, o.at + 0.06) : fill(o.at - 0.06, o.a - 0.05, o.at + 0.06, o.b + 0.05)

  // outside: reached from the border without squeezing through anything narrower than ~1 m
  let outside = null
  for (const r of [0, 6, 10, 14]) {
    outside = reach(solid, nx, nz, r)
    let free = 0
    for (let i = 0; i < solid.length; i++) if (!solid[i] && !outside[i]) free++
    if (free * CELL * CELL > W * D * 0.42) break
  }
  const id = new Int32Array(nx * nz)
  const comps = []
  const stack = []
  for (let i = 0; i < id.length; i++) {
    if (solid[i] || outside[i] || id[i]) continue
    const n = comps.length + 1
    const cells = []
    stack.push(i)
    id[i] = n
    while (stack.length) {
      const p = stack.pop()
      cells.push(p)
      for (const q of [p - 1, p + 1, p - nx, p + nx]) if (!solid[q] && !outside[q] && !id[q]) (id[q] = n), stack.push(q)
    }
    comps.push(cells)
  }
  // printed names that fell outside every room belong to open areas (a porch, a balcony): the outline of the home closes them
  const spot = (l) => (Math.floor(l.z / CELL) + pad) * nx + Math.floor(l.x / CELL) + pad
  const lost = marks.filter((l) => l.x > 0 && l.z > 0 && l.x < W && l.z < D && !id[spot(l)] && !solid[spot(l)])
  if (lost.length) {
    const X1 = Math.round(W / CELL) + pad
    const Z1 = Math.round(D / CELL) + pad
    for (const l of lost) {
      const s = spot(l)
      if (id[s]) continue
      const n = comps.length + 1
      const cells = [s]
      id[s] = n
      for (let q = 0; q < cells.length; q++) {
        const p = cells[q]
        for (const c of [p - 1, p + 1, p - nx, p + nx]) {
          const x = c % nx
          const z = (c / nx) | 0
          if (x < pad || z < pad || x >= X1 || z >= Z1 || solid[c] || id[c]) continue
          id[c] = n
          cells.push(c)
        }
      }
      // a drawing that never closed is one big leak, not a porch
      if (cells.length * CELL * CELL > W * D * 0.6) {
        for (const c of cells) id[c] = 0
        continue
      }
      cells.outdoors = true
      comps.push(cells)
    }
  }
  const pos = (p) => [((p % nx) - pad + 0.5) * CELL, (Math.floor(p / nx) - pad + 0.5) * CELL]
  const rooms = []
  const cuts = []
  const seen = {}
  const addRoom = (cells, type, mark, part) => {
    const area = cells.length * CELL * CELL
    if (area < 1) return
    const mask = new Set(cells)
    const rect = largestRect(mask, nx, nz, cells)
    const m = (x, z) => [(x - pad) * CELL, (z - pad) * CELL]
    const [x0, z0] = m(rect[0], rect[1])
    const [x1, z1] = m(rect[2], rect[3])
    const r = { type, label: mark?.label, size: mark?.size, part, area: +area.toFixed(1), rect: [x0, z0, x1, z1].map((v) => +v.toFixed(2)), tiles: tiles(cells, nx, pad) }
    rooms.push(r)
  }
  for (const cells of comps) {
    if (cells.length * CELL * CELL < 1) continue
    const set = new Set(cells)
    let ms = marks.filter((l) => set.has((Math.floor(l.z / CELL) + pad) * nx + Math.floor(l.x / CELL) + pad))
    // built-in robes and cupboards never name a room that has a real name
    if (ms.some((l) => !['wardrobe', 'store'].includes(l.type))) ms = ms.filter((l) => !['wardrobe', 'store'].includes(l.type))
    // a drawn flight belongs to the printed word "stairs" of the same space, and is one staircase however often it is drawn
    if (ms.some((l) => l.type === 'stairs' && !l.drawn)) ms = ms.filter((l) => l.type !== 'stairs' || !l.drawn)
    ms = ms.filter((l, i) => !l.drawn || ms.findIndex((k) => k.drawn) === i)
    // one label per kind; storage words next to a bigger use are ignored
    ms = ms.filter((l, i) => ms.findIndex((k) => k.type === l.type && Math.hypot(k.x - l.x, k.z - l.z) < 2.5) === i)
    if (ms.length > 1 && cells.length * CELL * CELL > 9) {
      // open plan: cut straight across between the printed names, in proportion to their printed sizes
      const split = (cells, ms) => {
        if (ms.length < 2) return addRoom(cells, ms[0].type, ms[0], true)
        let cut = null
        for (const k of ['x', 'z']) {
          const s = [...ms].sort((a, b) => a[k] - b[k])
          for (let i = 0; i + 1 < s.length; i++) {
            const gap = s[i + 1][k] - s[i][k]
            if (!cut || gap > cut.gap) {
              const j = k === 'x' ? 0 : 1
              const f = s[i].size && s[i + 1].size ? s[i].size[j] / (s[i].size[j] + s[i + 1].size[j]) : 0.5
              cut = { k, gap, at: s[i][k] + gap * f, a: s.slice(0, i + 1), b: s.slice(i + 1) }
            }
          }
        }
        const side = [[], []]
        for (const p of cells) side[pos(p)[cut.k === 'x' ? 0 : 1] < cut.at ? 0 : 1].push(p)
        // the stretch both parts share
        const other = new Set(side[1])
        const X = cut.k === 'x'
        let a = 1e9
        let b = -1e9
        for (const p of side[0]) {
          if (!other.has(X ? p + 1 : p + nx)) continue
          const u = pos(p)[X ? 1 : 0]
          if (u < a) a = u
          if (u > b) b = u
        }
        if (b > a) cuts.push({ kind: 'open', axis: X ? 'z' : 'x', at: +(Math.round(cut.at / CELL) * CELL).toFixed(3), a: +a.toFixed(3), b: +b.toFixed(3), t: 0.12 })
        split(side[0], cut.a)
        split(side[1], cut.b)
      }
      split(cells, ms)
    } else {
      const has = (l) => set.has((Math.floor(l.z / CELL) + pad) * nx + Math.floor(l.x / CELL) + pad)
      const type = ms[0] && !(ms[0].type === 'store' && cells.length * CELL * CELL > (/stor/i.test(ms[0].text || '') ? 80 : 6)) ? ms[0].type : null
      addRoom(cells, type && machines.some(has) && type !== 'kitchen' ? 'laundry' : type, type && ms[0], false)
    }
  }
  guess(rooms, marks.length > 2)
  rooms.sort((a, b) => b.area - a.area)
  rooms.forEach((r, i) => {
    const key = r.label || r.type
    seen[key] = (seen[key] || 0) + 1
    r.id = `r${i}`
    r.name = r.label ? r.label + (seen[key] > 1 ? ` ${seen[key]}` : '') : ROOM_TYPES[r.type] + (seen[r.type] > 1 ? ` ${seen[r.type]}` : '')
  })
  const inside = (x, z) => {
    const i = (Math.floor(z / CELL) + pad) * nx + Math.floor(x / CELL) + pad
    return id[i] > 0
  }
  return { rooms, inside, cuts }
}

/** Unlabelled rooms: the biggest is the living room, then bedrooms, baths and stores by size and shape. */
function guess(rooms, labelled) {
  const un = rooms.filter((r) => !r.type).sort((a, b) => b.area - a.area)
  const has = (t) => rooms.some((r) => r.type === t)
  for (const r of un) {
    const w = r.rect[2] - r.rect[0]
    const d = r.rect[3] - r.rect[1]
    const slim = Math.max(w, d) / Math.max(0.1, Math.min(w, d))
    // on a labelled plan the nameless spaces are circulation and cupboards
    if (labelled) r.type = !has('bath') && r.area > 3.5 && r.area < 8 && slim < 3.2 && Math.min(w, d) > 1.1 ? 'bath' : r.area > 2 ? 'hall' : 'store'
    else if (!has('living') && r.area > 9) r.type = 'living'
    else if (r.area > 3 && (slim > 2.6 || Math.min(w, d) < 1.4)) r.type = 'hall'
    else if (r.area > 12.5) r.type = has('master') ? 'bed' : 'master'
    else if (r.area > 7.5) r.type = !has('kitchen') && rooms.filter((q) => ['bed', 'master'].includes(q.type)).length > 1 ? 'kitchen' : 'bed'
    else if (r.area > 2.6) r.type = 'bath'
    else if (r.area > 1.5) r.type = 'wc'
    else r.type = 'store'
  }
}

/** Cells connected to the border when the walls are fattened by r cells, grown back afterwards. */
function reach(solid, nx, nz, r) {
  let block = solid
  if (r) {
    block = new Uint8Array(solid.length)
    const tmp = new Uint8Array(solid.length)
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) if (solid[k * nx + i]) for (let d = -r; d <= r; d++) if (i + d >= 0 && i + d < nx) tmp[k * nx + i + d] = 1
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) if (tmp[k * nx + i]) for (let d = -r; d <= r; d++) if (k + d >= 0 && k + d < nz) block[(k + d) * nx + i] = 1
  }
  const out = new Uint8Array(solid.length)
  const stack = []
  const go = (p) => {
    if (!block[p] && !out[p]) (out[p] = 1), stack.push(p)
  }
  for (let i = 0; i < nx; i++) go(i), go((nz - 1) * nx + i)
  for (let k = 0; k < nz; k++) go(k * nx), go(k * nx + nx - 1)
  while (stack.length) {
    const p = stack.pop()
    const x = p % nx
    if (x > 0) go(p - 1)
    if (x < nx - 1) go(p + 1)
    if (p >= nx) go(p - nx)
    if (p < nx * (nz - 1)) go(p + nx)
  }
  // grow back to the walls
  for (let s = 0; s < r + 1; s++) {
    const add = []
    for (let p = nx; p < nx * (nz - 1); p++) if (!out[p] && !solid[p] && (out[p - 1] || out[p + 1] || out[p - nx] || out[p + nx])) add.push(p)
    for (const p of add) out[p] = 1
  }
  for (let i = 0; i < nx; i++) out[i] = out[(nz - 1) * nx + i] = 1
  for (let k = 0; k < nz; k++) out[k * nx] = out[k * nx + nx - 1] = 1
  return out
}

/** Largest axis-aligned rectangle inside a set of cells (histogram method). */
function largestRect(mask, nx, nz, cells) {
  let x0 = nx, x1 = 0, z0 = nz, z1 = 0
  for (const p of cells) {
    const x = p % nx
    const z = (p / nx) | 0
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (z < z0) z0 = z
    if (z > z1) z1 = z
  }
  const W = x1 - x0 + 1
  const H = new Uint16Array(W + 1)
  let best = [x0, z0, x0 + 1, z0 + 1]
  let area = 0
  for (let z = z0; z <= z1; z++) {
    for (let i = 0; i < W; i++) H[i] = mask.has(z * nx + x0 + i) ? H[i] + 1 : 0
    const st = []
    for (let i = 0; i <= W; i++) {
      let start = i
      while (st.length && st[st.length - 1][1] > H[i]) {
        const [s, ht] = st.pop()
        if (ht * (i - s) > area) {
          area = ht * (i - s)
          best = [x0 + s, z - ht + 1, x0 + i, z + 1]
        }
        start = s
      }
      if (H[i] && (!st.length || st[st.length - 1][1] < H[i])) st.push([start, H[i]])
    }
  }
  return best
}

/** Cells → few floor rectangles (rows merged downwards). */
function tiles(cells, nx, pad) {
  const rows = new Map()
  for (const p of cells) {
    const z = (p / nx) | 0
    if (!rows.has(z)) rows.set(z, [])
    rows.get(z).push(p % nx)
  }
  const open = new Map()
  const out = []
  const flush = (k) => {
    const o = open.get(k)
    out.push([o.x0, o.z0, o.x1, o.z1])
    open.delete(k)
  }
  for (const z of [...rows.keys()].sort((a, b) => a - b)) {
    const xs = rows.get(z).sort((a, b) => a - b)
    const keys = new Set()
    let s = 0
    for (let i = 1; i <= xs.length; i++)
      if (i === xs.length || xs[i] !== xs[i - 1] + 1) {
        const k = `${xs[s]}|${xs[i - 1] + 1}`
        keys.add(k)
        const o = open.get(k)
        if (o && o.z1 === z) o.z1 = z + 1
        else {
          if (o) flush(k)
          open.set(k, { x0: xs[s], x1: xs[i - 1] + 1, z0: z, z1: z + 1 })
        }
        s = i
      }
    for (const k of [...open.keys()]) if (!keys.has(k)) flush(k)
  }
  for (const k of [...open.keys()]) flush(k)
  // slivers are absorbed by the walls' own thickness
  return out.filter((t) => (t[2] - t[0]) * (t[3] - t[1]) > 6).map((t) => t.map((v) => +((v - pad) * CELL).toFixed(2)))
}
