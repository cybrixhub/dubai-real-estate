import * as THREE from 'three'
import { canvasTexture } from '../three/materials.js'
import { explorerMaterials } from '../explorer/materials.js'
import { mulberry32 } from '../lib/random.js'

/** Furniture wood: one continuous grain, no floorboard joints. */
const TONE = { oak: '#c49b72', walnut: '#6b4a33', travertine: '#5b4636' }
const cache = {}

export function homeMaterials(palette = 'oak') {
  if (cache[palette]) return cache[palette]
  const map = canvasTexture(512, 512, (g, w, h) => {
    const rnd = mulberry32(11)
    g.fillStyle = TONE[palette] || TONE.oak
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < 260; i++) {
      const x = rnd() * w
      const light = rnd() > 0.55
      g.strokeStyle = light ? `rgba(255,235,205,${0.03 + rnd() * 0.06})` : `rgba(50,28,12,${0.03 + rnd() * 0.07})`
      g.lineWidth = 0.6 + rnd() * 2.6
      g.beginPath()
      g.moveTo(x, -5)
      g.bezierCurveTo(x + (rnd() - 0.5) * 22, h * 0.33, x + (rnd() - 0.5) * 22, h * 0.66, x, h + 5)
      g.stroke()
    }
  })
  const joinery = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.52, map })
  return (cache[palette] = { ...explorerMaterials(palette), joinery, doorPanel: joinery })
}
