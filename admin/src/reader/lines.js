/*
 * Walls drawn as outlines (two thin parallel lines, the usual CAD way) → solid wall pieces.
 * Works on exact PDF lines and on lines found in a picture. Pure geometry, no pixels.
 *   lines  [[x0, y0, x1, y1, neutral, width]]
 *   → { segs: [{ dir, x0, y0, x1, y1, len, t }], stairs: [{ x, y }] }
 */
export function wallsFromLines(lines, { mPerPx = 0, colour = false } = {}) {
  const axis = [[], []]
  const thickLines = []
  for (const [x0, y0, x1, y1, n, w] of lines) {
    if (!colour && n !== 1) continue
    const dx = Math.abs(x1 - x0)
    const dy = Math.abs(y1 - y0)
    if (dx < 0.9 && dy > 2) axis[1].push({ at: (x0 + x1) / 2, a: Math.min(y0, y1), b: Math.max(y0, y1), w })
    else if (dy < 0.9 && dx > 2) axis[0].push({ at: (y0 + y1) / 2, a: Math.min(x0, x1), b: Math.max(x0, x1), w })
    else if (dy > 0 && dx / dy < 0.006) axis[1].push({ at: (x0 + x1) / 2, a: Math.min(y0, y1), b: Math.max(y0, y1), w })
    else if (dx > 0 && dy / dx < 0.006) axis[0].push({ at: (y0 + y1) / 2, a: Math.min(x0, x1), b: Math.max(x0, x1), w })
  }
  const all = axis.map(mergeCollinear)
  if (all[0].length + all[1].length < 8) return { segs: [], stairs: [] }

  // the size of the drawing sets what a wall can measure when no scale is known
  const span = (l) => {
    const v = l.flatMap((q) => [q.a, q.b]).sort((p, q) => p - q)
    return v.length ? v[Math.floor(v.length * 0.98)] - v[Math.floor(v.length * 0.02)] : 0
  }
  const D = Math.max(span(all[0]), span(all[1]))
  const tMin = mPerPx ? 0.055 / mPerPx : Math.max(2.2, D * 0.0022)
  const tMax = mPerPx ? 0.46 / mPerPx : D * 0.034
  for (const dir of [0, 1])
    for (const q of all[dir]) if (q.w >= tMin && q.w <= tMax && q.b - q.a > q.w * 1.5) thickLines.push(rect(dir, q.at - q.w / 2, q.at + q.w / 2, q.a, q.b))

  // first look: simple pairs tell how thick this drawing's walls are
  const hist = new Map()
  const bin = (t) => Math.round(Math.log(t) / 0.07)
  for (const dir of [0, 1])
    sweep(all[dir], (act, u0, u1) => {
      for (const run of runsOf(act, tMax))
        if (run.length === 2) {
          const t = run[1].at - run[0].at
          if (t >= tMin) hist.set(bin(t), (hist.get(bin(t)) || 0) + (u1 - u0))
        }
    })
  const near = (b) => [-1, 0, 1].reduce((s, d) => s + (hist.get(b + d) || 0), 0)
  const bins = [...hist.keys()].sort((p, q) => near(q) - near(p))
  if (!bins.length) return { segs: thickLines, stairs: [] }
  const top = near(bins[0])
  const main = Math.exp(bins[0] * 0.07)
  const peaks = []
  for (const b of bins) {
    const t = Math.exp(b * 0.07)
    if (near(b) < top * 0.07 || t < main * 0.3 || t > main * 3) continue
    if (!peaks.some((p) => Math.abs(Math.log(p / t)) < 0.12)) peaks.push(t)
    if (peaks.length > 5) break
  }
  const fits = (t) => peaks.some((p) => Math.abs(Math.log(t / p)) < 0.16)

  // pairs that stand alone somewhere: the same two lines elsewhere are the same wall
  const plain = [new Map(), new Map()]
  for (const dir of [0, 1])
    sweep(all[dir], (act, u0, u1) => {
      for (const run of runsOf(act, tMax))
        if (run.length === 2 && fits(run[1].at - run[0].at)) {
          const k = `${Math.round(run[0].at)}|${Math.round(run[1].at)}`
          plain[dir].set(k, (plain[dir].get(k) || 0) + (u1 - u0))
        }
    })
  const known = (dir, p, q) => {
    let s = 0
    for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) s += plain[dir].get(`${Math.round(p.at) + i}|${Math.round(q.at) + j}`) || 0
    return s > main * 0.8 ? s : 0
  }
  const strips = []
  const stairs = []
  for (const dir of [0, 1]) {
    const open = new Map()
    const add = (p, q, glazed, u0, u1) => {
      const k = `${p.at.toFixed(0)}|${q.at.toFixed(0)}|${glazed ? 1 : 0}`
      const o = open.get(k)
      if (o && u0 - o.b < 1.2) o.b = u1
      else {
        if (o) strips.push(o)
        open.set(k, { dir, lo: p.at, hi: q.at, a: u0, b: u1, glazed })
      }
    }
    const ladders = []
    sweep(all[dir], (act, u0, u1) => {
      for (const run of runsOf(act, tMax)) {
        const n = run.length
        if (n < 2) continue
        const total = run[n - 1].at - run[0].at
        if (n === 2) {
          if (total >= tMin && fits(total)) add(run[0], run[1], false, u0, u1)
          continue
        }
        // evenly spaced and many: stair treads
        const gaps = run.slice(1).map((q, i) => q.at - run[i].at)
        const g = [...gaps].sort((p, q) => p - q)[gaps.length >> 1]
        const even = gaps.filter((v) => Math.abs(v / g - 1) < 0.14).length
        if (n >= 5 && even >= gaps.length * 0.7 && total > Math.max(main * 2.2, g * 3.5)) {
          ladders.push({ u0, u1, lo: run[0].at, hi: run[n - 1].at, g })
          continue
        }
        // three or more lines: a window if the outer two are a wall elsewhere, unless two of them already are
        const whole = known(dir, run[0], run[n - 1])
        let part = 0
        run.forEach((p, i) => run.slice(i + 1).forEach((q) => (p !== run[0] || q !== run[n - 1]) && fits(q.at - p.at) && (part = Math.max(part, known(dir, p, q)))))
        if (total >= tMin && fits(total) && whole >= part * 0.6) {
          add(run[0], run[n - 1], true, u0, u1) // glass lines inside the wall
          continue
        }
        // pick the pairs that make walls of the known thicknesses
        const best = Array(n + 1).fill(0)
        const from = Array(n + 1).fill(null)
        for (let i = n - 1; i >= 0; i--) {
          best[i] = best[i + 1]
          for (let j = i + 1; j < Math.min(n, i + 5); j++) {
            const t = run[j].at - run[i].at
            if (t < tMin || !fits(t)) continue
            const s = 1 - (j - i - 1) * 0.12 + (known(dir, run[i], run[j]) ? 0.4 : 0) + (t / main) * 0.02 + best[j + 1 <= n ? j + 1 : n]
            if (s > best[i]) (best[i] = s), (from[i] = j)
          }
        }
        for (let i = 0; i < n; ) {
          const j = from[i]
          if (j != null && best[i] > best[i + 1]) {
            add(run[i], run[j], j > i + 1, u0, u1)
            i = j + 1
          } else i++
        }
      }
    })
    strips.push(...open.values())
    // a flight of stairs: the same ladder over a good width
    const groups = []
    for (const l of ladders) {
      const o = groups.find((q) => l.u0 - q.u1 < 3 && Math.abs(q.lo - l.lo) < l.g * 2.5 && Math.abs(q.hi - l.hi) < l.g * 2.5)
      if (o) {
        o.u1 = l.u1
        o.lo = Math.min(o.lo, l.lo)
        o.hi = Math.max(o.hi, l.hi)
      } else groups.push({ ...l })
    }
    for (const q of groups) if (q.u1 - q.u0 > Math.max(q.g * 1.4, main * 2) && q.hi - q.lo > main * 3.6) stairs.push(dir === 0 ? { x: (q.u0 + q.u1) / 2, y: (q.lo + q.hi) / 2 } : { x: (q.lo + q.hi) / 2, y: (q.u0 + q.u1) / 2 })
  }
  // corners: where one face runs on past the other, the wall runs on with it
  const reach = Math.max(...peaks) * 1.7
  for (const s of strips)
    for (const at of [s.lo, s.hi])
      for (const q of all[s.dir]) {
        if (Math.abs(q.at - at) > 1.2 || q.a > s.b + 1 || q.b < s.a - 1) continue
        if (s.a - q.a > 1 && s.a - q.a < reach && ends(q.a, s.dir, at)) s.a0 = Math.min(s.a0 ?? s.a, q.a)
        if (q.b - s.b > 1 && q.b - s.b < reach && ends(q.b, s.dir, at)) s.b0 = Math.max(s.b0 ?? s.b, q.b)
      }
  /** the face stops here against a crossing line (a real corner, not a line that merely passes by) */
  function ends(u, dir, at) {
    return all[1 - dir].some((c) => Math.abs(c.at - u) < 1.6 && c.a < at + 2 && c.b > at - 2)
  }
  for (const s of strips) {
    s.a = s.a0 ?? s.a
    s.b = s.b0 ?? s.b
  }
  const full = strips.filter((s) => !s.glazed && s.b - s.a >= (s.hi - s.lo) * 0.75)
  // the little nibs either side of a door count when they stand on another wall
  const nibs = strips.filter((s) => !s.glazed && !full.includes(s) && s.b - s.a >= (s.hi - s.lo) * 0.22 && full.some((o) => o.dir !== s.dir && o.lo - main * 0.3 < s.b && o.hi + main * 0.3 > s.a && o.a - main * 0.6 < s.hi && o.b + main * 0.6 > s.lo))
  const segs = [...full, ...nibs].map((s) => rect(s.dir, s.lo, s.hi, s.a, s.b))
  const solid = [...segs, ...thickLines]
  let glass = strips.filter((s) => s.glazed && s.b - s.a >= (s.hi - s.lo) * 0.75).map((s) => ({ ...rect(s.dir, s.lo, s.hi, s.a, s.b), glass: true }))
  // a window sits in a wall: something continues it at one end at least (stripes on a bed do not)
  const touches = (g, o) => {
    const m = main * 0.9
    return o !== g && g.x0 - m < o.x1 && o.x0 - m < g.x1 && g.y0 - m < o.y1 && o.y0 - m < g.y1
  }
  const inLine = (g, o) => g.dir === o.dir && Math.abs((g.dir ? g.x0 + g.x1 : g.y0 + g.y1) - (o.dir ? o.x0 + o.x1 : o.y0 + o.y1)) < main * 1.2
  const tip = (g, e) => {
    const m = main * 0.9
    const [x, y] = g.dir ? [(g.x0 + g.x1) / 2, e ? g.y1 : g.y0] : [e ? g.x1 : g.x0, (g.y0 + g.y1) / 2]
    return [...solid, ...glass].some((o) => o !== g && x > o.x0 - m && x < o.x1 + m && y > o.y0 - m && y < o.y1 + m)
  }
  glass = glass.filter((g) => solid.some((o) => touches(g, o) && (inLine(g, o) || o.len > main * 1.5)) || glass.some((o) => touches(g, o) && o.dir !== g.dir))
  glass = glass.filter((g) => tip(g, 0) && tip(g, 1))
  return { segs: [...solid, ...glass], stairs, main }
}

