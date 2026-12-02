import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { published, toListing } from '../plans/published.js'
import { content, saved } from '../content/index.js'
import PlanSvg from '../plans/PlanSvg.jsx'
import PlanViewer, { loadScene } from '../plans/PlanViewer.jsx'
import { tier } from '../lib/device.js'
import '../plans/plans.css'

/** Homes as floor plans (managed in the admin panel). 3D only loads once something is opened. */
export default function Plans() {
  const c = content.plans
  const all = useMemo(() => published(saved.plans), [])
  const [full, setFull] = useState({}) // large plans, fetched when they are opened
  const [floor, setFloor] = useState(0)
  const listings = all.map((m) => full[m.id] || m)
  const [picked, setPicked] = useState(null)
  const [viewer, setViewer] = useState(null) // { model, start }
  const detail = useRef(null)
  const ready = (m) => !m.lazy
  const fetchFull = async (m) => {
    if (ready(m)) return m
    try {
      const r = await fetch(`/api/plan/${m.id}`, { credentials: 'omit' })
      const whole = r.ok && toListing(await r.json())
      if (!whole) return null
      setFull((q) => ({ ...q, [m.id]: whole }))
      return whole
    } catch {
      return null
    }
  }
  const pick = (m) => {
    setFloor(0)
    setPicked(picked === m.id ? null : m.id)
    fetchFull(m)
  }
  const [busy, setBusy] = useState(false)
  const open = async (m, start) => {
    setBusy(true)
    const model = await fetchFull(m)
    setBusy(false)
    if (model) setViewer({ model, start, floor })
  }

  useEffect(() => {
    if (picked) detail.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [picked])

  if (!listings.length) return null
  return (
    <section id="plans" className="section plans" aria-label="Floor plans in 3D">
      <div className="container">
        <div className="plans-head">
          <span className="eyebrow">{c.eyebrow}</span>
          <h2 className="display h2">
            {c.title} <em>{c.titleEm}</em>
          </h2>
          <p className="lead">{c.text}</p>
        </div>

        <div className="plans-grid">
          {listings.map((m) => (
            <Fragment key={m.id}>
              <button className={`plan-card ${picked === m.id ? 'is-on' : ''}`} aria-expanded={picked === m.id} onClick={() => pick(m)}>
                <span className="plan-shot">
                  {m.cover ? <img src={m.cover} alt="" width="800" height="600" loading="lazy" decoding="async" /> : <span className="plan-cover-draw"><PlanSvg model={m} labels={false} /></span>}
                  {m.cover && (
                    <span className="plan-mini">
                      <PlanSvg model={m} labels={false} />
                    </span>
                  )}
                </span>
                <span className="plan-name">{m.name}</span>
                <span className="plan-meta">
                  {m.place} · {m.beds ? `${m.beds} bed` : 'Studio'} · {m.area} m²
                </span>
                <span className="plan-price">{m.price}</span>
              </button>
              {picked === m.id && (
                <div className="plan-detail" ref={detail}>
                  <div className="plan-draw">
                    {m.floors && (
                      <div className="plan-floors" role="group" aria-label="Floor">
                        {m.floors.map((f, i) => (
                          <button key={i} aria-pressed={floor === i} onClick={() => setFloor(i)}>
                            {f.name}
                          </button>
                        ))}
                      </div>
                    )}
                    <PlanSvg model={m.floors ? { ...m.floors[floor]?.model, name: m.name } : m} />
                  </div>
                  <div className="plan-info">
                    <span className="eyebrow">
                      {m.kind} · {m.place}
                    </span>
                    <h3>{m.name}</h3>
                    <p>{m.note}</p>
                    <dl>
                      <div>
                        <dt>{m.area} m²</dt>
                        <dd>Interior</dd>
                      </div>
                      <div>
                        <dt>{m.beds || 'Studio'}</dt>
                        <dd>Bedrooms</dd>
                      </div>
                      <div>
                        <dt>{m.spaces}</dt>
                        <dd>Spaces</dd>
                      </div>
                      <div>
                        <dt>{m.price}</dt>
                        <dd>From</dd>
                      </div>
                    </dl>
                    {tier > 0 ? (
                      <div className="plan-cta">
                        <button className="btn" disabled={busy} onPointerEnter={loadScene} onFocus={loadScene} onClick={() => open(m, 'walk')}>
                          {c.button1} <span className="arrow" />
                        </button>
                        <button className="btn btn--ghost" disabled={busy} onPointerEnter={loadScene} onClick={() => open(m, 'model')}>
                          {c.button2}
                        </button>
                      </div>
                    ) : (
                      <p className="pu-note">3D needs a WebGL-capable browser.</p>
                    )}
                    {c.note && <p className="pu-note">{c.note}</p>}
                  </div>
                </div>
              )}
            </Fragment>
          ))}
        </div>
      </div>
      {viewer && <PlanViewer key={viewer.model.id} model={viewer.model} start={viewer.start} floor={viewer.floor} onClose={() => setViewer(null)} />}
    </section>
  )
}
