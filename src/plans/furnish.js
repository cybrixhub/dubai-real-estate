import * as THREE from 'three'
import * as F from '../explorer/furniture.js'

/*
 * Furnishes one room the way a person would: pick the calmest wall for the main piece, keep doorways
 * clear, then add the rest only where it really fits. Every piece reports its footprint, so the
 * walkthrough never passes through it.
 */
const YAW = { n: 0, s: Math.PI, w: Math.PI / 2, e: -Math.PI / 2 }
const OPP = { n: 's', s: 'n', w: 'e', e: 'w' }
/** Where the flight of stairs in a stairs room runs: low end (first step) and high end (top), in metres. */
export function flight(room) {
  const [x0, z0, x1, z1] = room.rect
  const R = [x0 + 0.1, z0 + 0.1, x1 - 0.1, z1 - 0.1]
  const W = R[2] - R[0]
  const D = R[3] - R[1]
  if (W >= D) {
    const w = Math.min(1.1, D - 0.1)
    const z = R[3] - w / 2 - 0.03
    return { low: [R[0] + 0.35, z], high: [R[2] - 0.35, z], width: w }
  }
  const w = Math.min(1.1, W - 0.1)
  const x = R[2] - w / 2 - 0.03
  return { low: [x, R[3] - 0.35], high: [x, R[1] + 0.35], width: w }
}

const hit = (a, b, m = 0) => a[0] < b[2] - m && a[2] > b[0] + m && a[1] < b[3] - m && a[3] > b[1] + m