const rect = (dir, lo, hi, a, b) => (dir ? { dir, x0: lo, x1: hi, y0: a, y1: b, len: b - a, t: hi - lo } : { dir, x0: a, x1: b, y0: lo, y1: hi, len: b - a, t: hi - lo })

function mergeCollinear(list) {
  const out = []
  list.sort((p, q) => p.at - q.at || p.a - q.a)
  let i = 0
  while (i < list.length) {
    let j = i + 1
    while (j < list.length && list[j].at - list[i].at < 0.9) j++
    const same = list.slice(i, j).sort((p, q) => p.a - q.a)
    let cur = null
    for (const q of same) {
      if (cur && q.a - cur.b < 1.5) {
        cur.b = Math.max(cur.b, q.b)
        cur.w = Math.max(cur.w, q.w)
      } else out.push((cur = { ...q }))
    }
    i = j
  }
  return out
}

/** Calls f(lines present, sorted across) for every stretch along the axis where the set is constant. */
function sweep(list, f) {
  const ev = []
  list.forEach((q, i) => {
    ev.push([q.a, 1, i], [q.b, 0, i])
  })
  ev.sort((p, q) => p[0] - q[0] || p[1] - q[1])
  const act = []
  let last = null
  for (const [u, on, i] of ev) {
    if (last != null && u - last > 0.7 && act.length > 1) f(act, last, u)
    if (last == null || u - last > 0.7) last = u
    const q = list[i]
    if (on) {
      let lo = 0
      let hi = act.length
      while (lo < hi) {
        const m = (lo + hi) >> 1
        if (act[m].at < q.at) lo = m + 1
        else hi = m
      }
      act.splice(lo, 0, q)
    } else {
      const k = act.indexOf(q)
      if (k >= 0) act.splice(k, 1)
    }
  }
}

