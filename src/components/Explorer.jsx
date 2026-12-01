import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { TOWER, apartments, aptById, tierOf, unitNo } from '../explorer/data.js'
import { content } from '../content/index.js'
import { tier, isTouch } from '../lib/device.js'
import { useInView } from '../lib/hooks.js'
import { boot, report, whenDone } from '../lib/boot.js'
import { lockScroll } from '../lib/scroll.js'
import '../explorer/explorer.css'

// The explorer's 3D code (tower, apartments, furniture, tour) is its own lazy chunk.
const ExplorerScene = lazy(() => import('../explorer/ExplorerScene.jsx'))

const N = TOWER.floors
const SCRUB_PX = 2600 // wheel pixels for the whole scroll tour (fast, continuous)
const P0 = 0.02 // scrub progress at which the tour takes over from free exploration
const AUTO_SPEED = 1.85 // automatic walkthrough playback rate
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const ROOM_ORDER = ['gallery', 'living', 'dining', 'kitchen', 'master', 'mbath', 'bedroom2', 'bath2', 'balcony']

/* ------------------------------- floor elevator ------------------------------- */
function Elevator({ floor, selected, onCommit, disabled }) {
  const ref = useRef(null)
  const [drag, setDrag] = useState(null)
  const at = (y) => {
    const r = ref.current.getBoundingClientRect()
    return clamp(Math.round((1 - clamp((y - r.top) / r.height, 0, 1)) * (N - 1)) + 1, 1, N)
  }
  const shown = drag ?? floor
  const pct = ((shown - 1) / (N - 1)) * 100
  return (
    <div className={`xp-elev glass ${disabled ? 'is-off' : ''}`}>
      <span className="eyebrow">Floor</span>
      <button className="icon-btn" aria-label="Floor up" disabled={disabled || floor >= N} onClick={() => onCommit(floor + 1)}>
        ▴
      </button>
      <div
        ref={ref}
        className="xp-elev-rail"
        role="slider"
        aria-label="Floor"
        aria-valuemin={1}
        aria-valuemax={N}
        aria-valuenow={shown}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') onCommit(clamp(floor + 1, 1, N))
          if (e.key === 'ArrowDown') onCommit(clamp(floor - 1, 1, N))
        }}
        onPointerDown={(e) => {
          if (disabled) return
          e.currentTarget.setPointerCapture(e.pointerId)
          setDrag(at(e.clientY))
        }}
        onPointerMove={(e) => drag != null && setDrag(at(e.clientY))}
        onPointerUp={(e) => {
          if (drag == null) return
          const f = at(e.clientY)
          setDrag(null)
          onCommit(f)
        }}
        onPointerCancel={() => setDrag(null)}
      >
        {Array.from({ length: N }, (_, i) => (
          <i key={i} className={(i + 1) % 5 === 0 || i === 0 ? 'major' : ''} style={{ bottom: `${(i / (N - 1)) * 100}%` }} />
        ))}
        <b className={selected ? 'on' : ''} style={{ bottom: `${pct}%` }}>
          {shown}
        </b>
      </div>
      <button className="icon-btn" aria-label="Floor down" disabled={disabled || floor <= 1} onClick={() => onCommit(floor - 1)}>
        ▾
      </button>
    </div>
  )
}