export function furnishRoom(g, M, room, openings, { H, rich, seed = 1, upper = false }) {
  const [x0, z0, x1, z1] = room.rect
  const pad = 0.1
  const R = [x0 + pad, z0 + pad, x1 - pad, z1 - pad]
  const W = R[2] - R[0]
  const D = R[3] - R[1]
  if (W < 0.9 || D < 0.9) return []
  const occ = [] // footprints
  const len = { n: W, s: W, w: D, e: D }
  const depth = { n: D, s: D, w: W, e: W }

  // openings on this room's edges → wall spans + keep-clear zones
  const block = { n: [], s: [], w: [], e: [] }
  const glass = { n: [], s: [], w: [], e: [] }
  const keep = []
  for (const o of openings) {
    const horiz = o.axis === 'x'
    const [lo, hi] = horiz ? [R[0], R[2]] : [R[1], R[3]]
    if (o.b < lo + 0.05 || o.a > hi - 0.05) continue
    const side = horiz ? (Math.abs(o.at - z0) < 0.35 ? 'n' : Math.abs(o.at - z1) < 0.35 ? 's' : 0) : Math.abs(o.at - x0) < 0.35 ? 'w' : Math.abs(o.at - x1) < 0.35 ? 'e' : 0
    if (!side) continue
    const a = Math.max(o.a, lo) - lo
    const b = Math.min(o.b, hi) - lo
    if (o.kind === 'window') {
      if (!o.high) glass[side].push([a, b])
      continue
    }
    block[side].push([a, b])
    if (o.kind === 'slider') glass[side].push([a, b])
    if (o.kind === 'open' && b - a > 2) continue // open plan: plenty of room to pass
    const d = o.kind === 'open' ? 0.45 : 0.75
    // sliders need only their middle kept free
    const [ka, kb] = o.kind === 'slider' ? [(a + b) / 2 - 0.6, (a + b) / 2 + 0.6] : [a, b]
    const A = lo + ka
    const B = lo + kb
    keep.push(side === 'n' ? [A, z0, B, z0 + d] : side === 's' ? [A, z1 - d, B, z1] : side === 'w' ? [x0, A, x0 + d, B] : [x1 - d, A, x1, B])
  }
  /** Longest stretch of a wall without doors (and without glass unless allowed): [start, end]. */
  const span = (side, withGlass = false) => {
    const cuts = [...block[side], ...(withGlass ? [] : glass[side])].sort((p, q) => p[0] - q[0])
    let best = [0, 0]
    let a = 0
    for (const [s, e] of [...cuts, [len[side], len[side]]]) {
      if (s - a > best[1] - best[0]) best = [a, s]
      a = Math.max(a, e)
    }
    return best
  }
  const L = (side, wg) => span(side, wg)[1] - span(side, wg)[0]
  const ranked = (wg) => ['n', 's', 'w', 'e'].sort((p, q) => L(q, wg) - L(p, wg))
  const at = (side, a, b) => (side === 'n' ? [R[0] + a, R[1] + b] : side === 's' ? [R[0] + a, R[3] - b] : side === 'w' ? [R[0] + b, R[1] + a] : [R[2] - b, R[1] + a])
  const foot = (side, a, b, w, d) => {
    const [x, z] = at(side, a, b)
    const [hw, hd] = side === 'n' || side === 's' ? [w / 2, d / 2] : [d / 2, w / 2]
    return [x - hw, z - hd, x + hw, z + hd]
  }
  const fits = (f) => f[0] > R[0] - 0.06 && f[1] > R[1] - 0.06 && f[2] < R[2] + 0.06 && f[3] < R[3] + 0.06 && !occ.some((o) => hit(f, o, 0.02)) && !keep.some((k) => hit(f, k, 0.02))
  const drop = (obj, side, a, b, y = 0, turn = 0) => {
    const [x, z] = at(side, a, b)
    obj.position.set(x, y, z)
    obj.rotation.y = YAW[side] + turn
    g.add(obj)
    return obj
  }
  /** Places a piece against/along a wall if it fits; `solid: false` pieces (rugs, lamps overhead) are ignored by the path. */
  const place = (make, side, a, b, w, d, { solid = true, y = 0, turn = 0 } = {}) => {
    const f = foot(side, a, b, w, d)
    if (solid) {
      if (!fits(f)) return false
      occ.push(f)
    }
    drop(make(), side, a, b, y, turn)
    return true
  }
  /** The same, sliding along the wall until it fits; `a` is where it would ideally stand. */
  const along = (make, side, a, b, w, d, opt) => {
    for (let k = 0; k < 40; k++) {
      const q = a + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.2
      if (q < w / 2 - 0.06 || q > len[side] - w / 2 + 0.06) continue
      if (place(make, side, q, b, w, d, opt)) return q
    }
    return null
  }
  /** A run of units along a wall: as long as fits, down to `min`. Returns [centre, length]. */
  const runAlong = (make, side, max, min, b, d) => {
    for (let l = Math.min(max, L(side) - 0.06); l >= min; l -= 0.3) {
      const q = along(() => make(l), side, mid(side), b, l, d)
      if (q != null) return [q, l]
    }
    return null
  }
  const mid = (side, wg) => (span(side, wg)[0] + span(side, wg)[1]) / 2
  const art = (side, w = 1.1, h = 1.3, y = 1.15, a = mid(side)) => {
    if (L(side) < w + 0.3) return
    drop(F.artwork(M, w, h, seed * 7 + side.charCodeAt(0)), side, a, -0.015, Math.min(y, H - h - 0.4))
  }
  const corner = (make, s = 0.7) => {
    for (const side of ['n', 's']) for (const a of [s / 2 + 0.08, W - s / 2 - 0.08]) if (place(make, side, a, s / 2 + 0.08, s, s)) return true
    return false
  }
  const curtains = () => {
    for (const side of ['n', 's', 'w', 'e'])
      for (const [a, b] of glass[side])
        if (b - a > 1.1) for (const c of [a + 0.22, b - 0.22]) drop(F.sheer(M, 0.55, H - 0.08), side, c, 0.1)
  }
  const tv = (side, a, w = 1.7) => {
    const t = new THREE.Group()
    F.rb(t, w, w * 0.56, 0.05, M.blackGlass, 0, 0, 0, 0.008)
    drop(t, side, a, -0.02, 0.95)
  }
  const table = (l, d = 1.0, chairs = true) => {
    const t = new THREE.Group()
    const top = F.diningTable(M, l)
    top.scale.z = d / 1.1
    t.add(top)
    const n = Math.max(1, Math.floor((l - 0.3) / 0.68))
    if (chairs)
      for (let i = 0; i < n; i++)
        for (const s of [-1, 1]) {
          const c = F.diningChair(M)
          c.position.set((i - (n - 1) / 2) * ((l - 0.4) / n), 0, s * (d / 2 + 0.18))
          c.rotation.y = s > 0 ? Math.PI : 0
          t.add(c)
        }
    const v = new THREE.Group()
    F.vase(v, M, 0, 0.76, 0, 1.1)
    t.add(v)
    return t
  }
  const compactRun = (l, hob = true) => {
    const k = new THREE.Group()
    F.rb(k, l, 0.86, 0.6, M.joinery, 0, 0.06, 0, 0.006)
    F.rb(k, l + 0.02, 0.04, 0.64, M.marble, 0, 0.92, 0.01, 0.004)
    F.rb(k, l, 0.62, 0.02, M.marble, 0, 0.96, -0.29, 0.002)
    F.rb(k, l, 0.72, 0.34, M.joinery, 0, 1.6, -0.13, 0.006)
    F.rb(k, l, 0.02, 0.04, M.cove, 0, 1.575, -0.02, 0, { cast: false })
    if (hob) F.rb(k, 0.56, 0.01, 0.46, M.blackGlass, l * 0.22, 0.96, 0, 0.004, { cast: false })
    if (hob) F.rb(k, 0.5, 0.012, 0.38, M.steel, -l * 0.22, 0.958, 0.02, 0.01, { cast: false })
    const n = Math.max(2, Math.round(l / 0.6))
    for (let i = 1; i < n; i++) F.rb(k, 0.004, 0.84, 0.006, M.stoneDark, -l / 2 + (l / n) * i, 0.07, 0.301, 0, { cast: false })
    return k
  }
  /** Washer and dryer under a worktop, cupboards above. */
  const washRun = (l) => {
    const k = new THREE.Group()
    F.rb(k, l + 0.02, 0.04, 0.64, M.marble, 0, 0.9, 0.01, 0.004)
    F.rb(k, l, 0.72, 0.34, M.joinery, 0, 1.6, -0.13, 0.006)
    if (l > 1.5) F.rb(k, l - 1.26, 0.84, 0.6, M.joinery, 0.63, 0.06, 0, 0.006)
    for (const i of [0, 1]) {
      const x = -l / 2 + 0.32 + i * 0.62
      F.rb(k, 0.6, 0.85, 0.58, M.marble, x, 0.03, 0, 0.02)
      const d = F.cyl(k, 0.19, 0.19, 0.03, M.blackGlass, x, 0.46, 0.3, 32)
      d.rotation.x = Math.PI / 2
      F.rb(k, 0.22, 0.05, 0.01, M.blackGlass, x + 0.12, 0.78, 0.292, 0.004, { cast: false })
    }
    return k
  }
  const pendant = (make) => {
    const p = make()
    p.position.set((R[0] + R[2]) / 2, 0, (R[1] + R[3]) / 2)
    if (D > W) p.rotation.y = Math.PI / 2
    g.add(p)
  }

  const KIT = {
    living() {
      const screen = ranked()[0]
      const back = OPP[screen]
      const d = depth[screen]
      const a = mid(screen)
      const sl = Math.max(1.7, Math.min(3.2, L(screen) - 0.2, len[screen] - 0.7))
      const cw = Math.min(2.4, L(screen) - 0.3)
      if (cw > 1 && place(() => F.credenza(M, cw), screen, a, 0.27, cw, 0.5)) tv(screen, a, Math.min(1.8, cw * 0.8))
      // the sofa faces the screen; a comfortable distance in deep rooms, against the wall in small ones
      const tries = d > 4.4 ? [d - Math.min(3.7, d - 0.7), d - 3.2, 0.62] : [0.62, 0.95]
      let sb = 0
      for (const b of tries) {
        const l = [sl, sl * 0.8, 1.7].find((q) => along(() => F.sofa(M, { len: q }), back, a, b, q, 1.1) != null)
        if (l) {
          sb = b
          break
        }
      }
      if (sb) {
        const gap = d - sb - 0.55 - 0.5
        place(() => F.rug(M, Math.min(sl + 1, W - 0.3, D - 0.3), Math.min(2.6, gap + 1)), back, a, sb + 1.1, 1, 1, { solid: false })
        if (gap > 1.9) place(() => F.coffeeTables(M), back, a, sb + 1.45, 1.4, 1.2)
        for (const s of [-1, 1]) if (rich || s < 0) place(() => F.armchair(M), back, a + s * (sl / 2 - 0.1), sb + 2.35, 0.9, 0.9, { turn: Math.PI - s * 0.5 })
        if (rich) place(() => F.arcLamp(M), back, a - sl / 2 - 0.3, sb - 0.1, 0.5, 0.5)
      }
      corner(() => F.plant(M, 0.95, seed))
      for (const s of ['n', 's', 'w', 'e']) if (s !== screen && L(s) > 1.8) return void (art(s), curtains())
      curtains()
    },
    dining() {
      const axis = W >= D ? 'n' : 'w'
      const l = Math.max(1.3, Math.min(2.8, len[axis] - 1.5))
      for (const [q, dd] of [[l, 1.05], [l * 0.8, 0.95], [1.3, 0.85]])
        if (along(() => table(q, dd), axis, len[axis] / 2, depth[axis] / 2, q + 0.1, dd + 0.95) != null) {
          pendant(() => F.pendantLinear(M, Math.min(2, q * 0.8), 1.1, H))
          break
        }
      const s = ranked().find((q) => L(q) > 1.7)
      if (s && depth[s] > 3 && place(() => F.sideboard(M, Math.min(2.2, L(s) - 0.3)), s, mid(s), 0.28, Math.min(2.2, L(s) - 0.3), 0.5)) art(s)
      else if (s) art(s)
      corner(() => F.plant(M, 0.85, seed + 3))
      curtains()
    },
    kitchen() {
      const unit = (l) => (l >= 3.3 ? F.kitchenRun(M, l) : compactRun(l))
      const s = ranked().find((q) => runAlong(unit, q, 5, 1.3, 0.34, 0.7)) || ranked()[0]
      const d = depth[s]
      if (d > 3.1) {
        const il = Math.min(2.8, len[s] - 1.7)
        if (il > 1.2 && along(() => F.kitchenIsland(M, il, 1.0), s, len[s] / 2, 2.25, il, 1.05) === len[s] / 2) {
          const n = Math.max(2, Math.floor(il / 0.75))
          if (d > 3.6) for (let i = 0; i < n; i++) place(() => F.barStool(M), s, len[s] / 2 + (i - (n - 1) / 2) * (il / n), 2.98, 0.4, 0.4)
          const p = F.pendantGlobes(M, Math.min(3, n), 0.75, 1.1, H)
          drop(p, s, len[s] / 2, 2.25)
        }
      } else {
        ranked().find((q) => q !== s && L(q) > 1.5 && runAlong((l) => compactRun(l, false), q, 2.4, 1.3, 0.34, 0.7))
      }
      curtains()
    },
    bed() {
      KIT.sleep(1.6, 2.0)
    },
    master() {
      KIT.sleep(1.9, 2.15)
    },
    sleep(w, l) {
      let head = null
      let ha = null
      for (const [ww, ll] of [[w, l], [1.5, 2.0], [1.1, 1.95]]) {
        for (const [s, wg] of [...ranked().map((q) => [q, false]), ...ranked(true).map((q) => [q, true])]) {
          if (L(s, wg) < ww + 0.2 || depth[s] < ll + 0.65) continue
          ha = along(() => F.bed(M, { w: ww, l: ll }), s, mid(s, wg), ll / 2 + 0.14, ww + 0.15, ll + 0.25)
          if (ha == null) continue
          head = s
          break
        }
        if (head) {
          w = ww
          l = ll
          break
        }
      }
      if (head) {
        const a = ha
        for (const s of [-1, 1]) place(() => F.nightstand(M), head, a + s * (w / 2 + 0.36), 0.28, 0.58, 0.46)
        // room to walk round the bed: nothing tall goes at its foot or right beside it
        keep.push(foot(head, a, l + 0.14 + 0.35, w + 0.15, 0.7))
        for (const sd of [-1, 1]) keep.push(foot(head, a + sd * (w / 2 + 0.36 + 0.3), (l + 0.25) / 2 + 0.45, 0.55, l - 0.6))
        drop(F.rug(M, w + 1.3, l * 0.75), head, a, l * 0.85)
        if (L(head) > 1.5) art(head, 1.0, 0.9, 1.65, a)
        if (rich && depth[head] > l + 1.7) place(() => F.bench(M, w * 0.75), head, a, l + 0.6, w * 0.75, 0.5)
      }
      // wardrobes go on a wall without a door first: beside a door they are the first thing one walks into
      ;[...ranked().filter((q) => !block[q].length), ...ranked().filter((q) => block[q].length)].find((q) => q !== head && L(q) > 1.2 && runAlong((l) => F.wardrobe(M, l, Math.min(2.6, H - 0.25)), q, W * D < 15 ? 1.7 : 3, 1.1, 0.34, 0.7))
      if (W * D > 15) corner(() => F.armchair(M, M.accent), 0.95)
      corner(() => F.plant(M, 0.8, seed + 5), 0.55)
      curtains()
    },
    bath() {
      const s = ranked()[0]
      const vl = Math.max(0.8, Math.min(1.8, L(s) - 1.3))
      const tub = W * D > 8 && Math.max(W, D) > 2.6
      const shower = [Math.min(1.4, W * 0.48), Math.min(1.5, D * 0.42)]
      const corners = []
      for (const q of ['n', 's']) for (const a of [shower[0] / 2 + 0.02, W - shower[0] / 2 - 0.02]) corners.push([q, a])
      corners.some(([q, a]) => place(() => F.walkInShower(M, shower[0], shower[1], 2.2), q, a, shower[1] / 2 + 0.02, shower[0], shower[1]))
      const walls = ranked()
      walls.some((q) => [span(q)[0] + vl / 2 + 0.05, mid(q), span(q)[1] - vl / 2 - 0.05].some((a) => place(() => F.vanity(M, vl), q, a, 0.3, vl, 0.6)))
      walls.some((q) => [span(q)[1] - 0.4, span(q)[0] + 0.4, mid(q)].some((a) => place(() => F.wc(M), q, a, 0.3, 0.52, 0.8)))
      if (tub) ['n', 's', 'w', 'e'].some((q) => len[q] > 2.1 && [len[q] / 2, len[q] - 1.1, 1.1].some((a) => place(() => F.bathtub(M), q, a, 0.62, 2.0, 1.1)))
      const t = walls.find((q) => L(q) > 0.7 && place(() => F.towelRail(M), q, span(q)[0] + 0.4, 0.05, 0.62, 0.12))
      void t
    },
    wc() {
      const w = ranked()
      w.some((q) => [mid(q), span(q)[0] + 0.4].some((a) => place(() => F.wc(M), q, a, 0.3, 0.52, 0.8)))
      w.some((q) => [mid(q), span(q)[1] - 0.45].some((a) => place(() => F.vanity(M, 0.8), q, a, 0.3, 0.8, 0.6)))
    },
    study() {
      const s = ranked().find((q) => L(q) > 1.6)
      if (s) {
        const bl = Math.min(2.6, L(s) - 0.2)
        place(() => F.credenza(M, bl), s, mid(s), 0.28, bl, 0.5) && art(s, 1.2, 1.0, 1.3)
      }
      const axis = W >= D ? 'n' : 'w'
      along(
        () => {
          const t = table(1.5, 0.75, false)
          const c = F.diningChair(M, M.leather)
          c.position.set(0, 0, 0.62)
          c.rotation.y = Math.PI
          t.add(c)
          return t
        },
        axis,
        len[axis] / 2,
        depth[axis] / 2,
        1.6,
        1.7
      )
      corner(() => F.armchair(M), 0.95)
      corner(() => F.plant(M, 0.8, seed + 2), 0.55)
      curtains()
    },
    hall() {
      const s = ranked().find((q) => depth[q] > 1.5 && L(q) > 1.3)
      if (s && place(() => F.credenza(M, 1.1), s, mid(s), 0.27, 1.1, 0.48)) art(s, 0.8, 1.0, 1.15)
      else {
        const q = ranked()[0]
        if (L(q) > 1.2) art(q, 0.9, 1.1)
      }
      if (Math.max(W, D) > 3) {
        const q = ranked()[0]
        for (const f of [0.18, 0.82]) if (L(q) > 2.4) drop(F.sconce(M), q, span(q)[0] + L(q) * f, 0.02, 1.7)
      }
    },
    wardrobe() {
      const s = ranked()
      for (const q of [s[0], OPP[s[0]]]) {
        // both sides only when there is room to stand between them
        if (depth[q] > (q === s[0] ? 1.35 : 2.2)) runAlong((l) => F.wardrobe(M, l, Math.min(2.6, H - 0.25)), q, 3.4, 0.8, 0.34, 0.7)
      }
      if (depth[s[0]] > 2.6) place(() => F.bench(M, 0.8), s[0], len[s[0]] / 2, depth[s[0]] / 2, 0.8, 0.46)
    },
    laundry() {
      const s = ranked()[0]
      runAlong(washRun, s, 2.6, 1.3, 0.34, 0.66) || ranked().find((q) => runAlong(washRun, q, 2.6, 1.3, 0.34, 0.66))
    },
    store() {
      const s = ranked()[0]
      if (depth[s] > 1.4) runAlong((l) => F.wardrobe(M, l, Math.min(2.5, H - 0.3)), s, 3, 0.8, 0.34, 0.7)
      else {
        // a cupboard: open shelves with boxes and folded linen, so it reads as what it is
        // (placed against the back wall even where the door's clearance would forbid a cupboard in a room)
        const back = ['n', 's', 'w', 'e'].filter((q) => !block[q].length).sort((p, q) => len[q] - len[p])[0] || s
        const l = Math.min(len[back] - 0.1, 1.6)
        const d = Math.min(0.42, depth[back] * 0.55)
        if (l > 0.5 && d > 0.2) {
          drop(
            (() => {
              const k = new THREE.Group()
              for (let i = 0; i < 5; i++) F.rb(k, l, 0.025, d, M.joinery, 0, 0.12 + i * 0.42, 0, 0.004)
              for (const x of [-l / 2, l / 2]) F.rb(k, 0.025, 1.9, d, M.joinery, x, 0.1, 0, 0.004)
              let q = 3
              for (let i = 0; i < 4; i++)
                for (let j = 0; j < Math.floor(l / 0.34); j++) {
                  q = (q * 37) % 11
                  if (q % 3 === 0) continue
                  const w = 0.24 + (q % 4) * 0.02
                  F.rb(k, w, 0.2 + (q % 3) * 0.04, d * 0.8, q % 2 ? M.linen : M.stone, -l / 2 + 0.2 + j * 0.34, 0.145 + i * 0.42, 0, 0.01)
                }
              return k
            })(),
            back,
            len[back] / 2,
            d / 2 + 0.02
          )
          occ.push(foot(back, len[back] / 2, d / 2 + 0.02, l, d))
        }
      }
    },
    stairs() {
      const s = W >= D ? 'w' : 's'
      if (upper) {
        // upstairs the flight arrives through an opening in the floor: a glass balustrade round it
        const w = Math.min(1.1, len[s] - 0.1)
        const [x, z] = at(s, len[s] - w / 2 - 0.03, depth[s] / 2)
        const t = new THREE.Group()
        const run = depth[s] - 0.9
        F.rb(t, 0.03, 1.0, run, M.glass, -w / 2, 0, 0.45, 0.002, { cast: false })
        F.rb(t, 0.05, 0.05, run, M.bronze, -w / 2, 1.0, 0.45, 0.01)
        t.position.set(x, 0, z)
        t.rotation.y = YAW[s] + Math.PI
        g.add(t)
        occ.push(foot(s, len[s] - w / 2 - 0.03, depth[s] / 2, w + 0.1, depth[s] - 1.2))
        return
      }
      // a straight flight rising along the longer side
      const run = depth[s]
      const w = Math.min(1.1, len[s] - 0.1)
      const n = Math.max(6, Math.round(run / 0.27))
      const t = new THREE.Group()
      for (let i = 0; i < n; i++) F.rb(t, w, 0.06, run / n + 0.03, M.joinery, 0, 0.12 + (i * (H - 0.2)) / n, -run / 2 + (run / n) * (n - i - 0.5), 0.004)
      F.rb(t, 0.03, H * 0.5, run, M.glass, w / 2, 0.4, 0, 0.002, { cast: false })
      const [x, z] = at(s, len[s] - w / 2 - 0.03, run / 2)
      t.position.set(x, 0, z)
      t.rotation.y = YAW[s] + Math.PI
      g.add(t)
      occ.push(foot(s, len[s] - w / 2 - 0.03, run / 2, w, run - 1.0))
    },
    garage() {
      const s = W >= D ? 'n' : 'w'
      place(() => car(M), s, len[s] / 2, depth[s] / 2, 1.95, 4.6, {}) || place(() => car(M), s === 'n' ? 'w' : 'n', depth[s] / 2, len[s] / 2, 1.95, 4.6)
      const q = ranked().find((k) => L(k) > 1.6)
      if (q) place(() => F.wardrobe(M, Math.min(2.4, L(q) - 0.2), 2.2), q, span(q)[0] + Math.min(2.4, L(q) - 0.2) / 2 + 0.1, 0.34, Math.min(2.4, L(q) - 0.2), 0.7)
    },
    terrace() {
      const s = W >= D ? (block.s.length ? 'n' : 's') : block.e.length ? 'w' : 'e' // the open side
      const l = Math.min(2.4, len[s] - 0.8)
      if (l > 1.4) place(() => F.outdoorSofa(M, l), s, l / 2 + 0.3, 0.6, l, 1.0, { turn: 0 })
      if (len[s] > 5) for (const k of [0, 1]) place(() => F.lounger(M), s, len[s] - 0.8 - k * 1.0, 1.1, 0.75, 2.05)
      corner(() => F.planterOlive(M, 0.6, seed + 1), 0.6)
    },
  }
  ;(KIT[room.type] || KIT.hall)()
  return occ
}

/** A quiet, simple saloon for garages. */
function car(M) {
  const g = new THREE.Group()
  F.rb(g, 1.8, 0.5, 4.4, M.stoneDark, 0, 0.28, 0, 0.2)
  F.rb(g, 1.5, 0.46, 2.2, M.blackGlass, 0, 0.74, -0.15, 0.2)
  F.rb(g, 1.46, 0.06, 1.5, M.stoneDark, 0, 1.17, -0.15, 0.03)
  for (const x of [-0.82, 0.82])
    for (const z of [-1.4, 1.4]) {
      const w = F.cyl(g, 0.33, 0.33, 0.22, M.blackGlass, x, 0, z, 24)
      w.rotation.z = Math.PI / 2
      w.position.y = 0.33
    }
  F.rb(g, 1.5, 0.06, 0.03, M.cove, 0, 0.6, 2.19, 0.01, { cast: false })
  return g
}
