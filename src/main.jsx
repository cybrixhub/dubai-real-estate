import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { tier } from './lib/device.js'
// Self-hosted fonts (latin subsets only) — no third-party request on the critical path.
import '@fontsource/cormorant-garamond/latin-300.css'
import '@fontsource/cormorant-garamond/latin-400.css'
import '@fontsource/cormorant-garamond/latin-500.css'
import '@fontsource/cormorant-garamond/latin-300-italic.css'
import '@fontsource/cormorant-garamond/latin-400-italic.css'
import '@fontsource-variable/manrope/index.css'
import './styles.css'

if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
window.scrollTo(0, 0)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
)

// Start fetching the 3D hero code right after the first render is committed (it mounts a little later,
// once the headline reveal has played) — the download no longer waits for React to hand it over.
if (tier > 0) setTimeout(() => import('./three/HeroScene.jsx'), 0)
