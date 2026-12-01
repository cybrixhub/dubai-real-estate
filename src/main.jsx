import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { tier } from './lib/device.js'
import { load } from './content/index.js'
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

// texts saved in the admin panel arrive while the preloader is up
load().finally(() =>
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
)

// Start fetching the 3D hero code right after the first render is committed (it is built behind
// the preloader) — the download does not wait for React to hand it over.
if (tier > 0) setTimeout(() => import('./three/HeroScene.jsx'), 0)
