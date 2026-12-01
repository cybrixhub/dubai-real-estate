import { useEffect, useState } from 'react'
import { DEFAULTS } from '../../../src/content/defaults.js'
import { SCHEMA } from '../schema.js'

const clone = (v) => JSON.parse(JSON.stringify(v))

function Field({ def: [key, label, kind, fixed], value, base, onChange }) {
  if (kind === 'list' || Array.isArray(kind)) {
    const items = value || []
    const set = (i, v) => onChange(items.map((q, k) => (k === i ? v : q)))
    const blank = kind === 'list' ? '' : Object.fromEntries(kind.map(([k]) => [k, '']))
    return (
      <fieldset className="set">
        <legend>{label}</legend>
        {items.map((it, i) => (
          <div className={`set-item ${kind === 'list' ? 'is-line' : ''}`} key={i}>
            {kind === 'list' ? (
              <input aria-label={`${label} ${i + 1}`} value={it} maxLength={120} onChange={(e) => set(i, e.target.value)} />
            ) : (
              <div className="grid">
                {kind.map((d) => (
                  <Field key={d[0]} def={d} value={it[d[0]]} base={base?.[i]?.[d[0]]} onChange={(v) => set(i, { ...it, [d[0]]: v })} />
                ))}
              </div>
            )}
            {!fixed && items.length > 1 && (
              <button type="button" className="b-link" onClick={() => onChange(items.filter((_, k) => k !== i))}>
                Remove
              </button>
            )}
          </div>
        ))}
        {!fixed && items.length < 12 && (
          <button type="button" className="b-link" onClick={() => onChange([...items, blank])}>
            Add another
          </button>
        )}
      </fieldset>
    )
  }
  return (
    <label className={`f ${kind === 'long' ? 'f-long' : ''}`}>
      <span>{label}</span>
      {kind === 'long' ? <textarea rows={Math.min(6, Math.max(2, Math.ceil((value || '').length / 70)))} value={value} maxLength={1200} onChange={(e) => onChange(e.target.value)} /> : <input value={value} maxLength={200} onChange={(e) => onChange(e.target.value)} />}
      {typeof base === 'string' && base !== value && (
        <button type="button" className="b-link f-reset" onClick={() => onChange(base)}>
          Use the original
        </button>
      )}
    </label>
  )
}

export default function Content({ site, save, sub, setDirty }) {
  const [draft, setDraft] = useState(() => clone(site.content))
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState(sub)
  useEffect(() => setTab(sub), [sub])
  const page = SCHEMA.find((s) => s.id === tab) || SCHEMA[0]
  // the draft covers every section, so switching sections never asks about unsaved changes
  const open = (id) => {
    setTab(id)
    history.replaceState(null, '', `#/content/${id}`)
  }
  const changed = (id) => JSON.stringify(draft[id]) !== JSON.stringify(site.content[id])
  const dirty = SCHEMA.some((s) => changed(s.id))
  // moving between these pages keeps the draft; only leaving the editor asks
  useEffect(() => {
    setDirty(dirty)
    return () => setDirty(false)
  }, [dirty, setDirty])

  const publish = async () => {
    setBusy(true)
    await save({ ...site, content: draft }, 'Published. The website shows the new text.')
    setBusy(false)
  }
  return (
    <>
      <header className="head">
        <div>
          <h1>Website content</h1>
          <p>Change any text on the website. Nothing is public until you publish.</p>
        </div>
      </header>
      <div className="editor">
        <nav className="editor-nav" aria-label="Sections">
          {SCHEMA.map((s) => (
            <button key={s.id} aria-current={s.id === page.id ? 'true' : undefined} onClick={() => open(s.id)}>
              {s.label}
              {changed(s.id) && <i title="Not published yet" />}
            </button>
          ))}
        </nav>
        <Fields page={page.id} draft={draft} setDraft={setDraft} />
      </div>
      {dirty && (
        <div className="bar" role="region" aria-label="Unsaved changes">
          <span>Changes are not published yet</span>
          <button className="b" onClick={() => setDraft(clone(site.content))}>
            Discard
          </button>
          <button className="b b-main" disabled={busy} onClick={publish}>
            {busy ? 'Publishing…' : 'Publish changes'}
          </button>
        </div>
      )}
    </>
  )
}

function Fields({ page, draft, setDraft }) {
  const s = SCHEMA.find((q) => q.id === page)
  return (
    <section className="panel" key={s.id}>
      <h2>{s.label}</h2>
      <div className="grid">
        {s.fields.map((d) => (
          <Field key={d[0]} def={d} value={draft[s.id][d[0]]} base={DEFAULTS[s.id][d[0]]} onChange={(v) => setDraft((q) => ({ ...q, [s.id]: { ...q[s.id], [d[0]]: v } }))} />
        ))}
      </div>
    </section>
  )
}
