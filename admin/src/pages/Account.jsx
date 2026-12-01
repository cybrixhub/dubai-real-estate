export default function Account({ session }) {
  return (
    <>
      <header className="head">
        <div>
          <h1>Account</h1>
          <p>Signed in as {session.email}</p>
        </div>
      </header>
      <section className="panel">
        <h2>Change the email or password</h2>
        <p>
          On your computer, open a terminal in the project folder and run <code>npm run admin:account</code>. It asks for the new email and password. Everyone who is signed in is signed out.
        </p>
        <p>
          For the online website, copy the three lines it writes in <code>admin/.env</code> into Vercel → Settings → Environment Variables, then redeploy.
        </p>
      </section>
      <section className="panel">
        <h2>How the studio is protected</h2>
        <ul className="plain">
          <li>The password is stored only as a salted scrypt hash, never as text.</li>
          <li>You are signed out after 12 hours, and the sign-in cookie cannot be read by any script.</li>
          <li>Five wrong passwords start a waiting time that doubles with each further try.</li>
          <li>Floor plan files are read in this browser. Only the finished plan and its cover picture are saved.</li>
        </ul>
      </section>
    </>
  )
}
