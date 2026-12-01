export default function Account({ session, logout }) {
  return (
    <>
      <header className="head">
        <h1>Account</h1>
      </header>
      <section className="panel account">
        <div>
          <span className="hint">Signed in as</span>
          <strong>{session.email}</strong>
        </div>
        <button className="b b-main" onClick={logout}>
          Logout
        </button>
      </section>
    </>
  )
}
