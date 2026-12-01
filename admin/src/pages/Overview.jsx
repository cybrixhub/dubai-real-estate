import { toListing } from '../../../src/plans/published.js'
import PlanSvg from '../../../src/plans/PlanSvg.jsx'
import { SCHEMA } from '../schema.js'
import { ago } from '../ui.jsx'

export default function Overview({ site, meta, go }) {
  const list = site.plans.map(toListing).filter(Boolean)
  const live = list.filter((p) => p.published)
  const hour = new Date().getHours()
  return (
    <>
      <header className="head">
        <div>
          <h1>Good {hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}</h1>
          <p>
            {live.length} {live.length === 1 ? 'home is' : 'homes are'} live
            {list.length > live.length ? `, ${list.length - live.length} kept as draft` : ''}. Last change: {ago(meta.at)}.
          </p>
        </div>
        <button className="b b-main" onClick={() => go('plans/new')}>
          Add a floor plan
        </button>
      </header>

      <section className="strip" aria-label="Homes on the website">
        {live.slice(0, 4).map((p, i) => (
          <a key={p.id} href={`#/plans/${p.id}`} className={`strip-${i}`}>
            {p.cover ? <img src={p.cover} alt="" /> : <PlanSvg model={p} labels={false} />}
            <span>
              <b>{p.name}</b>
              {p.place}
            </span>
          </a>
        ))}
        {!live.length && <p className="empty">No home is live. Add a floor plan to show the section on the website.</p>}
      </section>

      <h2 className="sub">Website content</h2>
      <section className="tiles">
        {SCHEMA.map((s) => (
          <a key={s.id} href={`#/content/${s.id}`}>
            <b>{s.label}</b>
            <span>{s.about}</span>
          </a>
        ))}
      </section>
    </>
  )
}
