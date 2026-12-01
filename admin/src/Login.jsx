import { useState } from 'react'
import { api } from './api.js'
import { Brand } from './ui.jsx'

export default function Login({ session, onDone }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      onDone(await api.login(email, password))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  return (
    <div className="login">
      <div className="login-view" aria-hidden="true">
        <img src="/explorer-tower.webp" alt="" />
        <div className="login-line">
          <p>
            Every home begins
            <br />
            <em>as a plan.</em>
          </p>
        </div>
      </div>
      <main className="login-side">
        <form className="login-form" onSubmit={submit}>
          <Brand />
          <div>
            <h1>Welcome back</h1>
            <p>Sign in to manage the residences, floor plans and pages.</p>
          </div>
          <label className="f">
            <span>Email</span>
            <input type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="f">
            <span>Password</span>
            <span className="f-pass">
              <input type={show ? 'text' : 'password'} autoComplete="current-password" required maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} />
              <button type="button" onClick={() => setShow(!show)}>
                {show ? 'Hide' : 'Show'}
              </button>
            </span>
          </label>
          {(error || !session.configured) && (
            <p className="msg is-bad" role="alert">
              {error || 'Sign-in is not available right now.'}
            </p>
          )}
          <button className="b b-main b-wide" disabled={busy || !session.configured}>
            {busy ? 'One moment…' : 'Sign In'}
          </button>
          <a className="login-back" href="/">
            Back to the website
          </a>
        </form>
      </main>
    </div>
  )
}
