import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { lockScroll } from '../lib/scroll.js'
import { prefersReducedMotion } from '../lib/device.js'
import PlanSvg from './PlanSvg.jsx'

export const loadScene = () => import('./PlanScene.jsx')
const PlanScene = lazy(loadScene)
const SCRUB = 3600 // wheel pixels for a visit of about a minute; longer visits (more rooms, more floors) get more
const scrub = (seconds) => SCRUB * Math.max(1, (seconds || 40) / 60)

/** Full-screen visit. Mounted only while open: closing it frees the scene and its GPU memory. */
export default function PlanViewer({ model: listing, start = 'walk', floor: first = 0, onClose, onShot, autoShot, onCover }) {
  const floors = listing.floors
  // a home of a few floors is one visit, up the stairs; a large building is seen floor by floor
  const house = useMemo(() => {
    if (!floors || floors.length > 4) return null
    const area = floors.reduce((a, f) => a + f.model.area, 0)
    const stairs = floors.filter((f) => f.model.rooms.some((r) => r.type === 'stairs')).length
    return area <= 1100 && stairs >= Math.min(2, floors.length) ? floors : null
  }, [floors])
  const [level, setLevel] = useState(0) // the floor the walk is on (house) or the floor shown (cut away)
  const [cut, setCut] = useState(-1)
  const [floor, setFloor] = useState(Math.min(first, (floors?.length || 1) - 1)) // a floor, or 'all' for the whole building
  const whole = floor === 'all'
  const model = useMemo(() => {
    if (!floors) return listing
    if (house) return { ...listing, ...floors[0].model, id: `${listing.id}-house`, name: listing.name, floors: undefined }
    const f = floors[whole ? 0 : floor].model
    return { ...listing, ...f, id: `${listing.id}-${floor}`, name: listing.name, floors: undefined }
  }, [listing, floors, floor, whole, house])
  const scene = useRef(null)
  const root = useRef(null)
  const me = useRef(null)
  const bar = useRef(null)
  const t = useRef(0)
  const auto = useRef({ raf: 0, last: 0, on: false })
  const modeRef = useRef('model')
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [progress, setProgress] = useState({ p: 0, label: 'Reading the plan' })
  const [mode, setMode] = useState('model')
  const [furnished, setFurnished] = useState(true)
  const [look, setLook] = useState(() => {
    try {
      return localStorage.getItem('aurelle-look') || 'realistic'
    } catch {
      return 'realistic'
    }
  })
  const [playing, setPlaying] = useState(false)
  const [room, setRoom] = useState(null)
  const [stops, setStops] = useState([])
  const current = useMemo(() => {
    if (!room) return null
    if (!house) return model.rooms.find((r) => r.id === room)
    const [i, id] = room.split(':')
    return house[+i]?.model.rooms.find((r) => r.id === id)
  }, [room, house, model])

  const toFloor = (f) => {
    if (house) {
      // one home: jump the visit to that floor, or lift the floors above off to look into it
      setCut(f === 'all' ? -1 : f)
      if (modeRef.current === 'walk' && f !== 'all') {
        const s = stops.find((q) => q.floor === f)
        if (s) seek(s.t)
      } else scene.current?.cut(f === 'all' ? -1 : f)
      return
    }
    if (f === floor) return
    clearTimeout(enter.current)
    pause()
    t.current = 0
    modeRef.current = 'model'
    setMode('model')
    setReady(false)
    setStops([])
    setRoom(null)
    setFurnished(true)
    setProgress({ p: 0, label: 'Reading the plan' })
    setFloor(f)
  }
  const go = useCallback((m) => {
    // walking goes up the stairs: every floor must be in place
    if (m === 'walk') {
      setCut(-1)
      scene.current?.cut(-1)
    }
    modeRef.current = m
    setMode(m)
    scene.current?.mode(m)
  }, [])
  const pause = useCallback(() => {
    cancelAnimationFrame(auto.current.raf)
    auto.current.on = false
    setPlaying(false)
  }, [])
  const seek = useCallback((v, direct) => {
    t.current = Math.min(1, Math.max(0, v))
    scene.current?.seek(t.current, direct)
  }, [])
  const play = useCallback(() => {
    if (modeRef.current !== 'walk') go('walk')
    if (t.current >= 0.999) seek(0, true)
    const a = auto.current
    a.on = true
    setPlaying(true)
    a.last = performance.now()
    const step = (now) => {
      const dt = Math.min(0.2, (now - a.last) / 1000)
      a.last = now
      seek(t.current + dt / (scene.current?.seconds() || 40))
      if (t.current >= 1) return pause()
      a.raf = requestAnimationFrame(step)
    }
    cancelAnimationFrame(a.raf)
    a.raf = requestAnimationFrame(step)
  }, [go, seek, pause])

  useEffect(() => {
    lockScroll(true)
    const back = document.activeElement
    root.current?.focus()
    const a = auto.current
    return () => {
      cancelAnimationFrame(a.raf)
      lockScroll(false)
      back?.focus?.({ preventScroll: true })
    }
  }, [])

  // wheel and vertical swipes walk through the home
  useEffect(() => {
    const el = root.current
    const push = (d) => {
      pause()
      seek(t.current + d)
    }
    const onWheel = (e) => {
      if (modeRef.current !== 'walk') return
      e.preventDefault()
      push(Math.max(-160, Math.min(160, e.deltaY)) / scrub(scene.current?.seconds()))
    }
    let y = null
    const onStart = (e) => (y = e.touches.length === 1 && !e.target.closest('button, .pv-map') ? e.touches[0].clientY : null)
    const onMove = (e) => {
      if (y == null || modeRef.current !== 'walk') return
      e.preventDefault()
      const n = e.touches[0].clientY
      push((y - n) / (window.innerHeight * 3.4 * Math.max(1, (scene.current?.seconds() || 40) / 60)))
      y = n
    }
    const onKey = (e) => {
      if (e.key === 'Escape') return onClose()
      if (modeRef.current !== 'walk') return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        push(e.key === 'ArrowDown' ? 0.02 : -0.02)
      } else if (e.key === ' ' && !e.target.closest('button')) {
        e.preventDefault()
        if (auto.current.on) pause()
        else play()
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('keydown', onKey)
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      window.removeEventListener('keydown', onKey)
    }
  }, [pause, play, seek, onClose])

  const enter = useRef(0)
  useEffect(() => () => clearTimeout(enter.current), [])
  const onReady = useCallback(() => {
    setReady(true)
    setStops(scene.current?.stops() || [])
    if (look !== 'realistic') scene.current?.style(look)
    // a first cover picture: the whole home from above, once it has risen
    if (onCover) setTimeout(() => onCover(scene.current?.shot()), prefersReducedMotion ? 300 : 2200)
    if (autoShot) {
      // admin panel: a cover picture from the living room, without anyone having to look for the view
      const stop = scene.current?.stops().find((s) => /living|salon|majlis/.test(model.rooms.find((r) => r.id === s.id)?.type || '')) || scene.current?.stops()[0]
      const later = (f, ms) => (enter.current = setTimeout(f, ms))
      later(() => {
        if (!stop) return onShot?.(scene.current?.shot())
        go('walk')
        later(() => {
          seek(stop.t, true)
          later(() => onShot?.(scene.current?.shot()), 500)
        }, 1300)
      }, 2600)
      return
    }
    // let the home rise, then step inside
    if (start === 'walk' && scene.current?.stops().length) enter.current = setTimeout(() => modeRef.current === 'model' && go('walk'), prefersReducedMotion ? 0 : 2300)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [go, start, look])
  const onPose = useCallback((x, z, a, lv) => {
    if (lv !== undefined) setLevel((q) => (q === lv ? q : lv))
    me.current?.setAttribute('transform', `translate(${x.toFixed(2)} ${z.toFixed(2)}) rotate(${((a * 180) / Math.PI).toFixed(1)})`)
  }, [])
  const onT = useCallback((v) => {
    if (bar.current) bar.current.style.transform = `scaleX(${v.toFixed(4)})`
  }, [])
  const show = (m) => {
    clearTimeout(enter.current)
    pause()
    go(m)
  }
  const toRoom = (id) => {
    const s = stops.find((q) => q.id === id)
    if (!s) return
    pause()
    if (modeRef.current !== 'walk') go('walk')
    seek(s.t)
  }

  return createPortal(
    <div className={`pv is-${mode}`} ref={root} role="dialog" aria-modal="true" aria-label={`${model.name} in 3D`} tabIndex={-1} data-lenis-prevent>
      <Suspense fallback={null}>
        <PlanScene
          ref={scene}
          model={model}
          stack={whole && !house ? floors : null}
          house={house}
          onReady={onReady}
          onError={() => setFailed(true)}
          onProgress={(p, label) => setProgress({ p, label })}
          onRoom={setRoom}
          onPose={onPose}
          onT={onT}
        />
      </Suspense>

      {!ready && (
        <div className="pv-load" role="status">
          <PlanSvg model={model} labels={false} className="pv-draw" />
          {failed ? (
            <p>This plan could not be built in 3D on this device.</p>
          ) : (
            <>
              <p>{progress.label}…</p>
              <i>
                <b style={{ transform: `scaleX(${Math.max(0.04, progress.p)})` }} />
              </i>
            </>
          )}
        </div>
      )}

      <header className="pv-top">
        <button className="pv-x" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <div className="pv-title">
          <strong>{model.name}</strong>
          <span>{house ? (mode === 'walk' ? house[level]?.name : cut < 0 ? `${house.length} floors` : house[cut].name) : floors ? (whole ? `Whole building · ${floors.length} floors` : floors[floor].name) : model.place || `${model.area} m² · your plan`}</span>
        </div>
        {ready && (
          <div className="pv-switch pv-look" role="group" aria-label="Look">
            {[
              ['realistic', 'Realistic'],
              ['illustrated', 'Illustrated'],
            ].map(([k, label]) => (
              <button
                key={k}
                aria-pressed={look === k}
                onClick={() => {
                  setLook(k)
                  scene.current?.style(k)
                  try {
                    localStorage.setItem('aurelle-look', k)
                  } catch {
                    /* private window */
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {ready && (!whole || house) && (
          <div className="pv-switch" role="group" aria-label="Furnishing">
            {[true, false].map((on) => (
              <button
                key={String(on)}
                aria-pressed={furnished === on}
                onClick={() => {
                  setFurnished(on)
                  scene.current?.furnished(on)
                }}
              >
                {on ? 'Furnished' : 'Unfurnished'}
              </button>
            ))}
          </div>
        )}
      </header>

      {floors && (
        <nav className="pv-floors" aria-label="Floors">
          <button aria-pressed={house ? mode !== 'walk' && cut < 0 : whole} onClick={() => toFloor('all')}>
            {house ? 'Whole home' : 'Building'}
          </button>
          {floors
            .map((f, i) => (
              <button key={i} aria-pressed={house ? (mode === 'walk' ? level === i : cut === i) : floor === i} onClick={() => toFloor(i)}>
                {f.name}
              </button>
            ))
            .reverse()}
        </nav>
      )}

      {ready && (
        <>
          {mode === 'walk' && (
            <div className="pv-map">
              <PlanSvg model={house ? { ...house[level].model, name: listing.name } : model} labels={false} active={house ? room?.split(':')[1] : room} onRoom={(id) => toRoom(house ? `${level}:${id}` : id)} marker={me} />
            </div>
          )}
          {mode === 'walk' && current && (
            <div className="pv-room" key={current.id}>
              <h3>{current.name}</h3>
              <span>{current.area} m²</span>
            </div>
          )}
          {mode === 'walk' && !current && stops.length > 0 && t.current < 0.04 && <div className="pv-hint">Scroll to walk through</div>}
          <footer className="pv-bottom">
            {mode === 'walk' && stops.length > 0 && (
              <div className="pv-rail">
                <i ref={bar} />
                {stops.map((s) => (
                  <button
                    key={s.id}
                    style={{ left: `${(s.t * 100).toFixed(2)}%` }}
                    className={room === s.id ? 'is-on' : ''}
                    onClick={() => toRoom(s.id)}
                    aria-label={`Go to ${s.name}`}
                    title={s.name}
                  />
                ))}
              </div>
            )}
            <div className="pv-modes">
              {stops.length > 0 && (
                <>
                  <button className="pv-play" onClick={() => (playing ? pause() : play())}>
                    {playing ? 'Pause' : 'Play tour'}
                  </button>
                  <button aria-pressed={mode === 'walk'} onClick={() => show('walk')}>
                    Walkthrough
                  </button>
                </>
              )}
              <button aria-pressed={mode === 'model'} onClick={() => show('model')}>
                3D model
              </button>
              <button aria-pressed={mode === 'top'} onClick={() => show('top')}>
                From above
              </button>
              {onShot && (
                <button className="pv-play" onClick={() => onShot(scene.current?.shot())}>
                  Use as cover
                </button>
              )}
            </div>
          </footer>
        </>
      )}
    </div>,
    document.body
  )
}
