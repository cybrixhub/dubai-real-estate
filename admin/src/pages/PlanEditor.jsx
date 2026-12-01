import { useEffect, useMemo, useRef, useState } from 'react'
import { api, shrink } from '../api.js'
import { MAX_MB, MESSAGES, openPlan, readWalls } from '../reader/readPlan.js'
import { addOpening, scaled, setOpening } from '../reader/edit.js'
import { ROOM_TYPES, dressWindows } from '../../../src/plans/model.js'
import { toListing } from '../../../src/plans/published.js'
import { listings } from '../../../src/plans/data.js'
import PlanSvg from '../../../src/plans/PlanSvg.jsx'
import PlanViewer, { loadScene } from '../../../src/plans/PlanViewer.jsx'

const FULL = [0, 0, 1, 1]
const say = (e) => MESSAGES[e?.code] || MESSAGES.failed
const KINDS = [['door', 'Door'], ['entry', 'Front door'], ['window', 'Window'], ['slider', 'Sliding glass door'], ['open', 'Open passage'], ['wall', 'Solid wall']]
const PALETTES = [['oak', 'Light oak', '#c49b72', '#d9ccb6'], ['walnut', 'Walnut', '#6b4a33', '#a9b4a0'], ['travertine', 'Dark wood, travertine', '#5b4636', '#e4d6c0']]
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24)
const blank = { name: '', place: '', kind: 'Apartment', beds: 1, price: '', note: '', palette: 'oak', outside: 'city', published: false, cover: '' }

