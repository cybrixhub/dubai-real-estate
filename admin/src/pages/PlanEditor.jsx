import { useEffect, useMemo, useRef, useState } from 'react'
import { api, shrink } from '../api.js'
import { MAX_MB, MESSAGES, openPlan, readDocument, readWalls } from '../reader/readPlan.js'
import { addOpening, scaled, setOpening } from '../reader/edit.js'
import { ROOM_TYPES, dressWindows } from '../../../src/plans/model.js'
import { hasStairs, suggestUpper } from '../../../src/plans/upper.js'
import { toListing } from '../../../src/plans/published.js'
import { listings } from '../../../src/plans/data.js'
import { Icon } from '../ui.jsx'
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
  // an uploaded home: one floor, or every floor of a building → [{ name, model, picture? }]
  const [floors, setFloors] = useState(() => old?.floors || (old?.model ? [{ name: 'Floor plan', model: old.model }] : []))
  const [at, setAt] = useState(0)
  // what the file said, kept untouched; changes are made on a copy and can be undone
  const [origin, setOrigin] = useState(floors)
  const past = useRef([])
  const future = useRef([])
  const [, tick] = useState(0)
  const [design, setDesign] = useState(false)
  const floor = floors[Math.min(at, floors.length - 1)]
  const model = floor?.model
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
  const put = (list, { keep = true } = {}) => {
    setTouched(true)
    if (keep) {
      past.current = [...past.current.slice(-39), floors]
      future.current = []
    }
    setFloors(list)
    tick((n) => n + 1)
    if (!bedsSet.current) setInfo((q) => ({ ...q, beds: list.reduce((n, f) => n + f.model.rooms.filter((r) => r.type === 'bed' || r.type === 'master').length, 0) }))
  }
  const change = (m) => put(floors.map((f, i) => (i === at ? { ...f, model: m } : f)))
  const edit = (i, v) => put(floors.map((f, k) => (k === i ? { ...f, ...v } : f)))
  const undo = () => {
    if (!past.current.length) return
    future.current = [floors, ...future.current]
    const prev = past.current.pop()
    put(prev, { keep: false })
    setAt((a) => Math.min(a, prev.length - 1))
  }
  const redo = () => {
    if (!future.current.length) return
    past.current = [...past.current, floors]
    const next = future.current.shift()
    put(next, { keep: false })
    setAt((a) => Math.min(a, next.length - 1))
  }
  const changed = JSON.stringify(floors.map((f) => f.model)) !== JSON.stringify(origin.map((f) => f.model))
  useEffect(() => {
    if (!design) return
    const key = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.target.closest('input, textarea, select') || e.key.toLowerCase() !== 'z') return
      e.preventDefault()
      if (e.shiftKey) redo()
      else undo()
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })
  const moveFloor = (i, d) => {
    const next = [...floors]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    put(next)
    setAt(i + d)
  }

  const home = useMemo(() => {
    if (builtin) return toListing({ ...old, ...info, beds: +info.beds })
    if (!model) return null
    const ready = floors.map((f) => ({ name: f.name, model: { ...dressWindows(f.model), height: f.model.height || 2.9 } }))
    return toListing({ ...info, floors: ready, model: undefined, id: old?.id || 'new-home', name: info.name || 'New home', beds: +info.beds })
  }, [builtin, old, info, model, floors])

  // what the open 3D view shows: rebuilt when the plan or its finish changes, never because a name or the cover did
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => home, [viewer, floors, info.palette, info.outside])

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
    const { id: _i, model: _m, floors: _f, ...rest } = info
    const rec = { ...rest, id: old?.id || `${slug(info.name) || 'home'}-${Date.now().toString(36)}`, beds: +info.beds || 0, published }
    if (!builtin) rec.floors = floors.map((f) => ({ name: f.name, suggested: f.suggested, model: { ...dressWindows(f.model), height: f.model.height || 2.9 } }))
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
          has={floors.length > 0}
          tools={design || !floors.length}
          onRead={(list, replace) => {
            const next = list.map((f) => ({ name: f.name, model: clean(f.model), picture: f.picture }))
            // stairs on a single floor lead somewhere: suggest the floor above (clearly marked, easy to remove)
            if (replace && next.length === 1 && hasStairs(next[0].model)) {
              const up = suggestUpper(next[0].model)
              if (up) {
                if (!next[0].name || next[0].name === 'Floor plan') next[0].name = 'Ground floor'
                next.push({ name: 'First floor', model: up, suggested: true })
              }
            }
            const all = replace ? next : [...floors, ...next]
            if (replace) {
              setOrigin(all)
              past.current = []
              future.current = []
              setDesign(false)
              setAt(0)
              // the plan exactly as drawn, in 3D, straight away
              setViewer('first')
            } else {
              setOrigin((o) => [...o, ...next])
              setAt(floors.length)
            }
            put(all, { keep: !replace })
          }}
        />
      )}

      {home && (
        <section className="show">
          <button className="show-view" onPointerEnter={loadScene} onClick={() => setViewer('look')} aria-label="Walk through in 3D">
            {home.cover ? <img src={home.cover} alt="" /> : <PlanSvg model={floors[0] ? { ...floors[0].model, name: home.name } : home} labels={false} />}
            <span className="show-play">
              <i aria-hidden="true" />
              Walk through in 3D
            </span>
          </button>
          <div className="show-side">
            {!builtin && floors.some((f) => f.model.quality != null && f.model.quality < 0.5) && (
              <p className="msg is-bad">Parts of this drawing were hard to read. Look at it in 3D, and use Design again to correct it before publishing.</p>
            )}
            <span className="show-tag">{builtin ? 'Sample home' : changed ? 'Your changes' : 'As in your file'}</span>
            <h2>{info.name || 'Your home in 3D'}</h2>
            <dl>
              <div>
                <dt>{home.area} m²</dt>
                <dd>Interior</dd>
              </div>
              <div>
                <dt>{home.spaces}</dt>
                <dd>Rooms</dd>
              </div>
              <div>
                <dt>{floors.length || 1}</dt>
                <dd>{floors.length > 1 ? 'Floors' : 'Floor'}</dd>
              </div>
            </dl>
            {floors.length > 1 && (
              <div className="chips" role="group" aria-label="Floor to open">
                {floors.map((f, i) => (
                  <button key={i} aria-pressed={i === at} onClick={() => setAt(i)}>
                    {f.name}
                    {f.suggested && <small> · suggested</small>}
                  </button>
                ))}
              </div>
            )}
            {floors.some((f) => f.suggested) && (
              <p className="hint">
                The plan has stairs, so Aurelle designed the floor above to match: same walls, bedrooms and baths, terraces over the garage and porch.{' '}
                <button
                  className="b-link"
                  onClick={() => {
                    const keep = floors.filter((f) => !f.suggested)
                    put(keep)
                    setOrigin((o) => o.filter((f) => !f.suggested))
                    setAt(0)
                  }}
                >
                  Remove it
                </button>
              </p>
            )}
            <div className="row">
              <button className="b b-main" onPointerEnter={loadScene} onClick={() => setViewer('look')}>
                Walk through in 3D
              </button>
              <button className="b" onPointerEnter={loadScene} onClick={() => setViewer('model')}>
                3D model
              </button>
            </div>
            {!builtin && (
              <button className={`design-toggle ${design ? 'is-on' : ''}`} aria-expanded={design} onClick={() => setDesign(!design)}>
                <b>{design ? 'Close design' : 'Design again'}</b>
                <span>{design ? 'Your changes are kept.' : 'Correct a room, a door or a window, or add a floor.'}</span>
              </button>
            )}
          </div>
        </section>
      )}

      {design && !builtin && floors.length > 0 && (
        <section className="design">
          <div className="design-bar">
            <strong>Design</strong>
            <button className="b" disabled={!past.current.length} onClick={undo} title="Ctrl + Z">
              Undo
            </button>
            <button className="b" disabled={!future.current.length} onClick={redo} title="Ctrl + Shift + Z">
              Redo
            </button>
            <button
              className="b-link"
              disabled={!changed}
              onClick={() => {
                put(origin)
                setAt(0)
              }}
            >
              Back to the original
            </button>
          </div>
          {floors.length > 1 && (
            <div className="floors" aria-label="Floors">
              {floors.map((f, i) => (
                <div key={i} className={i === at ? 'is-on' : ''}>
                  <button className="floors-pick" aria-pressed={i === at} onClick={() => setAt(i)} aria-label={`Show ${f.name}`}>
                    <PlanSvg model={{ ...f.model, name: f.name }} labels={false} />
                  </button>
                  <input aria-label="Floor name" value={f.name} maxLength={40} onChange={(e) => edit(i, { name: e.target.value })} />
                  <span className="floors-do">
                    <small>
                      {f.model.rooms.length} rooms, {f.model.area} m²
                    </small>
                    <button className="b-icon" disabled={!i} onClick={() => moveFloor(i, -1)} aria-label={`Move ${f.name} down the building`}>
                      <Icon name="left" />
                    </button>
                    <button className="b-icon" disabled={i === floors.length - 1} onClick={() => moveFloor(i, 1)} aria-label={`Move ${f.name} up the building`}>
                      <Icon name="right" />
                    </button>
                    <button
                      className="b-link is-bad"
                      onClick={() => {
                        put(floors.filter((_, k) => k !== i))
                        setAt(Math.max(0, Math.min(at, floors.length - 2)))
                      }}
                    >
                      Remove
                    </button>
                  </span>
                </div>
              ))}
            </div>
          )}
          {model && <Check key={at} name={floors.length > 1 ? floor.name : ''} model={model} source={floor.picture} onChange={change} />}
        </section>
      )}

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
            <h2>Cover picture</h2>
            <div className="cover">{home.cover ? <img src={home.cover} alt="Cover" /> : <PlanSvg model={floors[0] ? { ...floors[0].model, name: home.name } : home} labels={false} />}</div>
            <div className="row">
              <button className="b" onPointerEnter={loadScene} onClick={() => setViewer('cover')}>
                Take from 3D
              </button>
              <label className="b">
                Upload picture
                <input className="hide" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => e.target.files[0] && setCover(e.target.files[0])} />
              </label>
            </div>
            <p className="hint">Or press “Use as cover” on any view while walking through.</p>
          </section>
        </div>
      )}

      {viewer && shown && (
        <PlanViewer
          model={shown}
          start={viewer === 'model' ? 'model' : 'walk'}
          floor={at}
          autoShot={viewer === 'cover'}
          onCover={viewer === 'first' && !info.cover ? (src) => src && setCover(src) : undefined}
          onClose={() => setViewer(null)}
          onShot={async (src) => {
            if (viewer === 'cover') setViewer(null)
            if (src && (await setCover(src))) toast('Cover picture set.')
          }}
        />
      )}
    </>
  )
}

