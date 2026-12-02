import * as THREE from 'three'
import * as F from '../explorer/furniture.js'
import { homeMaterials } from './veneer.js'
import { mergeStatic } from '../explorer/merge.js'
import { furnishRoom } from './furnish.js'
import { WET } from './model.js'
import { grassTexture, stoneTexture } from '../three/materials.js'

/*
 * Any floor-plan model → 3D. Two groups: `shell` (the bare home) and `decor` (furniture), merged per
 * material, plus `ceiling`, which only exists while the camera is inside.
 */
const DOOR_H = 2.35

/** Floor rectangle with world-scaled UVs, so boards and tiles keep their real size in every room. */
function floorTile(parent, mat, [x0, z0, x1, z1], y, su, sv) {
  const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2)
  const uv = geo.attributes.uv
  const p = geo.attributes.position
  const cx = (x0 + x1) / 2
  const cz = (z0 + z1) / 2
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + cx) * su, (p.getZ(i) + cz) * sv)
  F.mesh(parent, geo, mat, cx, y, cz, { cast: false })
}

export function* buildHome(model, { rich = true, bare = false } = {}) {
  const M = homeMaterials(model.palette)
  const H = model.height
  const B = model.bounds
  const shell = new THREE.Group()
  const decor = new THREE.Group()
  const ceiling = new THREE.Group()
  const footprints = []
  yield { p: 0.1, label: 'Laying the floors' }

  // slab
  // upstairs, the flight comes up through an opening in the floor
  const well = (r) => model.upper && r.type === 'stairs'
  for (const r of model.rooms) if (!well(r)) for (const [x0, z0, x1, z1] of r.tiles) F.rb(shell, x1 - x0 + 0.2, 0.18, z1 - z0 + 0.2, M.stoneDark, (x0 + x1) / 2, -0.2, (z0 + z1) / 2, 0, { cast: false })
  for (const r of model.rooms) {
    if (well(r)) {
      for (const t of r.tiles) floorTile(shell, M.stoneDark, t, -1.2, 0.5, 0.5)
      continue
    }
    const wood = !WET.has(r.type) && !['kitchen', 'terrace', 'garage', 'store'].includes(r.type)
    const mat = wood ? M.floorWood : r.type === 'terrace' ? M.terraceTile : WET.has(r.type) ? M.bathFloor : M.stone
    for (const t of r.tiles) floorTile(shell, mat, t, 0, wood ? 1 / 14 : 0.5, wood ? 1 / 8 : 0.5)
    if (r.type !== 'terrace') for (const [x0, z0, x1, z1] of r.tiles) F.mesh(ceiling, new THREE.PlaneGeometry(x1 - x0 + 0.1, z1 - z0 + 0.1).rotateX(Math.PI / 2), M.ceiling, (x0 + x1) / 2, H, (z0 + z1) / 2, { cast: false, receive: false })
  }
  yield { p: 0.25, label: 'Raising the walls' }

  for (const w of model.walls) {
    const cx = (w.x0 + w.x1) / 2
    const cz = (w.z0 + w.z1) / 2
    const sx = w.x1 - w.x0
    const sz = w.z1 - w.z0
    if (w.kind === 'rail') {
      F.rb(shell, sx, 1.05, sz, M.glass, cx, 0.02, cz, 0, { cast: false })
      F.rb(shell, sx + 0.02, 0.04, sz + 0.02, M.bronze, cx, 1.06, cz, 0)
      continue
    }
    F.rb(shell, sx, H, sz, M.plaster, cx, 0, cz, 0)
    F.rb(shell, sx + 0.024, 0.09, sz + 0.024, M.linen, cx, 0, cz, 0, { cast: false }) // skirting
    F.rb(shell, sx, 0.012, sz, M.stoneDark, cx, H, cz, 0, { cast: false }) // cut line, seen from above
  }
  yield { p: 0.4, label: 'Fitting doors and glass' }

  for (const o of model.openings) {
    if (o.kind === 'open') continue
    const w = o.b - o.a
    const c = (o.a + o.b) / 2
    const g = new THREE.Group()
    if (o.axis === 'x') g.position.set(c, 0, o.at)
    else {
      g.position.set(o.at, 0, c)
      g.rotation.y = Math.PI / 2
    }
    shell.add(g)
    const t = o.t
    if (o.kind === 'door' || o.kind === 'entry') {
      F.rb(g, w, H - DOOR_H - 0.06, t, M.plaster, 0, DOOR_H + 0.06, 0, 0)
      F.rb(g, w, 0.012, t, M.stoneDark, 0, H, 0, 0, { cast: false })
      if (w < 1.35) g.add(F.door(M, w - 0.1, DOOR_H, 1.5))
    } else {
      const sill = o.high ? 1.5 : 0.08
      const head = o.high ? 2.2 : H - 0.22
      if (sill > 0.1) F.rb(g, w, sill, t, M.plaster, 0, 0, 0, 0)
      F.rb(g, w, H - head, t, M.plaster, 0, head, 0, 0)
      F.rb(g, w, 0.012, t, M.stoneDark, 0, H, 0, 0, { cast: false })
      const panes = Math.max(1, Math.round(w / 1.25))
      const pw = w / panes
      const slide = o.kind === 'slider' && w > 1.6
      for (let i = 0; i < panes; i++) {
        const x = -w / 2 + pw * (i + 0.5)
        if (slide && Math.abs(x) < 0.62 + (panes % 2 ? 0 : 0.05)) continue // the open leaf
        F.rb(g, pw - 0.04, head - sill - 0.06, 0.02, M.glass, x, sill + 0.03, 0, 0, { cast: false })
      }
      for (let i = 0; i <= panes; i++) {
        const x = -w / 2 + pw * i
        if (slide && panes % 2 === 0 && Math.abs(x) < 0.1) continue
        F.rb(g, 0.045, head - sill, 0.07, M.bronze, x, sill, 0, 0)
      }
      if (!slide) F.rb(g, w, 0.05, 0.08, M.bronze, 0, sill, 0, 0)
      F.rb(g, w, 0.05, 0.08, M.bronze, 0, head - 0.05, 0, 0)
    }
  }
  mergeStatic(shell)
  if (bare) return { shell, decor, ceiling, footprints, bounds: B }
  yield { p: 0.55, label: 'Arranging the furniture' }

  // downlights: a few per room, part of the ceiling
  for (const r of model.rooms) {
    if (r.type === 'terrace') continue
    const [x0, z0, x1, z1] = r.rect
    const nx = Math.max(1, Math.round((x1 - x0) / 2.2))
    const nz = Math.max(1, Math.round((z1 - z0) / 2.2))
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) F.cyl(ceiling, 0.05, 0.05, 0.012, M.bulbWarm, x0 + ((x1 - x0) * (i + 0.5)) / nx, H - 0.014, z0 + ((z1 - z0) * (k + 0.5)) / nz, 14, { cast: false, receive: false })
  }
  mergeStatic(ceiling)

  let n = 0
  for (const r of model.rooms) {
    footprints.push(...furnishRoom(decor, M, r, model.openings, { H, rich, seed: ++n, upper: !!model.upper }).map((f) => ({ room: r.id, f })))
    yield { p: 0.55 + (0.35 * n) / model.rooms.length, label: 'Arranging the furniture' }
  }
  mergeStatic(decor)
  return { shell, decor, ceiling, footprints, bounds: B }
}

