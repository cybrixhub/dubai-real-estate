import { useState } from 'react'
import { api } from './api.js'
import { Brand } from './ui.jsx'

export default function Login({ session, onDone }) {
  const first = session.canSetUp
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    if (first && password !== again) return setError('The two passwords are different.')
    setBusy(true)
    setError('')
    try {
      onDone(await (first ? api.setup : api.login)(email, password))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  const locked = !session.configured && !first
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
            <h1>{first ? 'Create your account' : 'Welcome back'}</h1>
            <p>{first ? 'This is the first visit on this computer. Choose the email and password for the studio.' : 'Sign in to manage the residences, floor plans and pages.'}</p>
          </div>
          {locked ? (
            <p className="msg is-bad" role="alert">
              The admin account is not set up on this server yet. See admin/README.md.
            </p>
          ) : (
            <>
              <label className="f">
                <span>Email</span>
                <input type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <label className="f">
                <span>Password</span>
                <span className="f-pass">
                  <input
                    type={show ? 'text' : 'password'}
                    autoComplete={first ? 'new-password' : 'current-password'}
                    required
                    minLength={first ? 10 : 1}
                    maxLength={200}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button type="button" onClick={() => setShow(!show)}>
                    {show ? 'Hide' : 'Show'}
                  </button>
                </span>
                {first && <small>At least 10 characters</small>}
              </label>
              {first && (
                <label className="f">
                  <span>Repeat password</span>
                  <input type={show ? 'text' : 'password'} autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} />
                </label>
              )}
              {error && (
                <p className="msg is-bad" role="alert">
                  {error}
                </p>
              )}
              <button className="b b-main b-wide" disabled={busy}>
                {busy ? 'One moment…' : first ? 'Create account' : 'Sign in'}
              </button>
            </>
          )}
          <a className="login-back" href="/">
            Back to the website
          </a>
        </form>
      </main>
    </div>
  )
}
