import { useState } from 'react'
import { samples, toListing } from '../../../src/plans/published.js'
import PlanSvg from '../../../src/plans/PlanSvg.jsx'
import { Dialog, Icon, Switch } from '../ui.jsx'

export default function Plans({ site, save, go }) {
  const [busy, setBusy] = useState(false)
  const [gone, setGone] = useState(null)
  const plans = site.plans
  const run = async (next, text) => {
    setBusy(true)
    await save({ ...site, plans: next }, text)
    setBusy(false)
  }
  const move = (i, d) => {
    const next = [...plans]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    run(next, 'Order saved.')
  }
  const missing = samples().filter((s) => !plans.some((p) => p.id === s.id))
  return (
    <>
      <header className="head">
        <div>
          <h1>Floor plans</h1>
          <p>Homes appear on the website in this order. Switch one off to keep it as a draft.</p>
        </div>
        <button className="b b-main" onClick={() => go('plans/new')}>
          Add a floor plan
        </button>
      </header>
      <ul className="homes" aria-busy={busy}>
        {plans.map((p, i) => {
          const m = toListing(p)
          if (!m) return null
          return (
            <li key={p.id} className={p.published ? '' : 'is-off'}>
              <a className="homes-shot" href={`#/plans/${p.id}`} aria-label={`Edit ${p.name}`}>
                {m.cover ? <img src={m.cover} alt="" loading="lazy" /> : <PlanSvg model={m} labels={false} />}
              </a>
              <div className="homes-info">
                <a href={`#/plans/${p.id}`}>{p.name}</a>
                <span>{[p.place, p.beds ? `${p.beds} bed` : p.kind, `${m.area} m²`].filter(Boolean).join(' · ')}</span>
                <span>{p.price}</span>
              </div>
              <div className="homes-do">
                <label className="homes-live">
                  {p.published ? 'Live' : 'Draft'}
                  <Switch on={p.published} label={`Show ${p.name} on the website`} disabled={busy} onChange={(on) => run(plans.map((q) => (q.id === p.id ? { ...q, published: on } : q)), on ? `${p.name} is live.` : `${p.name} is hidden from the website.`)} />
                </label>
                <button className="b-icon" disabled={busy || !i} onClick={() => move(i, -1)} aria-label={`Move ${p.name} up`}>
                  <Icon name="up" />
                </button>
                <button className="b-icon" disabled={busy || i === plans.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${p.name} down`}>
                  <Icon name="down" />
                </button>
                <button className="b" onClick={() => go(`plans/${p.id}`)}>
                  Edit
                </button>
                <button className="b-link is-bad" onClick={() => setGone(p)}>
                  Delete
                </button>
              </div>
            </li>
          )
        })}
      </ul>
      {!plans.length && <p className="empty">No floor plans yet. Add one, or bring back the sample homes.</p>}
      {missing.length > 0 && (
        <button className="b-link" disabled={busy} onClick={() => run([...plans, ...missing.map((s) => ({ ...s, published: false }))], 'Sample homes added as drafts.')}>
          Bring back {missing.length} sample {missing.length === 1 ? 'home' : 'homes'}
        </button>
      )}
      {gone && (
        <Dialog
          title={`Delete ${gone.name}?`}
          onClose={() => setGone(null)}
          actions={
            <>
              <button className="b" onClick={() => setGone(null)}>
                Keep it
              </button>
              <button
                className="b b-bad"
                onClick={() => {
                  run(plans.filter((q) => q.id !== gone.id), `${gone.name} was deleted.`)
                  setGone(null)
                }}
              >
                Delete
              </button>
            </>
          }
        >
          <p>It disappears from the website at once. You can bring it back from History for the last 20 saves.</p>
        </Dialog>
      )}
    </>
  )
}