/** Neighbouring lines closer than a wall can be thick, as groups (a line drawn twice counts once). */
function runsOf(act, tMax) {
  const out = []
  let run = [act[0]]
  for (let i = 1; i < act.length; i++) {
    if (act[i].at - run[run.length - 1].at < tMax * 0.035 + 0.8) continue
    if (act[i].at - act[i - 1].at <= tMax) run.push(act[i])
    else {
      if (run.length > 1) out.push(run)
      run = [act[i]]
    }
  }
  if (run.length > 1) out.push(run)
  return out
}

/** Glass never overlaps solid wall: it ends where the wall begins. */
export function trimGlass(segs) {
  const solid = segs.filter((s) => !s.glass)
  const glass = segs.filter((s) => s.glass)
  for (const g of glass) {
    for (const o of solid) {
      const ix = Math.min(g.x1, o.x1) - Math.max(g.x0, o.x0)
      const iy = Math.min(g.y1, o.y1) - Math.max(g.y0, o.y0)
      if (ix < 1 || iy < 1 || (g.dir ? ix : iy) < g.t * 0.5) continue
      const [A, Z, oa, oz] = g.dir ? ['y0', 'y1', o.y0, o.y1] : ['x0', 'x1', o.x0, o.x1]
      if (oa <= g[A] + 1 && oz >= g[Z] - 1) g[Z] = g[A]
      else if (oa - g[A] < g[Z] - oz) g[A] = Math.max(g[A], oz)
      else g[Z] = Math.min(g[Z], oa)
    }
    g.len = g.dir ? g.y1 - g.y0 : g.x1 - g.x0
  }
  return [...solid, ...glass.filter((g) => g.len > g.t)]
}

