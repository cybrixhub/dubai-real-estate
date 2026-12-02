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
import { planTour, planWalk } from './walk.js'
import { applyStyle, disposeStyle } from './style.js'

const SUN = sunDirection(0.62, 0.28)
const MAX_DPR = weakGPU ? 1 : tier === 2 ? 1.5 : 1.35
/** A soft plain ground for the illustrated look (hidden otherwise). */
function flatGround(model) {
  const B = model.bounds
  const size = Math.max(B.x1 - B.x0, B.z1 - B.z0)
  const m = new THREE.MeshToonMaterial({ color: '#e9e2d4' })
  m.userData.disposable = true
  const g = new THREE.Mesh(new THREE.CircleGeometry(size * 3 + 20, 48).rotateX(-Math.PI / 2), m)
  g.position.set((B.x0 + B.x1) / 2, -0.25, (B.z0 + B.z1) / 2)
  g.visible = false
  return g
}
/**
 * Where each floor sits over the first: the floors meet at the stairs when both show them, otherwise at their
 * middle (only if they then really sit on each other: two different staircases must not shift a floor aside).
 */
export function alignFloors(models) {
  const stairs = (m) => m.rooms.find((r) => r.type === 'stairs')?.rect
  const mid = (r) => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2]
  const box = (m) => [m.bounds.x0, m.bounds.z0, m.bounds.x1, m.bounds.z1]
  const base = models[0]
  return models.map((m, i) => {
    if (!i) return [0, 0]
    const tries = [stairs(base) && stairs(m) && [mid(stairs(base)), mid(stairs(m))], [mid(box(base)), mid(box(m))]].filter(Boolean)
    const over = ([p, q]) => {
      const [B0, M0] = [box(base), box(m)]
      const [dx, dz] = [p[0] - q[0], p[1] - q[1]]
      const ix = Math.min(B0[2], M0[2] + dx) - Math.max(B0[0], M0[0] + dx)
      const iz = Math.min(B0[3], M0[3] + dz) - Math.max(B0[1], M0[1] + dz)
      return (Math.max(0, ix) * Math.max(0, iz)) / Math.min((B0[2] - B0[0]) * (B0[3] - B0[1]), (M0[2] - M0[0]) * (M0[3] - M0[1]))
    }
    const [a, b] = tries.find((t) => over(t) > 0.9) || tries[tries.length - 1]
    return [a[0] - b[0], a[1] - b[1]]
  })
}
const STOREY = 0.4 // slab between two floors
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