/* ------------------------------------------- reading a file ------------------------------------------- */
function Reader({ has, tools, onRead }) {
  const input = useRef(null)
  const doc = useRef(null)
  const job = useRef(0)
  const box = useRef(null)
  const drag = useRef(null)
  const replace = useRef(true)
  const halt = useRef(() => {})
  const [step, setStep] = useState('idle') // idle | reading | page | one | done
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const [info, setInfo] = useState({ name: '', pages: 1 })
  const [pageNo, setPageNo] = useState(1)
  const [page, setPage] = useState(null)
  const [crop, setCrop] = useState(FULL)
  const [prog, setProg] = useState({ text: '', p: 0, seen: [] })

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
  /** The whole document: every page is looked at, every floor plan is read. */
  const take = async (file) => {
    if (!file) return
    reset()
    const my = ++job.current
    const stop = { now: false }
    halt.current = () => (stop.now = true)
    setStep('reading')
    setInfo({ name: file.name.slice(0, 60), pages: 1 })
    setProg({ text: 'Opening the file', p: 0, seen: [] })
    try {
      const d = await openPlan(file)
      if (my !== job.current) return d.close()
      doc.current = d
      setInfo({ name: file.name.slice(0, 60), pages: d.pages })
      const list = await readDocument(d, {
        step: (text, n, of) => my === job.current && setProg((q) => ({ ...q, text, p: n / of })),
        found: (f) => my === job.current && setProg((q) => ({ ...q, seen: [...q.seen, f.picture].slice(-8) })),
        stopped: () => stop.now || my !== job.current,
      })
      if (my !== job.current) return
      onRead(list, true)
      setStep('done')
    } catch (e) {
      if (my !== job.current) return
      setError(say(e))
      if (doc.current) choose(1)
      else setStep('idle')
    }
  }
  const choose = async (n) => {
    const my = ++job.current
    setStep('one')
    try {
      const pg = await doc.current.page(n)
      if (my !== job.current) return
      const c = document.createElement('canvas')
      const k = Math.min(1, 1100 / pg.canvas.width)
      c.width = Math.round(pg.canvas.width * k)
      c.height = Math.round(pg.canvas.height * k)
      c.getContext('2d').drawImage(pg.canvas, 0, 0, c.width, c.height)
      setPage({ ...pg, src: c.toDataURL('image/jpeg', 0.8) })
      setPageNo(n)
      setCrop(FULL)
      setStep('page')
    } catch (e) {
      if (my === job.current) {
        setError(say(e))
        setStep('done')
      }
    }
  }
  const readOne = async () => {
    const my = ++job.current
    setError('')
    setStep('one')
    try {
      const f = await readWalls(page, crop)
      if (my !== job.current) return
      onRead([{ ...f, name: f.name || `Page ${page.n}` }], !has || replace.current)
      setStep('done')
    } catch (e) {
      if (my !== job.current) return
      setError(say(e))
      setStep('page')
    }
  }
  const at = (e) => {
    const r = box.current.getBoundingClientRect()
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]
  }
  return (
    <section className="reader">
      <input ref={input} id="plan-file" className="hide" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => take(e.target.files?.[0])} />
      {step === 'idle' && (!has || tools) && (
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
          <strong>{has ? 'Use another file' : 'Choose the floor plan'}</strong>
          <span>One plan, or the PDF of a whole building: every page is read. PDF, PNG, JPG or WebP, up to {MAX_MB} MB.</span>
        </label>
      )}
      {step === 'reading' && (
        <div className="reading" role="status">
          {prog.seen.length > 0 && (
            <div className="seen">
              {prog.seen.map((src, i) => (
                <img key={i} src={src} alt="" />
              ))}
            </div>
          )}
          <p>{prog.text}…</p>
          <span className="meter">
            <b style={{ transform: `scaleX(${Math.max(0.03, Math.min(1, prog.p))})` }} />
          </span>
          {prog.seen.length > 0 && (
            <button className="b-link" onClick={() => halt.current()}>
              Stop here and use the {prog.seen.length} found
            </button>
          )}
        </div>
      )}
      {step === 'one' && (
        <div className="reading" role="status">
          {page && <img className="ghost" src={page.src} alt="" />}
          <p>Reading this page…</p>
          <i className="spin" />
        </div>
      )}
      {step === 'page' && page && (
        <div className="panel">
          <h2>Choose the plan</h2>
          <p>Drag a box around one floor, then read it.</p>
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
                <select value={pageNo} onChange={(e) => choose(+e.target.value)}>
                  {Array.from({ length: info.pages }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {has && (
              <button
                className="b"
                onClick={() => {
                  replace.current = false
                  readOne()
                }}
              >
                Add as another floor
              </button>
            )}
            <button
              className="b b-main"
              onClick={() => {
                replace.current = true
                readOne()
              }}
            >
              {has ? 'Use only this plan' : 'Read this plan'}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className="msg is-bad" role="alert">
          {error}
        </p>
      )}
      {((step === 'done' && tools) || step === 'page') && (
        <p className="row hint">
          <span>{info.name}</span>
          {step === 'done' && (
            <button className="b-link" onClick={() => choose(pageNo)}>
              Choose a page or area yourself
            </button>
          )}
          {step === 'page' && has && (
            <button className="b-link" onClick={() => (setError(''), setStep('done'))}>
              Cancel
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
  return { walls: m.walls, openings: m.openings, rooms: m.rooms.map((r) => ({ id: r.id, type: r.type, name: r.name, area: r.area, rect: r.rect, tiles: r.tiles })), entry: m.entry, bounds: m.bounds, area: m.area, height: 2.9, labelled: m.labelled, sized: m.sized, quality: m.quality }
}
/* ------------------------------------------- checking what was read ------------------------------------------- */
function Check({ name, model, source, onChange }) {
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
      <h2>{name ? `Check ${name}` : 'Check the plan'}</h2>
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
          <input type="number" min="3" max="200" step="0.05" value={width} onChange={(e) => setWidth(+e.target.value)} />
        </label>
        <span className="hint">{feet}</span>
        {Math.abs(width - w) > 0.005 && width >= 3 && width <= 200 && (
          <button className="b" onClick={() => onChange({ ...scaled(model, width / w), sized: true })}>
            Apply width
          </button>
        )}
      </div>
      <Rooms rooms={rooms} hot={hot} setHot={setHot} setRoom={setRoom} />
    </section>
  )
}

const GROUP = { living: 'Living', dining: 'Living', kitchen: 'Living', master: 'Sleeping', bed: 'Sleeping', wardrobe: 'Sleeping', bath: 'Bath', wc: 'Bath', laundry: 'Bath', terrace: 'Outdoor', garage: 'Outdoor' }
/** The rooms, largest first; cupboards and corridors under 2.5 m² folded away. */
function Rooms({ rooms, hot, setHot, setRoom }) {
  const [all, setAll] = useState(false)
  const small = (r) => r.area < 2.5 && ['store', 'hall', 'wardrobe', 'wc', 'stairs', 'laundry'].includes(r.type)
  const main = rooms.filter((r) => !small(r))
  const rest = rooms.filter(small)
  const row = (r) => (
    <div key={r.id} className={`room ${hot === r.id ? 'is-hot' : ''}`} data-group={GROUP[r.type] || 'Other'} onPointerEnter={() => setHot(r.id)} onPointerLeave={() => setHot(null)}>
      <i aria-hidden="true" />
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
  )
  return (
    <div className="room-list">
      <div className="room-head">
        <strong>Rooms</strong>
        <span className="hint">The name is shown in the walkthrough; the use decides the furniture.</span>
      </div>
      <div className="rooms">{main.map(row)}</div>
      {rest.length > 0 && (
        <>
          {all && <div className="rooms">{rest.map(row)}</div>}
          <button className="b-link" onClick={() => setAll(!all)}>
            {all ? 'Hide small spaces' : `Show ${rest.length} small ${rest.length === 1 ? 'space' : 'spaces'} (cupboards, passages)`}
          </button>
        </>
      )}
    </div>
  )
}