/* ----------------------------------- the section ----------------------------------- */
export default function Explorer() {
  const root = useRef(null)
  const stage = useRef(null)
  const scene = useRef(null)
  const railFill = useRef(null)
  const railPct = useRef(null)
  const [launched, setLaunched] = useState(false) // Explore Building pressed
  const [warm, setWarm] = useState(false) // desktop: scene pre-built (hidden) while the visitor approaches the section
  const [nearRef, near] = useInView('150% 0px', true)
  const [hereRef, here] = useInView('-25% 0px')
  const [ready, setReady] = useState(false)
  const [progress, setProgress] = useState({ p: 0, label: 'Preparing the skyline' })
  const [ui, setUi] = useState({ level: 1, floor: 28, selected: false, aptId: null, roomId: null, mode: 'showcase', plate: 'idle' })
  const [exp, setExp] = useState('showcase') // showcase (split layout, normal page) | active (full-screen experience)
  const expRef = useRef('showcase')
  const [xp, setXp] = useState('explore') // explore | scroll | auto
  const xpRef = useRef('explore')
  const [caption, setCaption] = useState(null)
  const [stops, setStops] = useState([])
  const [labels, setLabels] = useState([])
  const [hoverApt, setHoverApt] = useState(null)
  const [playing, setPlaying] = useState(false)
  const [autoDone, setAutoDone] = useState(false)
  const [full, setFull] = useState(false)
  const [sheet, setSheet] = useState(false) // mobile info sheet: collapsed (name, area, short text) / expanded
  const roomsNav = useRef(null)
  const tourInfo = useRef({ total: 100, tStart: 0 })
  const auto = useRef({ t: 0, playing: false, raf: 0, last: 0 })
  const scrolled = useRef(0) // scrub progress 0..1 (wheel / swipe)
  const busy = useRef(0)
  const visible = exp === 'active'

  const apt = ui.aptId ? aptById(ui.aptId) : null
  const tierInfo = tierOf(ui.floor)
  const room = apt && ui.roomId ? apt.rooms.find((r) => r.id === ui.roomId) : null
  const rooms = apt ? ROOM_ORDER.map((id) => apt.rooms.find((r) => r.id === id)) : []

  const setMode = (m) => {
    xpRef.current = m
    setXp(m)
  }

  /* ------------------------------- scroll-driven tour ------------------------------- */
  const tourT = useCallback((v) => {
    if (railFill.current) railFill.current.style.transform = `scaleY(${v.toFixed(4)})`
    if (railPct.current) railPct.current.textContent = `${Math.round(v * 100)}%`
  }, [])

  const tourReady = useRef(false)
  const enterScrollTour = useCallback(async () => {
    const api = scene.current
    if (!api) return
    tourReady.current = false
    setMode('scroll')
    const info = await api.beginTour()
    if (!info || xpRef.current !== 'scroll') return
    tourInfo.current = info
    tourReady.current = true
    setStops(api.tourInfo().stops)
    setAutoDone(false)
    // catch up with wherever the page is now
    const p = scrolled.current
    api.setTour(info.tStart + (1 - info.tStart) * clamp((p - P0) / (1 - P0), 0, 1), { direct: true })
  }, [])

  // Scrub the tour with the wheel / a vertical swipe — only while the full-screen experience is open.
  const applyProgress = useCallback(
    (p, direct = false) => {
      scrolled.current = p
      const api = scene.current
      if (!api) return
      if (p > P0) {
        if (xpRef.current !== 'scroll') enterScrollTour()
        else if (tourReady.current) {
          const { tStart } = tourInfo.current
          api.setTour(tStart + (1 - tStart) * clamp((p - P0) / (1 - P0), 0, 1), { direct })
        }
      } else if (xpRef.current === 'scroll') {
        tourReady.current = false
        setMode('explore')
        setCaption(null)
        api.endTour()
        tourT(0)
      }
    },
    [enterScrollTour, tourT]
  )
  const scrub = useCallback(
    (dp) => {
      if (xpRef.current === 'auto') {
        // the visitor takes over from the automatic tour at the current position
        const a = auto.current
        cancelAnimationFrame(a.raf)
        a.playing = false
        setPlaying(false)
        setAutoDone(false)
        const { tStart } = tourInfo.current
        scrolled.current = P0 + clamp((a.t - tStart) / (1 - tStart), 0, 1) * (1 - P0)
        tourReady.current = true
        setMode('scroll')
      } else if (xpRef.current === 'explore' && dp <= 0) return
      applyProgress(clamp(scrolled.current + dp, 0, 1))
    },
    [applyProgress]
  )
  useEffect(() => {
    if (exp !== 'active' || !ready) return
    const onWheel = (e) => {
      if (e.ctrlKey || e.metaKey) return // zoom
      if (e.target.closest?.('.xp-card, .xp-rooms, .xp-elev')) {
        e.preventDefault()
        return
      }
      e.preventDefault()
      scrub(e.deltaY / SCRUB_PX)
    }
    let ty = null
    const onStart = (e) => (ty = e.touches.length === 1 ? e.touches[0].clientY : null)
    const onMove = (e) => {
      if (ty == null || e.touches.length !== 1) return
      const y = e.touches[0].clientY
      const dy = ty - y
      ty = y
      if (xpRef.current === 'explore') return // orbit with the finger; the tour starts from its button
      e.preventDefault()
      scrub(dy / (window.innerHeight * 1.6))
    }
    const el = stage.current
    window.addEventListener('wheel', onWheel, { passive: false, capture: true })
    el?.addEventListener('touchstart', onStart, { passive: true })
    el?.addEventListener('touchmove', onMove, { passive: false })
    return () => {
      window.removeEventListener('wheel', onWheel, { capture: true })
      el?.removeEventListener('touchstart', onStart)
      el?.removeEventListener('touchmove', onMove)
    }
  }, [exp, ready, scrub])

  /* ------------------------------------ auto tour ------------------------------------ */
  const stopLoop = () => {
    cancelAnimationFrame(auto.current.raf)
    auto.current.playing = false
  }
  const loop = useCallback((now) => {
    const a = auto.current
    if (!a.playing) return
    const dt = Math.min(0.25, (now - a.last) / 1000) // real-time playback, even on slow frames
    a.last = now
    if (visibleRef.current) {
      a.t = Math.min(1, a.t + (dt * AUTO_SPEED) / tourInfo.current.total)
      scene.current?.setTour(a.t, { direct: true })
      tourT(a.t)
    }
    if (a.t >= 1) {
      a.playing = false
      setPlaying(false)
      setAutoDone(true)
      return
    }
    a.raf = requestAnimationFrame(loop)
  }, [tourT])
  const visibleRef = useRef(true)
  visibleRef.current = visible

  const startAuto = useCallback(
    async (fromStart = true) => {
      const api = scene.current
      if (!api) return
      stopLoop()
      setMode('auto')
      setAutoDone(false)
      if (fromStart || ui.mode !== 'tour') {
        const info = await api.beginTour()
        if (info) tourInfo.current = info
        setStops(api.tourInfo().stops)
        auto.current.t = tourInfo.current.tStart || 0
      }
      api.setTour(auto.current.t, { direct: true })
      auto.current.playing = true
      auto.current.last = performance.now()
      setPlaying(true)
      auto.current.raf = requestAnimationFrame(loop)
    },
    [loop, ui.mode]
  )
  const togglePlay = () => {
    const a = auto.current
    if (autoDone) return startAuto(true)
    if (a.playing) {
      stopLoop()
      setPlaying(false)
    } else {
      a.playing = true
      a.last = performance.now()
      setPlaying(true)
      a.raf = requestAnimationFrame(loop)
    }
  }
  const exitTour = useCallback(() => {
    stopLoop()
    setPlaying(false)
    setAutoDone(false)
    setCaption(null)
    tourT(0)
    const api = scene.current
    if (xpRef.current === 'auto' && scrolled.current > P0) {
      // scrolled into the track: resume the scroll-driven tour from the page position
      setMode('scroll')
      const { tStart } = tourInfo.current
      api?.setTour(tStart + (1 - tStart) * clamp((scrolled.current - P0) / (1 - P0), 0, 1), { direct: true })
    } else {
      setMode('explore')
      api?.endTour()
    }
  }, [tourT])
  useEffect(() => () => cancelAnimationFrame(auto.current.raf), [])

  /* -------------------------------- exploring actions -------------------------------- */
  const commitFloor = useCallback((f) => {
    const now = performance.now()
    if (now - busy.current < 350) return
    busy.current = now
    scene.current?.selectFloor(f)
  }, [])
  const goLevel = (l) => {
    const api = scene.current
    if (!api || xp !== 'explore') return
    if (l === 1) api.goL1()
    else if (l === 2) api.goL2(ui.floor)
    else api.goL3(ui.aptId || hoverApt || 'D', ui.roomId || 'living')
  }
  // keep the active room chip in view in the horizontally scrolling room bar
  useEffect(() => {
    const el = roomsNav.current?.querySelector('.is-active')
    el?.scrollIntoView?.({ inline: 'center', block: 'nearest', behavior: 'smooth' })
  }, [ui.roomId, ui.level])
  const stepRoom = (d) => {
    const i = rooms.findIndex((r) => r.id === ui.roomId)
    scene.current?.goRoom(rooms[(i + d + rooms.length) % rooms.length].id)
  }


  /* ------------------------- showcase ⇄ explore (always user-initiated) ------------------------- */
  const prefetch = () => import('../explorer/ExplorerScene.jsx')
  // Desktop: the tower is prepared behind the preloader, alongside the hero's penthouse.
  useEffect(() => {
    if (tier !== 2) return
    let on = true
    prefetch().catch(() => report('explorer'))
    whenDone('hero', 0.6).then(() => on && !boot.revealed && setWarm(true))
    return () => {
      on = false
    }
  }, [])
  // The furnished floor (the heaviest part) is built while the visitor pauses on this section — it is a still
  // image here, so nothing on screen can stutter — and is ready by the time a floor is opened.
  // Phones build the tower itself at the same moment, so Explore Building opens without a wait.
  useEffect(() => {
    if (tier === 0 || !here || exp !== 'showcase' || (tier === 2 && !ready)) return
    let t
    const arm = () => {
      clearTimeout(t)
      t = setTimeout(() => (tier === 2 ? scene.current?.prepare() : setWarm(true)), 700)
    }
    arm()
    window.addEventListener('scroll', arm, { passive: true })
    return () => {
      clearTimeout(t)
      window.removeEventListener('scroll', arm)
    }
  }, [ready, here, exp])
  // Otherwise, approaching the section: desktops build + compile the scene now (hidden, not rendering) so the button opens it instantly;
  // phones only download the code at this point.
  useEffect(() => {
    if (!near || tier === 0) return
    if (tier !== 2) {
      prefetch()
      return
    }
    const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 200))
    const id = idle(() => setWarm(true), { timeout: 2500 })
    return () => window.cancelIdleCallback?.(id)
  }, [near])
  const enterExperience = () => {
    expRef.current = 'active'
    scrolled.current = 0
    setExp('active')
    lockScroll(true)
    if (launched || warm) {
      setLaunched(true)
      if (ready) scene.current?.showcase(false)
    } else {
      // let the overlay (poster + progress) paint before the heavy scene starts building
      requestAnimationFrame(() => requestAnimationFrame(() => setLaunched(true)))
    }
  }
  const exitExperience = useCallback(() => {
    stopLoop()
    setPlaying(false)
    setAutoDone(false)
    setCaption(null)
    tourT(0)
    tourReady.current = false
    scrolled.current = 0
    xpRef.current = 'explore'
    setXp('explore')
    expRef.current = 'showcase'
    setExp('showcase')
    if (document.fullscreenElement) document.exitFullscreen?.()
    lockScroll(false)
    const api = scene.current
    api?.endTour()
    api?.showcase(true)
  }, [tourT])
  useEffect(() => () => lockScroll(false), [])
  // The tower stays mounted (small) so re-entry is instant; the heavy furnished floor plate is
  // released a while after the visitor leaves and rebuilt only if a floor is opened again.
  useEffect(() => {
    if (exp !== 'showcase' || !launched) return
    const id = setTimeout(() => scene.current?.releasePlate?.(), 45000)
    return () => clearTimeout(id)
  }, [exp, launched])
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || document.fullscreenElement || !visible) return
      if (xpRef.current === 'auto') exitTour()
      else if (xpRef.current === 'scroll') exitTour()
      else if (scene.current?.state?.().level > 1) scene.current.backOut()
      else exitExperience()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [visible, exitTour, exitExperience])

  const toggleFull = () => {
    if (!document.fullscreenElement) stage.current?.requestFullscreen?.().catch(() => {})
    else document.exitFullscreen?.()
  }
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === stage.current)
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])

  const onReady = useCallback(() => {
    setReady(true)
    report('explorer')
    if (expRef.current === 'active') scene.current?.showcase(false)
  }, [])
  const onTour = useCallback(({ stop }) => setCaption(stop), [])
  const dive = ui.mode === 'tour'
  const loading = tier > 0 && exp === 'active' && (!ready || (ui.plate === 'building' && progress.p < 1))
  const levelLabel = ['', 'Tower', 'Floor', 'Residence'][ui.level]
  const hint = dive
    ? isTouch ? 'Scroll to move through the residence' : 'Scroll to move through the residence'
    : isTouch ? 'Drag to orbit · pinch to zoom' : 'Drag to orbit · Ctrl + scroll to zoom · scroll to begin the tour · Esc to exit'
  const capRoom = caption?.room && apt ? apt.rooms.find((r) => r.id === caption.room) : null

  return (
    <section id="explore" className={`xp is-${exp}`} ref={(el) => ((root.current = el), (nearRef.current = el), (hereRef.current = el))} aria-label="Residence explorer">
      <div className="xp-split">
        <div className="xp-copy">
          <span className="eyebrow">{content.explorer.eyebrow}</span>
          <h2 className="display h2">
            {content.explorer.title} <em>{content.explorer.titleEm}</em>
          </h2>
          <p className="lead">
            {content.explorer.text}
          </p>
          <dl className="xp-info">
            {content.explorer.facts.map((f, i) => (
              <div key={i}>
                <dt>{f.value}</dt>
                <dd>{f.label}</dd>
              </div>
            ))}
          </dl>
          <ul className="xp-types">
            {apartments.map((a) => (
              <li key={a.id}>
                <b>{a.id}</b>
                <span>{a.type}</span>
                <em>{a.interior} m²</em>
              </li>
            ))}
          </ul>
          <div className="xp-cta">
            {tier > 0 && (
              <button className="btn" onClick={enterExperience} onPointerEnter={prefetch} onFocus={prefetch}>
                {content.explorer.button} <span className="arrow" />
              </button>
            )}
          </div>
          <p className="xp-note">{content.explorer.note}</p>
        </div>
        <div className="xp-poster" aria-hidden="false">
          <picture>
            <source media="(max-width: 820px)" srcSet="/explorer-tower-m.webp" />
            <img src="/explorer-tower.webp" alt="The Aurelle Gold — a forty-floor gold-finned residential tower in Downtown Dubai" decoding="async" loading="lazy" />
          </picture>
        </div>
      </div>

      {(exp === 'active' || launched || warm) && tier > 0 && (
        <div className={`xp-stage ${exp === 'active' ? 'is-live' : 'is-warm'} ${full ? 'is-full' : ''} ${dive ? 'is-tour' : ''}`} ref={stage}>
          <img className={`xp-stage-poster ${ready ? 'is-gone' : ''}`} src="/explorer-tower.webp" alt="" />
          {(launched || warm) && (
          <Suspense fallback={null}>
              <ExplorerScene
                ref={scene}
                running={visible || full}
                onState={setUi}
                onProgress={(p, label) => {
                  setProgress({ p, label })
                  if (!boot.revealed) report('explorer', Math.min(0.95, p))
                }}
                onReady={onReady}
                onTour={onTour}
                onTourT={tourT}
                onLabels={setLabels}
                onHoverApt={setHoverApt}
              />
          </Suspense>
          )}

          {loading && (
            <div className="xp-loading" role="status" aria-live="polite">
              <span>{progress.label}…</span>
              <i>
                <b style={{ transform: `scaleX(${Math.max(0.04, progress.p)})` }} />
              </i>
            </div>
          )}

          {ready && exp === 'active' && (
            <>
              {/* ---------------------------- exploring UI ---------------------------- */}
              <div className={`xp-ui ${xp === 'explore' ? '' : 'is-hidden'}`}>
                <button className="xp-exit" onClick={exitExperience} aria-label="Exit experience">
                  <span aria-hidden="true">✕</span> <span className="xp-txt">Exit</span>
                </button>
                <Elevator floor={ui.floor} selected={ui.selected} onCommit={commitFloor} disabled={xp !== 'explore'} />

                <div className="xp-levels glass" role="tablist" aria-label="Zoom level">
                  {[1, 2, 3].map((l) => (
                    <button key={l} role="tab" aria-selected={ui.level === l} className={ui.level === l ? 'is-active' : ''} onClick={() => goLevel(l)}>
                      <i>{l}</i>
                      {['Tower', 'Floor', 'Residence'][l - 1]}
                    </button>
                  ))}
                </div>

                <button className="btn xp-start" onClick={() => startAuto(true)}>
                  <span className="xp-long">Guided tour</span>
                  <span className="xp-short" aria-hidden="true">▶ Tour</span>
                  <span className="arrow" />
                </button>

                {/* context card */}
                {ui.level === 1 && (
                  <div className="xp-card glass" key="c1">
                    <span className="eyebrow">The Aurelle Gold</span>
                    <h3>{ui.selected ? `Level ${ui.floor}` : 'Forty floors'}</h3>
                    <p>
                      {ui.selected
                        ? `${tierInfo.name} — ${tierInfo.note}`
                        : 'Four residences on every floor, wrapped in brushed-gold fins above Downtown Dubai. Choose a floor on the rail or click the tower.'}
                    </p>
                    <div className="xp-facts">
                      <div>
                        <strong>{TOWER.floors}</strong>
                        <span>Floors</span>
                      </div>
                      <div>
                        <strong>158 m</strong>
                        <span>Height</span>
                      </div>
                      <div>
                        <strong>{TOWER.floors * 4}</strong>
                        <span>Residences</span>
                      </div>
                    </div>
                    <button className="btn" disabled={!ui.selected} onClick={() => scene.current?.goL2(ui.floor)}>
                      {ui.selected ? `Open level ${ui.floor}` : 'Select a floor'} <span className="arrow" />
                    </button>
                  </div>
                )}
                {ui.level === 2 && (
                  <div className="xp-card glass" key="c2">
                    <span className="eyebrow">
                      Level {ui.floor} · {tierInfo.name}
                    </span>
                    <h3>Four residences</h3>
                    <div className="xp-apts">
                      {apartments.map((a) => (
                        <button
                          key={a.id}
                          className={hoverApt === a.id ? 'is-hover' : ''}
                          onPointerEnter={() => setHoverApt(a.id)}
                          onPointerLeave={() => setHoverApt(null)}
                          onClick={() => scene.current?.goL3(a.id, 'living')}
                        >
                          <b>{a.id}</b>
                          <span>
                            {a.name}
                            <small>
                              {unitNo(ui.floor, a.id)} · {a.type} · {a.interior} m²
                            </small>
                          </span>
                        </button>
                      ))}
                    </div>
                    <p className="xp-small">Select a residence to step inside — or press Start experience.</p>
                  </div>
                )}
                {ui.level === 3 && apt && room && (
                  <div className={`xp-card xp-room xp-sheet glass ${sheet ? 'is-open' : ''}`} key={`r-${apt.id}-${room.id}`}>
                    <button className="xp-grab" onClick={() => setSheet((v) => !v)} aria-expanded={sheet} aria-label={sheet ? 'Collapse details' : 'Expand details'}>
                      <i />
                    </button>
                    <span className="eyebrow">
                      Residence {unitNo(ui.floor, apt.id)} · {apt.name}
                    </span>
                    <div className="xp-room-head">
                      <h3>{room.name}</h3>
                      <div className="xp-area">{room.area} m²</div>
                    </div>
                    <p className="xp-desc">{room.desc}</p>
                    <div className="xp-more">
                      <div className="xp-more-in">
                        <dl className="xp-facts-m">
                          <div>
                            <dt>Type</dt>
                            <dd>{apt.type}</dd>
                          </div>
                          <div>
                            <dt>Interior</dt>
                            <dd>{apt.interior} m²</dd>
                          </div>
                          <div>
                            <dt>Balcony</dt>
                            <dd>{apt.balconyArea} m²</dd>
                          </div>
                          <div>
                            <dt>View</dt>
                            <dd>{apt.view}</dd>
                          </div>
                        </dl>
                    <div className="xp-room-nav">
                      <button className="icon-btn" onClick={() => stepRoom(-1)} aria-label="Previous room">
                        ‹
                      </button>
                      <button className="link" onClick={() => scene.current?.backOut()}>
                        Back to floor
                      </button>
                      <button className="icon-btn" onClick={() => stepRoom(1)} aria-label="Next room">
                        ›
                      </button>
                    </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* room navigation */}
                {ui.level === 3 && apt && (
                  <nav className="xp-rooms glass" aria-label="Rooms" ref={roomsNav}>
                    {rooms.map((r) => (
                      <button key={r.id} className={ui.roomId === r.id ? 'is-active' : ''} aria-pressed={ui.roomId === r.id} onClick={() => scene.current?.goRoom(r.id)}>
                        {r.nav}
                      </button>
                    ))}
                  </nav>
                )}

                {/* apartment labels floating over the plan */}
                {ui.level === 2 &&
                  labels.map((l) => {
                    const a = aptById(l.id)
                    return (
                      l.on && (
                        <button
                          key={l.id}
                          className={`xp-label ${hoverApt === l.id ? 'is-hover' : ''}`}
                          style={{ transform: `translate(${l.x}px, ${l.y}px) translate(-50%, -50%)` }}
                          onPointerEnter={() => setHoverApt(l.id)}
                          onPointerLeave={() => setHoverApt(null)}
                          onClick={() => scene.current?.goL3(l.id, 'living')}
                        >
                          <b>{l.id}</b>
                          <span>
                            {a.interior} m²<small>{a.type}</small>
                          </span>
                        </button>
                      )
                    )
                  })}

                <div className="xp-tools glass" role="toolbar" aria-label="View controls">
                  <button onClick={() => scene.current?.zoom(0.78)} aria-label="Zoom in" title="Zoom in">
                    +
                  </button>
                  <button onClick={() => scene.current?.zoom(1.28)} aria-label="Zoom out" title="Zoom out">
                    −
                  </button>
                  <button className="xp-reset" onClick={() => scene.current?.reset()} title="Reset camera" aria-label="Reset camera">
                    <span className="xp-ic" aria-hidden="true">↺</span>
                    <span className="xp-txt">Reset</span>
                  </button>
                  <button onClick={toggleFull} aria-pressed={full} title="Fullscreen">
                    {full ? 'Exit' : 'Full screen'}
                  </button>
                </div>
                <div className="xp-hint">{hint}</div>
              </div>

              {/* --------------------------------- tour UI --------------------------------- */}
              <div className={`xp-tour ${xp === 'explore' ? 'is-hidden' : ''}`}>
                {/* progress rail */}
                <div className="xp-rail" aria-hidden="true">
                  <div className="xp-rail-line">
                    <span ref={railFill} />
                    {stops.map((s) => (
                      <i key={s.id} className={caption?.id === s.id ? 'on' : ''} style={{ top: `${(s.tn * 100).toFixed(2)}%` }}>
                        <em>{s.title}</em>
                      </i>
                    ))}
                  </div>
                  <b ref={railPct}>0%</b>
                </div>

                {caption && (
                  <div className="xp-caption glass" key={caption.id}>
                    <span className="eyebrow">{capRoom ? `Residence ${unitNo(ui.floor, apt.id)}` : 'The Aurelle Gold'}</span>
                    <h3>{caption.title}</h3>
                    {capRoom && <div className="xp-area">{capRoom.area} m²</div>}
                    <p>{caption.desc}</p>
                  </div>
                )}

                <div className="xp-controls glass" role="toolbar" aria-label="Tour controls">
                  {xp === 'auto' ? (
                    <button onClick={togglePlay}>{autoDone ? 'Replay' : playing ? 'Pause' : 'Resume'}</button>
                  ) : (
                    <button onClick={() => startAuto(false)}>Play automatically</button>
                  )}
                  {xp === 'auto' && (
                    <button onClick={() => startAuto(true)} title="Restart the tour">
                      Restart
                    </button>
                  )}
                  <button onClick={exitTour}>{xp === 'auto' ? 'Stop tour' : 'Back to explore'}</button>
                  <button onClick={exitExperience}>Exit experience</button>
                </div>
                {xp === 'scroll' && <div className="xp-scrollhint">Scroll · the camera follows</div>}
              </div>

              {xp === 'explore' && ui.level === 1 && !ui.selected && <div className="xp-cue">Scroll to begin the tour</div>}
            </>
          )}
        </div>
      )}
    </section>
  )
}
