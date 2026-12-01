import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, PerformanceMonitor } from '@react-three/drei'
import gsap from 'gsap'
import { tier, weakGPU, prefersReducedMotion } from '../lib/device.js'
import { tuneRenderer } from '../lib/gpu.js'
import { skyEquirect, sunDirection } from '../three/sky.js'
import { precompile, warmRender } from '../three/warmup.js'
import { disposeTree } from '../explorer/merge.js'
import { buildHome, buildOutside } from './build.js'
import { planWalk } from './walk.js'

const SUN = sunDirection(0.62, 0.28)
const MAX_DPR = weakGPU ? 1 : tier === 2 ? 1.5 : 1.35
const breathe = () => new Promise((r) => setTimeout(r, 0))

function Sky() {
  const { gl, scene } = useThree()
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl)
    const sky = skyEquirect({ warm: 1, sunU: 0.62, sunV: 0.32 })
    const rt = pm.fromEquirectangular(sky)
    scene.background = sky
    scene.environment = rt.texture
    scene.environmentIntensity = 0.75
    pm.dispose()
    return () => {
      rt.dispose()
      sky.dispose()
      scene.background = scene.environment = null
    }
  }, [gl, scene])
  return null
}

const World = forwardRef(function World({ model, P }, ref) {
  const { gl, scene, camera, invalidate, size } = useThree()
  const ctrl = useThree((s) => s.controls)
  const ctrlRef = useRef(null)
  ctrlRef.current = ctrl
  const sun = useRef()
  const lamp = useRef()
  const S = useRef({ mode: 'model', t: 0, target: 0, home: null, walk: null, ready: false, shadow: 0, out: {}, tl: null, room: undefined, blend: false }).current

  const fov = () => (S.mode === 'walk' ? (camera.aspect < 0.8 ? 80 : camera.aspect < 1.2 ? 72 : 64) : camera.aspect < 1 ? 46 : 36)
  const center = () => new THREE.Vector3((model.bounds.x0 + model.bounds.x1) / 2, 0, (model.bounds.z0 + model.bounds.z1) / 2)
  const span = () => Math.max(model.bounds.x1 - model.bounds.x0, (model.bounds.z1 - model.bounds.z0) * 1.15)
  const shade = () => {
    S.shadow = 2
    invalidate()
  }

  /** Puts the camera where the visit is at S.t. */
  const apply = () => {
    if (S.mode !== 'walk' || !S.walk || !S.home) return
    const o = S.walk.sample(S.t, S.out)
    camera.position.set(o.x, o.y, o.z)
    camera.lookAt(o.lx, o.ly, o.lz)
    S.home.ceiling.visible = o.y < model.height - 0.15
    // the wide indoor lens eases in as the camera comes down to eye level
    const f = THREE.MathUtils.lerp(fov() + (o.wide || 0) * 10, 42, THREE.MathUtils.smoothstep(o.y, 1.6, model.height + 3))
    if (Math.abs(camera.fov - f) > 0.05) {
      camera.fov = f
      camera.updateProjectionMatrix()
    }
    P.current.onPose?.(o.x, o.z, Math.atan2(o.lx - o.x, -(o.lz - o.z)))
    if (o.room !== S.room) {
      S.room = o.room
      P.current.onRoom?.(o.room)
    }
    P.current.onT?.(S.t)
  }

  const modelPose = (top) => {
    const c = center()
    const d = (span() * (camera.aspect < 1 ? 0.95 / camera.aspect : 1.3)) / (2 * Math.tan((36 * Math.PI) / 360))
    return top ? new THREE.Vector3(c.x, d * 0.95, c.z + 0.02) : new THREE.Vector3(c.x + d * 0.24, d * 0.84, c.z + d * 0.5)
  }
  const orbitTo = (top, dur = 1.4) => {
    const c = center()
    const to = modelPose(top)
    const from = camera.position.clone()
    const look = new THREE.Vector3()
    camera.getWorldDirection(look)
    const lookFrom = from.clone().addScaledVector(look, 6)
    const f0 = camera.fov
    const k = { v: 0 }
    S.tl?.kill()
    S.blend = false
    if (ctrlRef.current) ctrlRef.current.enabled = false
    S.home.ceiling.visible = false
    const settle = () => {
      const o = ctrlRef.current
      if (!o) return
      o.target.copy(c)
      o.minDistance = span() * 0.5
      o.maxDistance = span() * 4
      o.enabled = true
      o.update()
      invalidate()
    }
    if (!dur || prefersReducedMotion) {
      camera.position.copy(to)
      camera.fov = fov()
      camera.updateProjectionMatrix()
      camera.lookAt(c)
      return settle()
    }
    S.tl = gsap.to(k, {
      v: 1,
      duration: dur,
      ease: 'power3.inOut',
      onUpdate: () => {
        camera.position.lerpVectors(from, to, k.v)
        camera.fov = THREE.MathUtils.lerp(f0, fov(), k.v)
        camera.updateProjectionMatrix()
        camera.lookAt(look.lerpVectors(lookFrom, c, k.v))
        invalidate()
      },
      onComplete: settle,
    })
  }
  /** Glide from wherever the visitor was looking into the walkthrough. */
  const enterWalk = () => {
    const from = camera.position.clone()
    const look = new THREE.Vector3()
    camera.getWorldDirection(look)
    const l0 = from.clone().addScaledVector(look, 6)
    const f0 = camera.fov
    S.t = S.target
    const o = S.walk.sample(S.t, {})
    const to = new THREE.Vector3(o.x, o.y, o.z)
    const l1 = new THREE.Vector3(o.lx, o.ly, o.lz)
    const k = { v: 0 }
    S.tl?.kill()
    S.blend = true
    if (ctrlRef.current) ctrlRef.current.enabled = false
    S.tl = gsap.to(k, {
      v: 1,
      duration: prefersReducedMotion ? 0.01 : 1.1,
      ease: 'power2.inOut',
      onUpdate: () => {
        camera.position.lerpVectors(from, to, k.v)
        camera.lookAt(look.lerpVectors(l0, l1, k.v))
        camera.fov = THREE.MathUtils.lerp(f0, o.y > model.height ? 42 : fov(), k.v)
        camera.updateProjectionMatrix()
        invalidate()
      },
      onComplete: () => {
        S.blend = false
        apply()
        invalidate()
      },
    })
  }

  useImperativeHandle(ref, () => ({
    /** 'walk' | 'model' | 'top' */
    mode(m) {
      if (!S.ready || (m === 'walk' && !S.walk)) return
      const was = S.mode
      S.mode = m === 'walk' ? 'walk' : 'model'
      if (m !== 'walk') orbitTo(m === 'top')
      else if (was !== 'walk') enterWalk()
    },
    seek(t, direct) {
      S.target = THREE.MathUtils.clamp(t, 0, 1)
      if (S.mode !== 'walk' || S.blend) return
      if (direct) {
        S.t = S.target
        apply()
      }
      invalidate()
    },
    furnished(on) {
      const d = S.home?.decor
      if (!d) return
      gsap.killTweensOf(d.scale)
      d.visible = true
      gsap.to(d.scale, {
        y: on ? 1 : 0.001,
        duration: prefersReducedMotion ? 0.01 : 0.7,
        ease: on ? 'power3.out' : 'power2.in',
        onUpdate: () => invalidate(),
        onComplete: () => {
          d.visible = on
          shade()
        },
      })
    },
    /** The current view as an image (used by the admin panel for cover pictures). */
    shot(type = 'image/webp', quality = 0.86) {
      gl.render(scene, camera)
      const src = gl.domElement
      const c = document.createElement('canvas')
      c.width = 1200
      c.height = 900
      const k = Math.max(c.width / src.width, c.height / src.height)
      c.getContext('2d').drawImage(src, (c.width - src.width * k) / 2, (c.height - src.height * k) / 2, src.width * k, src.height * k)
      return c.toDataURL(type, quality)
    },
    stops: () => S.walk?.stops || [],
    seconds: () => S.walk?.seconds || 40,
  }))

  useEffect(() => {
    let alive = true
    let rise
    const made = []
    ;(async () => {
      const prog = (p, l) => P.current.onProgress?.(p, l)
      prog(0.04, 'Reading the plan')
      await breathe()
      const it = buildHome(model, { rich: tier === 2 })
      let home
      for (;;) {
        if (!alive) return
        const s = it.next()
        if (s.done) {
          home = s.value
          break
        }
        prog(s.value.p, s.value.label)
        await breathe() // one step per task: the page never freezes while it builds
      }
      const outside = buildOutside(model.outside || 'city', model)
      made.push(home.shell, home.decor, home.ceiling, outside)
      S.home = home
      prog(0.92, 'Planning the visit')
      await breathe()
      S.walk = planWalk(model, home.footprints)
      if (!alive) return
      scene.add(home.shell, home.decor, home.ceiling, outside)

      // the sun covers just this home, so a small shadow map stays sharp
      const c = center()
      const r = span() * 0.85
      const l = sun.current
      l.position.copy(c).addScaledVector(SUN, r * 3)
      l.target.position.copy(c)
      l.target.updateMatrixWorld()
      Object.assign(l.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: r, far: r * 6 })
      l.shadow.camera.updateProjectionMatrix()
      gl.shadowMap.autoUpdate = false

      prog(0.95, 'Lighting')
      camera.position.copy(modelPose(false))
      camera.fov = fov()
      camera.updateProjectionMatrix()
      camera.lookAt(c)
      try {
        await precompile(gl, scene, camera, { alive: () => alive })
        if (!alive) return
        warmRender(gl, scene, camera, { screen: true })
      } catch {
        /* compiled on first use */
      }
      while (alive && !ctrlRef.current) await new Promise((q) => setTimeout(q, 30))
      if (!alive) return
      S.ready = true
      prog(1, 'Ready')
      P.current.onReady?.()
      orbitTo(false, 0)
      if (prefersReducedMotion) return shade()
      // the drawing becomes a home: walls rise, then the furniture settles in
      home.shell.scale.y = 0.01
      home.decor.scale.y = 0.001
      rise = gsap.timeline({ onUpdate: () => invalidate(), onComplete: shade })
      rise.to(home.shell.scale, { y: 1, duration: 1.3, ease: 'power3.inOut' }, 0.1)
      rise.to(home.decor.scale, { y: 1, duration: 0.8, ease: 'back.out(1.3)' }, 1.1)
    })().catch((e) => {
      console.error('[plans] build failed', e)
      if (alive) P.current.onError?.()
    })
    return () => {
      alive = false
      rise?.kill()
      S.tl?.kill()
      if (S.home) gsap.killTweensOf(S.home.decor.scale)
      made.forEach(disposeTree)
      S.home = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model])

  useFrame((_, dt) => {
    if (S.shadow > 0) {
      gl.shadowMap.needsUpdate = true
      S.shadow--
      invalidate()
    }
    if (S.mode === 'walk' && !S.blend && S.walk) {
      const d = S.target - S.t
      if (Math.abs(d) > 1e-5) {
        S.t = Math.abs(d) < 4e-5 ? S.target : S.t + d * (1 - Math.exp(-Math.min(dt, 0.05) * 14))
        apply()
        invalidate()
      }
    }
    if (lamp.current) {
      lamp.current.intensity = camera.position.y < model.height ? 5 : 0
      lamp.current.position.set(camera.position.x, camera.position.y + 0.5, camera.position.z)
    }
  })

  useEffect(() => {
    camera.aspect = size.width / Math.max(1, size.height)
    camera.fov = fov()
    camera.updateProjectionMatrix()
    if (!S.blend) apply()
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.width, size.height])

  return (
    <>
      <hemisphereLight args={['#fdf4e6', '#cdb79a', 0.95]} />
      <directionalLight ref={sun} color="#ffe3bf" intensity={2.4} castShadow={tier === 2} shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.03} shadow-radius={4} />
      <pointLight ref={lamp} color="#ffd6a8" intensity={0} distance={9} decay={2} />
    </>
  )
})

/** Drops the render resolution when frames run slow, restores it when there is headroom. */
function Adaptive() {
  const setDpr = useThree((s) => s.setDpr)
  const max = Math.min(window.devicePixelRatio || 1, MAX_DPR)
  return <PerformanceMonitor ms={250} iterations={6} onChange={({ factor }) => setDpr(Math.max(0.7, 0.7 + factor * (max - 0.7)))} />
}

const PlanScene = forwardRef(function PlanScene({ model, ...cb }, ref) {
  const P = useRef(cb)
  P.current = cb
  return (
    <Canvas
      frameloop="demand"
      dpr={[1, MAX_DPR]}
      shadows={tier === 2 ? 'percentage' : false}
      camera={{ fov: 36, near: 0.06, far: 600, position: [20, 20, 20] }}
      gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.02 }}
      onCreated={({ gl }) => tuneRenderer(gl)}
    >
      <Adaptive />
      <Sky />
      <OrbitControls makeDefault enabled={false} enablePan={false} enableDamping dampingFactor={0.08} maxPolarAngle={1.35} minPolarAngle={0.02} rotateSpeed={0.6} />
      <World ref={ref} model={model} P={P} />
    </Canvas>
  )
})
export default PlanScene
