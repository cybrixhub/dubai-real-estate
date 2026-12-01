import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { Dialog } from '../ui.jsx'

export default function History({ meta, say, reload }) {
  const [list, setList] = useState(null)
  const [pick, setPick] = useState(null)
  useEffect(() => {
    api.versions().then((d) => setList(d.versions), (e) => say(e.message, true))
  }, [meta.id, say])
  const when = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  return (
    <>
      <header className="head">
        <div>
          <h1>History</h1>
          <p>Every save is kept, up to the last 20. Restoring one makes it live again.</p>
        </div>
      </header>
      {list && !list.length && <p className="empty">Nothing has been saved yet. The website shows its original content.</p>}
      <ol className="past">
        {list?.map((v, i) => (
          <li key={v.id}>
            <span>{when(v.at)}</span>
            {i === 0 ? (
              <b>Live now</b>
            ) : (
              <button className="b" onClick={() => setPick(v)}>
                Restore
              </button>
            )}
          </li>
        ))}
      </ol>
      {pick && (
        <Dialog
          title="Restore this version?"
          onClose={() => setPick(null)}
          actions={
            <>
              <button className="b" onClick={() => setPick(null)}>
                Cancel
              </button>
              <button
                className="b b-main"
                onClick={async () => {
                  try {
                    await api.restore(pick.id)
                    await reload()
                    say('Restored. The website shows this version.')
                  } catch (e) {
                    say(e.message, true)
                  }
                  setPick(null)
                }}
              >
                Restore
              </button>
            </>
          }
        >
          <p>The website goes back to how it was on {when(pick.at)}. The current version stays in this list.</p>
        </Dialog>
      )}
    </>
  )
}
