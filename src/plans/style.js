import * as THREE from 'three'

/*
 * Two ways to see the same home: "realistic" (the textured materials, sky and shadows) and "illustrated"
 * (flat colours in soft tones with drawn outlines, like an architect's animation). Switching only swaps
 * materials on the meshes already built: nothing is rebuilt, nothing is downloaded.
 */
const toonCache = new WeakMap()
let ramp = null
const gradient = () => {
  if (ramp) return ramp
  ramp = new THREE.DataTexture(new Uint8Array([170, 225, 255]), 3, 1, THREE.RedFormat)
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter
  ramp.needsUpdate = true
  return ramp
}

/** The colour a material shows overall: its colour × the average of its picture, if it has one. */
function shade(m) {
  const c = (m.color || new THREE.Color('#ffffff')).clone()
  const img = m.map?.image
  if (img && (img.width || img.videoWidth)) {
    try {
      const k = document.createElement('canvas')
      k.width = k.height = 1
      const g = k.getContext('2d', { willReadFrequently: true })
      g.drawImage(img, 0, 0, 1, 1)
      const [r, gg, b] = g.getImageData(0, 0, 1, 1).data
      c.multiply(new THREE.Color(`rgb(${r},${gg},${b})`))
    } catch {
      /* keep the plain colour */
    }
  }
  // softer and lighter, as drawn
  const hsl = {}
  c.getHSL(hsl)
  // pastel: lighter and calmer, wood turns honey, stone turns cream
  return c.setHSL(hsl.h, Math.min(0.45, hsl.s * 0.85), Math.min(0.93, hsl.l * 0.6 + 0.34))
}

function toon(m) {
  if (toonCache.has(m)) return toonCache.get(m)
  let t
  if (m.transparent && m.opacity < 0.9) t = m // glass stays glass
  else {
    t = new THREE.MeshToonMaterial({ color: shade(m), gradientMap: gradient() })
    t.userData.disposable = true
  }
  toonCache.set(m, t)
  return t
}

/** Outlines of the walls and the furniture (made once, then only shown or hidden). */
function outlines(root) {
  if (root.userData.lines) return root.userData.lines
  const lines = new THREE.Group()
  const mat = new THREE.LineBasicMaterial({ color: '#3b3632', transparent: true, opacity: 0.85 })
  mat.userData.disposable = true
  root.updateMatrixWorld(true)
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry || o.geometry.attributes.position.count > 120000) return
    if (o.material?.transparent && o.material.opacity < 0.9) return
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 28), mat)
    e.matrixAutoUpdate = false
    e.matrix.copy(o.matrixWorld)
    lines.add(e)
  })
  root.userData.lines = lines
  return lines
}

export function applyStyle(groups, style, scene) {
  for (const g of groups) {
    if (!g) continue
    g.traverse((o) => {
      if (!o.isMesh) return
      if (!o.userData.real) o.userData.real = o.material
      o.material = style === 'illustrated' ? (Array.isArray(o.userData.real) ? o.userData.real.map(toon) : toon(o.userData.real)) : o.userData.real
      o.castShadow = style !== 'illustrated' && o.userData.castReal !== false
    })
    if (g.userData.outline) {
      const l = outlines(g)
      if (style === 'illustrated' && !l.parent) scene.add(l)
      l.visible = style === 'illustrated'
    }
  }
}

/** Frees what applyStyle made for these groups. */
export function disposeStyle(groups) {
  for (const g of groups) {
    const l = g?.userData.lines
    if (!l) continue
    l.traverse((o) => o.geometry?.dispose?.())
    l.children[0]?.material?.dispose?.()
    l.removeFromParent()
  }
}