/** A house stands on its own ground (a garage, a porch, a front door at street level); an apartment is up in the air. */
const onGround = (model, kind) => kind === 'garden' || (!model.upper && model.rooms.some((r) => r.type === 'garage' || (r.type === 'terrace' && /porch|lawn|garden|court|drive/i.test(r.name || ''))))

/** The plot round a house, as seen from above: paving at the walls, lawn beyond, trees at the edge. */
function plot(model) {
  const g = new THREE.Group()
  const B = model.bounds
  const [cx, cz] = [(B.x0 + B.x1) / 2, (B.z0 + B.z1) / 2]
  const [w, d] = [B.x1 - B.x0, B.z1 - B.z0]
  const size = Math.max(w, d)
  const lawnTex = grassTexture([Math.round(size / 2.5), Math.round(size / 2.5)])
  const lawn = new THREE.MeshStandardMaterial({ map: lawnTex, color: '#b9c79a', roughness: 1 })
  lawn.userData.ownsMaps = true
  const L = new THREE.Mesh(new THREE.PlaneGeometry(size * 3.2, size * 3.2).rotateX(-Math.PI / 2), lawn)
  L.position.set(cx, -0.235, cz)
  L.receiveShadow = true
  g.add(L)
  const paveTex = stoneTexture('#d8cdbb', [Math.round((w + 5) / 1.2), Math.round((d + 5) / 1.2)], 1)
  const pave = new THREE.MeshStandardMaterial({ map: paveTex, roughness: 0.9 })
  pave.userData.ownsMaps = true
  const P = new THREE.Mesh(new THREE.PlaneGeometry(w + 5, d + 5).rotateX(-Math.PI / 2), pave)
  P.position.set(cx, -0.225, cz)
  P.receiveShadow = true
  g.add(P)
  // a ring of trees, never on the paving
  const trunk = new THREE.MeshStandardMaterial({ color: '#7b6248', roughness: 1 })
  const leaf = new THREE.MeshStandardMaterial({ color: '#7f9a62', roughness: 0.95, flatShading: true })
  trunk.userData.disposable = leaf.userData.disposable = true
  const n = Math.max(8, Math.min(22, Math.round(size)))
  let s = 11
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd() * 0.3
    const r = 1 + rnd() * 0.25
    const x = cx + Math.cos(a) * (w / 2 + 4.5) * r
    const z = cz + Math.sin(a) * (d / 2 + 4.5) * r
    const h = 2.6 + rnd() * 2
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, h * 0.45, 6), trunk)
    t.position.set(x, h * 0.22 - 0.23, z)
    t.castShadow = true
    const c = new THREE.Mesh(new THREE.IcosahedronGeometry(h * 0.33, 0), leaf)
    c.position.set(x, h * 0.62, z)
    c.scale.y = 1.15
    c.castShadow = true
    g.add(t, c)
  }
  return g
}

