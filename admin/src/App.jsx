import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { api, whenSignedOut } from './api.js'
import { DEFAULTS, merge } from '../../src/content/defaults.js'
import { samples } from '../../src/plans/published.js'
import { Brand, Icon } from './ui.jsx'
import Login from './Login.jsx'
import Overview from './pages/Overview.jsx'
import Plans from './pages/Plans.jsx'
import Content from './pages/Content.jsx'
import History from './pages/History.jsx'
import Account from './pages/Account.jsx'

const PlanEditor = lazy(() => import('./pages/PlanEditor.jsx'))

const PAGES = [
  ['overview', 'Overview', 'home'],
  ['plans', 'Floor plans', 'plan'],
  ['content', 'Website content', 'page'],
  ['history', 'History', 'clock'],
  ['account', 'Account', 'user'],
]
const route = () => location.hash.replace(/^#\/?/, '').split('/')

export default function App() {
  const [session, setSession] = useState(null)
  const [site, setSite] = useState(null) // { content, plans }
  const [meta, setMeta] = useState({ id: '', at: 0, writable: true })
  const [path, setPath] = useState(route)
  const [toast, setToast] = useState(null)
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    api.session().then(setSession, (e) => setError(e.message))
    whenSignedOut(() => setSession((s) => ({ ...s, signedIn: false })))
    let from = location.hash
    const onHash = () => {
      if (location.hash === from) return
      if (window.__dirty && !confirm('You have changes that are not saved. Leave this page?')) return history.replaceState(null, '', from || '#/')
      from = location.hash
      setPath(route())
      window.scrollTo(0, 0)
    }
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    window.__dirty = dirty
    const stop = (e) => dirty && e.preventDefault()
    addEventListener('beforeunload', stop)
    return () => removeEventListener('beforeunload', stop)
  }, [dirty])

  const load = useCallback(async () => {
    try {
      const d = await api.site()
      setMeta({ id: d.id, at: d.at, writable: d.writable })
      setSite(d.site || { content: merge(DEFAULTS, null), plans: samples() })
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }, [])
  useEffect(() => {
    if (session?.signedIn) load()
  }, [session?.signedIn, load])

  const say = useCallback((text, bad) => {
    setToast({ text, bad, k: Date.now() })
  }, [])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), toast.bad ? 7000 : 3500)
    return () => clearTimeout(t)
  }, [toast])

  /** Saves and goes live at once. */
  const save = useCallback(
    async (next, text = 'Saved. The website is updated.') => {
      try {
        const d = await api.save(meta.id, next)
        setMeta((m) => ({ ...m, id: d.id, at: d.at }))
        setSite(d.site)
        setDirty(false)
        say(text)
        return true
      } catch (e) {
        say(e.message, true)
        return false
      }
    },
    [meta.id, say]
  )
  const logout = async () => {
    await api.logout().catch(() => {})
    setSite(null)
    setDirty(false)
    setSession((s) => ({ ...s, signedIn: false, email: undefined }))
  }
  const go = (p) => (location.hash = `#/${p}`)

  if (error && !site)
    return (
      <div className="wait">
        <Brand />
        <p>{error}</p>
        <button className="b" onClick={() => location.reload()}>
          Try again
        </button>
      </div>
    )
  if (!session)
    return (
      <div className="wait">
        <Brand />
      </div>
    )
  if (!session.signedIn) return <Login session={session} onDone={(d) => setSession({ ...session, signedIn: true, configured: true, email: d.email })} />
  if (!site)
    return (
      <div className="wait">
        <Brand />
        <i className="spin" />
      </div>
    )

  const [page = 'overview', sub] = path[0] ? path : ['overview']
  const props = { site, meta, save, say, go, sub, setDirty, session, logout, reload: load }
  return (
    <div className="studio">
      <aside className="rail">
        <a href="#/overview" aria-label="Aurelle Studio">
          <Brand />
        </a>
        <nav aria-label="Studio">
          {PAGES.map(([id, label, icon]) => (
            <a key={id} href={`#/${id}`} aria-current={page === id ? 'page' : undefined}>
              <Icon name={icon} />
              <span>{label}</span>
            </a>
          ))}
        </nav>
        <div className="rail-end">
          <a href="/" target="_blank" rel="noreferrer">
            <Icon name="out" />
            <span>View website</span>
          </a>
          <button onClick={logout}>
            <Icon name="exit" />
            <span>Logout</span>
          </button>
        </div>
      </aside>
      <main className="desk">
        {!meta.writable && <p className="msg is-bad">Storage is not connected on this server, so nothing can be saved yet.</p>}
        <Suspense fallback={<i className="spin" />}>
          {page === 'plans' && sub ? (
            <PlanEditor key={sub} {...props} />
          ) : page === 'plans' ? (
            <Plans {...props} />
          ) : page === 'content' ? (
            <Content {...props} />
          ) : page === 'history' ? (
            <History {...props} />
          ) : page === 'account' ? (
            <Account {...props} />
          ) : (
            <Overview {...props} />
          )}
        </Suspense>
      </main>
      {toast && (
        <div className={`toast ${toast.bad ? 'is-bad' : ''}`} role={toast.bad ? 'alert' : 'status'} key={toast.k}>
          {toast.text}
        </div>
      )}
    </div>
  )
}
