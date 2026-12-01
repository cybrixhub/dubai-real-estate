import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { published } from '../plans/published.js'
import { content, saved } from '../content/index.js'
import PlanSvg from '../plans/PlanSvg.jsx'
import PlanViewer, { loadScene } from '../plans/PlanViewer.jsx'
import { tier } from '../lib/device.js'
import '../plans/plans.css'

/** Homes as floor plans (managed in the admin panel). 3D only loads once something is opened. */
export default function Plans() {
  const c = content.plans
  const listings = useMemo(() => published(saved.plans), [])
  const [picked, setPicked] = useState(null)
  const [viewer, setViewer] = useState(null) // { model, start }
  const detail = useRef(null)
  const open = (model, start) => setViewer({ model, start })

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
              <button className={`plan-card ${picked === m.id ? 'is-on' : ''}`} aria-expanded={picked === m.id} onClick={() => setPicked(picked === m.id ? null : m.id)}>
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
                    <PlanSvg model={m} />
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
                        <dt>{m.rooms.length}</dt>
                        <dd>Spaces</dd>
                      </div>
                      <div>
                        <dt>{m.price}</dt>
                        <dd>From</dd>
                      </div>
                    </dl>
                    {tier > 0 ? (
                      <div className="plan-cta">
                        <button className="btn" onPointerEnter={loadScene} onFocus={loadScene} onClick={() => open(m, 'walk')}>
                          {c.button1} <span className="arrow" />
                        </button>
                        <button className="btn btn--ghost" onPointerEnter={loadScene} onClick={() => open(m, 'model')}>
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
      {viewer && <PlanViewer key={viewer.model.id} model={viewer.model} start={viewer.start} onClose={() => setViewer(null)} />}
    </section>
  )
}