/** Thin straight strokes of a picture as lines. ink: 1 = drawn. */
export function rasterLines(ink, w, h, thin = 7) {
  const out = []
  const long = Math.max(9, Math.round(Math.max(w, h) / 160))
  for (const dir of [0, 1]) {
    const n = dir ? h : w
    const m = dir ? w : h
    const id = dir ? (u, v) => u * w + v : (u, v) => v * w + u
    let open = [] // strokes being followed row by row
    for (let v = 0; v <= m; v++) {
      const row = []
      if (v < m)
        for (let u = 0; u < n; ) {
          if (!ink[id(u, v)]) {
            u++
            continue
          }
          let e = u
          while (e < n && ink[id(e, v)]) e++
          if (e - u >= long) row.push([u, e])
          u = e
        }
      const next = []
      for (const [a, b] of row) {
        const o = open.find((q) => !q.hit && a < q.b + 2 && b > q.a - 2 && Math.abs(a - q.a0) < (q.b - q.a) * 0.6 + 8)
        if (o) {
          o.hit = true
          o.rows++
          if (b - a > o.b0 - o.a0) (o.a0 = a), (o.b0 = b)
          o.a = a
          o.b = b
          next.push(o)
        } else next.push({ v0: v, rows: 1, a, b, a0: a, b0: b, hit: true })
      }
      for (const o of open) {
        if (o.hit) continue
        if (o.rows <= thin) {
          const at = o.v0 + o.rows / 2
          out.push(dir ? [at, o.a0, at, o.b0, 1, o.rows] : [o.a0, at, o.b0, at, 1, o.rows])
        }
      }
      for (const o of next) o.hit = false
      open = next
    }
  }
  return out
}