/** One home: its plan (read from a file), the details, its cover, and whether it is live. */
export default function PlanEditor({ site, save, say: toast, go, sub, setDirty }) {
  const old = sub === 'new' ? null : site.plans.find((p) => p.id === sub)
  const builtin = !!old && listings.some((l) => l.id === old.id)
  const [info, setInfo] = useState(() => (old ? { ...blank, ...old } : blank))
  const [model, setModel] = useState(old?.model || null) // an uploaded plan's geometry
  const [source, setSource] = useState(null) // picture of the original, while it is checked
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState('')
  const [viewer, setViewer] = useState(null) // 'look' | 'cover'
  const bedsSet = useRef(!!old)

  useEffect(() => {
    setDirty(touched)
    return () => setDirty(false)
  }, [touched, setDirty])
  const set = (k) => (e) => {
    if (k === 'beds') bedsSet.current = true
    setTouched(true)
    setInfo((q) => ({ ...q, [k]: e?.target ? e.target.value : e }))
  }
  const change = (m) => {
    setTouched(true)
    setModel(m)
    if (!bedsSet.current) setInfo((q) => ({ ...q, beds: m.rooms.filter((r) => r.type === 'bed' || r.type === 'master').length }))
  }

  const home = useMemo(() => {
    if (builtin) return toListing({ ...old, ...info, beds: +info.beds })
    if (!model) return null
    return { ...dressWindows(model), ...info, height: model.height || 2.9, id: old?.id || 'new-home', name: info.name || 'New home', beds: +info.beds }
  }, [builtin, old, info, model])

  if (sub !== 'new' && !old)
    return (
      <p className="empty">
        This home no longer exists. <a href="#/plans">Back to floor plans</a>
      </p>
    )

  const setCover = async (src) => {
    try {
      const blob = await shrink(src)
      const { url } = await api.media(blob)
      setInfo((q) => ({ ...q, cover: url }))
      setTouched(true)
      return url
    } catch (e) {
      toast(e.message || 'That picture could not be used.', true)
    }
  }
  const store = async (published) => {
    if (!info.name.trim()) return toast('Please give the home a name.', true)
    setBusy(published ? 'live' : 'draft')
    const { id: _i, model: _m, ...rest } = info
    const rec = { ...rest, id: old?.id || `${slug(info.name) || 'home'}-${Date.now().toString(36)}`, beds: +info.beds || 0, published }
    if (!builtin) rec.model = { ...dressWindows(model), height: model.height || 2.9 }
    const plans = old ? site.plans.map((p) => (p.id === old.id ? rec : p)) : [rec, ...site.plans]
    if (await save({ ...site, plans }, published ? `${rec.name} is live on the website.` : `${rec.name} is saved as a draft.`)) {
      setTouched(false)
      setDirty(false)
      window.__dirty = false
      go('plans')
    }
    setBusy('')
  }

  return (
    <>
      <header className="head">
        <div>
          <a className="crumb" href="#/plans">
            Floor plans
          </a>
          <h1>{old ? info.name || 'Home' : 'New home'}</h1>
        </div>
        {home && (
          <div className="head-do">
            <button className="b" disabled={!!busy} onClick={() => store(false)}>
              {busy === 'draft' ? 'Saving…' : 'Save as draft'}
            </button>
            <button className="b b-main" disabled={!!busy} onClick={() => store(true)}>
              {busy === 'live' ? 'Publishing…' : info.published ? 'Save and keep live' : 'Publish'}
            </button>
          </div>
        )}
      </header>

      {!builtin && (
        <Reader
          has={!!model}
          onRead={(m, src) => {
            setSource(src)
            change(m)
          }}
        />
      )}
      {!builtin && model && <Check model={model} source={source} onChange={change} />}

      {home && (
        <div className="two">
          <section className="panel">
            <h2>Details</h2>
            <div className="grid">
              <label className="f">
                <span>Name</span>
                <input value={info.name} maxLength={60} onChange={set('name')} placeholder="Marina Gate One" />
              </label>
              <label className="f">
                <span>Community</span>
                <input value={info.place} maxLength={60} onChange={set('place')} placeholder="Dubai Marina" />
              </label>
              <label className="f">
                <span>Type</span>
                <select value={info.kind} onChange={set('kind')}>
                  {['Apartment', 'Studio', 'Villa', 'Townhouse', 'Penthouse', 'Duplex'].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label className="f">
                <span>Bedrooms</span>
                <input type="number" min="0" max="12" value={info.beds} onChange={set('beds')} />
              </label>
              <label className="f">
                <span>Price</span>
                <input value={info.price} maxLength={30} onChange={set('price')} placeholder="AED 2.4M" />
              </label>
              <label className="f">
                <span>View outside</span>
                <select value={info.outside} onChange={set('outside')}>
                  <option value="city">City skyline</option>
                  <option value="garden">Garden</option>
                </select>
              </label>
              <label className="f f-long">
                <span>Short description</span>
                <textarea rows="2" maxLength={300} value={info.note} onChange={set('note')} />
              </label>
            </div>
            <fieldset className="set">
              <legend>Finish</legend>
              <div className="swatches">
                {PALETTES.map(([id, label, a, b]) => (
                  <button type="button" key={id} aria-pressed={info.palette === id} onClick={() => set('palette')(id)}>
                    <i style={{ background: `linear-gradient(120deg, ${a} 52%, ${b} 52%)` }} />
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
          </section>

          <section className="panel">
            <h2>Walkthrough and cover</h2>
            <div className="cover">{home.cover ? <img src={home.cover} alt="Cover" /> : <PlanSvg model={home} labels={false} />}</div>
            <div className="row">
              <button className="b b-main" onPointerEnter={loadScene} onClick={() => setViewer('look')}>
                Open in 3D
              </button>
              <button className="b" onPointerEnter={loadScene} onClick={() => setViewer('cover')}>
                Make cover from 3D
              </button>
              <label className="b">
                Upload picture
                <input className="hide" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => e.target.files[0] && setCover(e.target.files[0])} />
              </label>
            </div>
            <p className="hint">In 3D, press “Use as cover” on any view you like. Without a cover, the drawing is shown.</p>
          </section>
        </div>
      )}

      {viewer && home && (
        <PlanViewer
          model={home}
          start="walk"
          autoShot={viewer === 'cover'}
          onClose={() => setViewer(null)}
          onShot={async (src) => {
            if (viewer === 'cover') setViewer(null)
            if (src && (await setCover(src))) toast('Cover picture set. Save the home to keep it.')
          }}
        />
      )}
    </>
  )
}

/* ------------------------------------------- reading a file ------------------------------------------- */
function Reader({ has, onRead }) {
  const input = useRef(null)
  const doc = useRef(null)
  const job = useRef(0)
  const box = useRef(null)
  const drag = useRef(null)
  const [step, setStep] = useState('idle') // idle | opening | page | reading | done
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const [info, setInfo] = useState({ name: '', pages: 1 })
  const [pageNo, setPageNo] = useState(1)
  const [page, setPage] = useState(null)
  const [crop, setCrop] = useState(FULL)

  const reset = () => {
    job.current++
    doc.current?.close()
    doc.current = null
    setPage(null)
    setCrop(FULL)
    setError('')
    setStep('idle')
    if (input.current) input.current.value = ''
  }
  useEffect(
    () => () => {
      job.current++
      doc.current?.close()
    },
    []
  )
  const read = async (pg, area, my) => {
    setError('')
    setStep('reading')
    try {
      const { model } = await readWalls(pg, area)
      if (my !== job.current) return
      setStep('done')
      onRead(clean(model), cut(pg.canvas, model.box))
    } catch (e) {
      if (my !== job.current) return
      setError(say(e))
      setStep('page')
    }
  }
  const showPage = async (n, my, auto) => {
    const pg = await doc.current.page(n)
    if (my !== job.current) return
    const c = document.createElement('canvas')
    const k = Math.min(1, 1100 / pg.canvas.width)
    c.width = Math.round(pg.canvas.width * k)
    c.height = Math.round(pg.canvas.height * k)
    c.getContext('2d').drawImage(pg.canvas, 0, 0, c.width, c.height)
    const full = { ...pg, src: c.toDataURL('image/jpeg', 0.8) }
    setPage(full)
    setPageNo(n)
    setCrop(FULL)
    if (auto) await read(full, FULL, my)
    else setStep('page')
  }
  const take = async (file) => {
    if (!file) return
    reset()
    const my = ++job.current
    setStep('opening')
    setInfo({ name: file.name.slice(0, 60), pages: 1 })
    try {
      const d = await openPlan(file)
      if (my !== job.current) return d.close()
      doc.current = d
      setInfo({ name: file.name.slice(0, 60), pages: d.pages })
      await showPage(d.suggested, my, true)
    } catch (e) {
      if (my !== job.current) return
      setError(say(e))
      setStep('idle')
    }
  }
  const turn = async (n) => {
    const my = ++job.current
    setStep('opening')
    try {
      await showPage(n, my, false)
    } catch (e) {
      if (my === job.current) {
        setError(say(e))
        setStep('page')
      }
    }
  }
  const at = (e) => {
    const r = box.current.getBoundingClientRect()
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]
  }
  const busy = step === 'opening' || step === 'reading'
  return (
    <section className="reader">
      <input ref={input} id="plan-file" className="hide" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => take(e.target.files?.[0])} />
      {step === 'idle' && (
        <label
          htmlFor="plan-file"
          className={`drop ${over ? 'is-over' : ''} ${has ? 'is-small' : ''}`}
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            take(e.dataTransfer.files?.[0])
          }}
        >
          <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
            <path d="M8 8h48v48H8zM8 30h20M36 30h20M32 8v16M32 40v16" />
          </svg>
          <strong>{has ? 'Replace the floor plan' : 'Choose the floor plan'}</strong>
          <span>PDF, PNG, JPG or WebP, up to {MAX_MB} MB. Or drop it here.</span>
        </label>
      )}
      {busy && (
        <div className="reading" role="status">
          {page && <img src={page.src} alt="" />}
          <p>{step === 'opening' ? 'Opening the file and reading its words…' : 'Reading walls, doors and windows…'}</p>
          <i className="spin" />
        </div>
      )}
      {step === 'page' && page && (
        <div className="panel">
          <h2>Choose the plan</h2>
          <p>Drag a box around one floor, then read it again.</p>
          <div
            className="sheet"
            ref={box}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = at(e)
            }}
            onPointerMove={(e) => {
              if (!drag.current) return
              const [x, y] = at(e)
              const [a, b] = drag.current
              setCrop([Math.min(a, x), Math.min(b, y), Math.abs(x - a), Math.abs(y - b)])
            }}
            onPointerUp={() => {
              drag.current = null
              setCrop((c) => (c[2] < 0.06 || c[3] < 0.06 ? FULL : c))
            }}
            onPointerCancel={() => (drag.current = null)}
          >
            <img src={page.src} alt="Your plan" draggable="false" />
            {crop !== FULL && <i style={{ left: `${crop[0] * 100}%`, top: `${crop[1] * 100}%`, width: `${crop[2] * 100}%`, height: `${crop[3] * 100}%` }} />}
          </div>
          <div className="row">
            {info.pages > 1 && (
              <label className="f f-inline">
                <span>Page</span>
                <select value={pageNo} onChange={(e) => turn(+e.target.value)}>
                  {Array.from({ length: info.pages }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button className="b b-main" onClick={() => read(page, crop, ++job.current)}>
              Read this plan
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className="msg is-bad" role="alert">
          {error}
        </p>
      )}
      {!busy && step !== 'idle' && (
        <p className="row hint">
          <span>{info.name}</span>
          {step === 'done' && (
            <button className="b-link" onClick={() => setStep('page')}>
              Choose another page or area
            </button>
          )}
          <button className="b-link" onClick={reset}>
            Use another file
          </button>
        </p>
      )}
    </section>
  )
}

/** Only what a plan needs, with room names that are never blank. */
function clean(m) {
  return { walls: m.walls, openings: m.openings, rooms: m.rooms.map((r) => ({ id: r.id, type: r.type, name: r.name, area: r.area, rect: r.rect, tiles: r.tiles })), entry: m.entry, bounds: m.bounds, area: m.area, height: 2.9, labelled: m.labelled, sized: m.sized }
}
function cut(canvas, [a, b, c, d]) {
  const p = 0.03
  const [x, y, X, Y] = [Math.max(0, a - p), Math.max(0, b - p), Math.min(1, c + p), Math.min(1, d + p)]
  const w = (X - x) * canvas.width
  const h = (Y - y) * canvas.height
  const k = Math.min(1, 1000 / w)
  const o = document.createElement('canvas')
  o.width = Math.round(w * k)
  o.height = Math.round(h * k)
  o.getContext('2d').drawImage(canvas, x * canvas.width, y * canvas.height, w, h, 0, 0, o.width, o.height)
  return o.toDataURL('image/jpeg', 0.85)
}

/* ------------------------------------------- checking what was read ------------------------------------------- */
function Check({ model, source, onChange }) {
  const w = +(model.bounds.x1 - model.bounds.x0).toFixed(2)
  const [width, setWidth] = useState(w)
  const [pick, setPick] = useState(null) // { opening: i } | { wall: i, at }
  const [hot, setHot] = useState(null)
  useEffect(() => setWidth(w), [w])
  const rooms = model.rooms
  const setRoom = (id, v) => onChange({ ...model, rooms: rooms.map((r) => (r.id === id ? { ...r, ...v } : r)) })
  const inches = Math.round((width || 0) / 0.0254)
  const feet = `${Math.floor(inches / 12)}′ ${inches % 12}″`
  return (
    <section className="panel">
      <h2>Check the plan</h2>
      <p>
        {rooms.length} rooms, {model.area} m².{' '}
        {model.sized === false && 'No sizes were printed on this plan, so the width is an estimate: please correct it. '}
        {model.labelled === false && 'No room names were found: please choose them. '}
        Click a door or window to change it, or a wall to add one.
      </p>
      <div className={`compare ${source ? '' : 'is-one'}`}>
        {source && (
          <figure>
            <img src={source} alt="Original plan" />
            <figcaption>Your file</figcaption>
          </figure>
        )}
        <figure>
          <PlanSvg model={model} active={hot} onOpening={(i) => setPick({ opening: i })} onWall={(i, at) => setPick({ wall: i, at })} picked={pick} />
          <figcaption>What will be built</figcaption>
        </figure>
      </div>
      {pick && (
        <div className="kinds" role="group" aria-label="Change this part">
          {(pick.opening != null ? KINDS : KINDS.filter(([k]) => k !== 'wall' && k !== 'open')).map(([k, label]) => (
            <button
              key={k}
              className="b"
              aria-pressed={pick.opening != null && model.openings[pick.opening]?.kind === k}
              onClick={() => {
                onChange(pick.opening != null ? setOpening(model, pick.opening, k) : addOpening(model, pick.wall, pick.at, k))
                setPick(null)
              }}
            >
              {pick.opening != null ? label : `Add ${label.toLowerCase()}`}
            </button>
          ))}
          <button className="b-link" onClick={() => setPick(null)}>
            Cancel
          </button>
        </div>
      )}
      <div className="measure">
        <label className="f f-inline">
          <span>Overall width, metres</span>
          <input type="number" min="3" max="60" step="0.05" value={width} onChange={(e) => setWidth(+e.target.value)} />
        </label>
        <span className="hint">{feet}</span>
        {Math.abs(width - w) > 0.005 && width >= 3 && width <= 60 && (
          <button className="b" onClick={() => onChange({ ...scaled(model, width / w), sized: true })}>
            Apply width
          </button>
        )}
      </div>
      <div className="rooms">
        {rooms.map((r) => (
          <div key={r.id} onPointerEnter={() => setHot(r.id)} onPointerLeave={() => setHot(null)}>
            <input aria-label="Room name" value={r.name} maxLength={40} onFocus={() => setHot(r.id)} onChange={(e) => setRoom(r.id, { name: e.target.value })} />
            <select aria-label={`Use of ${r.name}`} value={r.type} onChange={(e) => setRoom(r.id, { type: e.target.value })}>
              {Object.entries(ROOM_TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <span>{r.area} m²</span>
          </div>
        ))}
      </div>
    </section>
  )
}