/** What you see through the windows: a painted horizon, cheap enough to be free. */
export function buildOutside(kind, model) {
  const g = new THREE.Group()
  const B = model.bounds
  const cx = (B.x0 + B.x1) / 2
  const cz = (B.z0 + B.z1) / 2
  const c = document.createElement('canvas')
  c.width = 2048
  c.height = 256
  const x = c.getContext('2d')
  let s = 7
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  if (kind === 'garden') {
    for (let i = 0; i < 520; i++) {
      x.fillStyle = `rgba(${104 + rnd() * 50},${122 + rnd() * 40},${78 + rnd() * 30},0.9)`
      const px = rnd() * 2048
      const r = 8 + rnd() * 20
      x.beginPath()
      x.ellipse(px, 232 - rnd() * 22, r, r * (0.7 + rnd() * 0.6), 0, 0, 7)
      x.fill()
    }
  } else {
    for (let l = 0; l < 3; l++)
      for (let i = 0; i < 120; i++) {
        const w = 12 + rnd() * 26
        const h = (30 + rnd() * rnd() * 170) * (0.6 + l * 0.2)
        const px = rnd() * 2048
        const k = 196 - l * 22 + rnd() * 10
        x.fillStyle = `rgb(${k},${k - 8},${k - 24})`
        x.fillRect(px, 256 - h, w, h)
        x.fillStyle = 'rgba(255,244,222,0.22)'
        for (let wy = 256 - h + 5; wy < 250; wy += 7) x.fillRect(px + 2, wy, w - 4, 2)
      }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.repeat.x = kind === 'garden' ? 2 : 1
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.BackSide, depthWrite: false, toneMapped: true })
  mat.userData.ownsMaps = true
  // the horizon always stands well beyond the home, however large it is
  const size = Math.max(B.x1 - B.x0, B.z1 - B.z0)
  const R = kind === 'garden' ? Math.max(46, size * 2.4) : Math.max(150, size * 5)
  const band = new THREE.Mesh(new THREE.CylinderGeometry(R, R, R * 0.3, 48, 1, true), mat)
  band.position.set(cx, kind === 'garden' ? R * 0.14 : -R * 0.02, cz)
  band.renderOrder = -1
  g.add(band)
  const ground = new THREE.MeshStandardMaterial({ color: kind === 'garden' ? '#b3b88e' : '#d9ccb4', roughness: 1 })
  ground.userData.disposable = true
  if (onGround(model, kind)) g.add(plot(model))
  const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 48).rotateX(-Math.PI / 2), ground)
  disc.position.set(cx, kind === 'garden' ? -0.24 : -22, cz)
  disc.receiveShadow = kind === 'garden'
  g.add(disc)
  return g
}
