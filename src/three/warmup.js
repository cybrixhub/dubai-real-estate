import * as THREE from 'three'

/*
 * Shader warm-up by *rendering* (ground truth), into tiny offscreen targets:
 *  - `screen`: a target flagged like an XR/screen target with sRGB output, so three.js picks
 *    exactly the program variants used on the canvas (tone mapping + sRGB) — compileAsync
 *    alone does not always produce those, which showed up as stalls on first view.
 *  - `offscreen`: a plain linear target — the variants used by render-to-texture passes
 *    (e.g. the water reflection).
 * Also renders the (static) shadow maps once.
 */
export function warmRender(gl, scene, camera, { screen = true, offscreen = false } = {}) {
  const prev = gl.getRenderTarget()
  const run = (rt) => {
    gl.setRenderTarget(rt)
    gl.shadowMap.needsUpdate = true
    gl.render(scene, camera)
    rt.dispose()
  }
  try {
    if (offscreen) run(new THREE.WebGLRenderTarget(8, 8))
    if (screen) {
      const rt = new THREE.WebGLRenderTarget(8, 8)
      rt.texture.colorSpace = THREE.SRGBColorSpace
      rt.isXRRenderTarget = true // three.js: treat like the screen (keep tone mapping, sRGB output)
      run(rt)
    }
  } finally {
    gl.setRenderTarget(prev)
  }
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Compiles every program variant a scene needs WITHOUT blocking the page.
 *
 * `renderer.compileAsync` only prepares the variants of the *current* render target, so drawing
 * into another kind of target right after it (reflection pass, sRGB screen target) linked a second
 * set of programs synchronously — on a cold shader cache that froze the page for seconds.
 * Here each variant is submitted up front, the driver links them on its own threads, and we only
 * touch a program (uniform/attribute lookup = a blocking driver call) once it reports complete.
 */
export async function precompile(gl, scene, camera, { screen = true, offscreen = false, alive = () => true, timeout = 20000 } = {}) {
  const prev = gl.getRenderTarget()
  const pending = new Set() // only this scene's programs: other scenes may be compiling at the same time
  const submit = (rt) => {
    const known = new Set(gl.info.programs)
    gl.setRenderTarget(rt)
    try {
      gl.compile(scene, camera)
    } finally {
      gl.setRenderTarget(prev)
      rt.dispose()
    }
    for (const p of gl.info.programs) if (!known.has(p)) pending.add(p)
  }
  if (screen) {
    const rt = new THREE.WebGLRenderTarget(8, 8)
    rt.texture.colorSpace = THREE.SRGBColorSpace
    rt.isXRRenderTarget = true
    submit(rt)
    await pause(0)
  }
  if (offscreen && alive()) submit(new THREE.WebGLRenderTarget(8, 8))
  // upload textures one per slice instead of all inside the first draw
  const textures = new Set()
  scene.traverse((o) => {
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : [])
      for (const k in m) if (m[k]?.isTexture && !m[k].isRenderTargetTexture && m[k].image) textures.add(m[k])
  })
  for (const t of textures) {
    if (!alive()) return
    gl.initTexture(t)
    await pause(0)
  }
  const t0 = performance.now()
  while (pending.size && alive() && performance.now() - t0 < timeout) {
    await pause(24)
    let t = performance.now()
    for (const p of [...pending]) {
      if (!p.isReady()) continue
      pending.delete(p)
      p.getUniforms()
      p.getAttributes()
      if (performance.now() - t > 6) {
        await pause(0)
        t = performance.now()
      }
    }
  }
}