const World = forwardRef(function World({ model, stack, house, P }, ref) {
  const { gl, scene, camera, invalidate, size } = useThree()
  const ctrl = useThree((s) => s.controls)
  const ctrlRef = useRef(null)
  ctrlRef.current = ctrl
  const sun = useRef()
  const lamp = useRef()
  const S = useRef({ style: 'realistic', mode: 'model', t: 0, target: 0, home: null, walk: null, ready: false, shadow: 0, out: {}, tl: null, room: undefined, blend: false }).current

  const fov = () => (S.mode === 'walk' ? (camera.aspect < 0.8 ? 80 : camera.aspect < 1.2 ? 72 : 64) : camera.aspect < 1 ? 46 : 36)
  const levels = stack || house
  const tall = levels ? levels.length * (model.height + STOREY) : 0
  const lift = model.height + STOREY
  const center = () => new THREE.Vector3((model.bounds.x0 + model.bounds.x1) / 2, tall * 0.42, (model.bounds.z0 + model.bounds.z1) / 2)
  const span = () => Math.max(model.bounds.x1 - model.bounds.x0, (model.bounds.z1 - model.bounds.z0) * 1.15, tall * 1.2)
  /** From far away the near plane moves out: thin lines on walls and floors stay crisp instead of flickering. */
  const depth = () => {
    const d = S.mode === 'walk' && camera.position.y < (levels ? levels.length * lift : 0) + model.height + 1 ? 0 : camera.position.distanceTo(center()) - span() * 0.8
    const near = Math.max(0.06, d * 0.5)
    const far = Math.max(600, span() * 14)
    if (Math.abs(camera.near / near - 1) > 0.08 || camera.far !== far) {
      camera.near = near
      camera.far = far
      camera.updateProjectionMatrix()
    }
  }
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
    if (S.levels) {
      // only the ceiling of the floor one is on; every floor is there to be seen up the stairs
      for (const L of S.levels) L.ceiling.visible = o.y > L.y && o.y < L.y + model.height - 0.15
    } else S.home.ceiling.visible = o.y < model.height - 0.15
    // the wide indoor lens eases in as the camera comes down to eye level
    const above = o.y - (o.level || 0) * lift
    const f = THREE.MathUtils.lerp(fov() + (o.wide || 0) * 10, 42, THREE.MathUtils.smoothstep(above, 1.6, model.height + 3))
    if (Math.abs(camera.fov - f) > 0.05) {
      camera.fov = f
      camera.updateProjectionMatrix()
    }
    const off = S.levels?.[o.level || 0]?.at || [0, 0]
    P.current.onPose?.(o.x - off[0], o.z - off[1], Math.atan2(o.lx - o.x, -(o.lz - o.z)), o.level || 0)
    if (o.room !== S.room) {
      S.room = o.room
      P.current.onRoom?.(o.room)
    }
    P.current.onT?.(S.t)
  }

  const modelPose = (top) => {
    const c = center()
    const d = (span() * (camera.aspect < 1 ? 1.18 / camera.aspect : 1.3)) / (2 * Math.tan((36 * Math.PI) / 360))
    if (levels && !top) return new THREE.Vector3(c.x + d * 0.5, c.y + d * 0.5, c.z + d * 0.78)
    return top ? new THREE.Vector3(c.x, c.y + d * 0.95, c.z + 0.02) : new THREE.Vector3(c.x + d * 0.24, d * 0.84, c.z + d * 0.5)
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
    S.levels?.forEach((L) => (L.ceiling.visible = false))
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
    /** House: floors above n are lifted off, to look into floor n from outside (-1: the whole home). */
    cut(n) {
      if (!S.levels) return
      S.levels.forEach((L, i) => {
        const on = n < 0 || i <= n
        L.shell.visible = on
        L.decor.visible = on && S.furnished !== false
      })
      shade()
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
    /** 'realistic' | 'illustrated' */
    style(s) {
      S.style = s
      if (!S.home) return
      const outside = S.outside
      if (outside) outside.visible = s !== 'illustrated'
      if (S.flat) S.flat.visible = s === 'illustrated'
      scene.background = s === 'illustrated' ? new THREE.Color('#f3eee5') : S.sky
      scene.environmentIntensity = s === 'illustrated' ? 0.25 : 0.75
      applyStyle([S.home.shell, S.home.decor, S.home.ceiling], s, scene)
      shade()
    },
    furnished(on) {
      const d = S.home?.decor
      if (!d) return
      gsap.killTweensOf(d.scale)
      S.furnished = on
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
    /** Every floor, one on the other, as bare shells. */
    const raiseBuilding = async (prog) => {
      const group = new THREE.Group()
      const at = alignFloors(stack.map((f) => f.model))
      for (let i = 0; i < stack.length; i++) {
        const m = { ...stack[i].model, palette: model.palette }
        const it = buildHome(m, { bare: true })
        for (;;) {
          if (!alive) return
          const s = it.next()
          if (s.done) {
            const shell = s.value.shell
            shell.position.set(at[i][0], i * (model.height + STOREY), at[i][1])
            shell.updateMatrixWorld(true)
            group.add(shell)
            break
          }
          await breathe()
        }
        prog(0.1 + (0.75 * (i + 1)) / stack.length, `Raising ${stack[i].name}`)
      }
      const outside = buildOutside(model.outside || 'city', model)
      group.userData.outline = true
      S.outside = outside
      S.flat = flatGround(model)
      made.push(group, outside, S.flat)
      S.home = { shell: group, decor: new THREE.Group(), ceiling: new THREE.Group() }
      scene.add(group, outside, S.flat)
      await present(prog)
    }
    /** Light, compile, show. */
    const present = async (prog) => {
      const home = S.home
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
      S.sky = scene.background
      if (S.style !== 'realistic') ref.current?.style(S.style)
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
    }
    /** A whole home: every floor furnished, one on the other, with one visit through all of them. */
    const raiseHouse = async (prog) => {
      const shell = new THREE.Group()
      const decor = new THREE.Group()
      const ceiling = new THREE.Group()
      const at = alignFloors(house.map((f) => f.model))
      const floors = []
      S.levels = []
      const total = house.reduce((a, f) => a + f.model.area, 0)
      for (let i = 0; i < house.length; i++) {
        const m = { ...house[i].model, palette: model.palette, height: model.height }
        const it = buildHome(m, { rich: tier === 2 && total < 360 })
        let h
        for (;;) {
          if (!alive) return
          const s = it.next()
          if (s.done) {
            h = s.value
            break
          }
          prog(0.04 + ((i + s.value.p) / house.length) * 0.84, `${house[i].name}: ${s.value.label.toLowerCase()}`)
          await breathe()
        }
        const y = i * lift
        for (const g of [h.shell, h.decor, h.ceiling]) g.position.set(at[i][0], y, at[i][1])
        shell.add(h.shell)
        decor.add(h.decor)
        ceiling.add(h.ceiling)
        S.levels.push({ shell: h.shell, decor: h.decor, ceiling: h.ceiling, y, at: at[i] })
        floors.push({ name: house[i].name, model: m, footprints: h.footprints })
      }
      const outside = buildOutside(model.outside || 'city', house[0].model)
      shell.userData.outline = true
      decor.userData.outline = true
      S.outside = outside
      S.flat = flatGround(model)
      made.push(shell, decor, ceiling, outside, S.flat)
      S.home = { shell, decor, ceiling }
      prog(0.92, 'Planning the visit')
      await breathe()
      S.walk = planTour(floors, at, lift)
      if (!alive) return
      scene.add(shell, decor, ceiling, outside, S.flat)
      await present(prog)
    }
    ;(async () => {
      const prog = (p, l) => P.current.onProgress?.(p, l)
      prog(0.04, 'Reading the plan')
      await breathe()
      if (house) {
        await raiseHouse(prog)
        return
      }
      if (stack) {
        await raiseBuilding(prog)
        return
      }
      const it = buildHome(model, { rich: tier === 2 && model.area < 420 })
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
      home.shell.userData.outline = true
      home.decor.userData.outline = true
      S.outside = outside
      S.flat = flatGround(model)
      made.push(home.shell, home.decor, home.ceiling, outside, S.flat)
      S.home = home
      prog(0.92, 'Planning the visit')
      await breathe()
      S.walk = planWalk(model, home.footprints)
      if (!alive) return
      scene.add(home.shell, home.decor, home.ceiling, outside, S.flat)

      await present(prog)
    })().catch((e) => {
      console.error('[plans] build failed', e)
      if (alive) P.current.onError?.()
    })
    return () => {
      alive = false
      rise?.kill()
      S.tl?.kill()
      if (S.home) gsap.killTweensOf(S.home.decor.scale)
      if (S.home) disposeStyle([S.home.shell, S.home.decor, S.home.ceiling])
      made.forEach(disposeTree)
      S.home = null
      S.levels = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model])

  useFrame((_, dt) => {
    depth()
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
      lamp.current.intensity = S.mode === 'walk' || camera.position.y < model.height ? 5 : 0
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

const PlanScene = forwardRef(function PlanScene({ model, stack, house, ...cb }, ref) {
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
      <World key={model.id} ref={ref} model={model} stack={stack} house={house} P={P} />
    </Canvas>
  )
})
export default PlanScene
