import { useEffect, useRef } from 'react'

export const Brand = () => (
  <span className="brandmark">
    <b>AURELLE</b>
    <i>Studio</i>
  </span>
)

const PATHS = {
  home: 'M3 11 12 4l9 7v9H3zM9 20v-6h6v6',
  plan: 'M4 4h16v16H4zM4 11h7M15 11h5M11 4v10M11 18v2',
  page: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7',
  clock: 'M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9zM12 7v5l3 2',
  user: 'M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4zM4 21c1-4 4-6 8-6s7 2 8 6',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  left: 'M19 12H5M11 6l-6 6 6 6',
  right: 'M5 12h14M13 6l6 6-6 6',
  exit: 'M10 4H4v16h6M9 12h11M16 8l4 4-4 4',
  out: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
}
export const Icon = ({ name }) => (
  <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
)

export function Switch({ on, onChange, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} title={label} className="sw" disabled={disabled} onClick={() => onChange(!on)}>
      <i />
    </button>
  )
}

export function Dialog({ title, children, onClose, actions }) {
  const ref = useRef(null)
  useEffect(() => {
    const d = ref.current
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog className="dlg" ref={ref} onCancel={(e) => (e.preventDefault(), onClose())} onClick={(e) => e.target === ref.current && onClose()}>
      <div>
        <h2>{title}</h2>
        {children}
        <footer>{actions}</footer>
      </div>
    </dialog>
  )
}

export function ago(t) {
  if (!t) return 'not yet'
  const s = (Date.now() - t) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
