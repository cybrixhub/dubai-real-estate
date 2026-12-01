import { createRoot } from 'react-dom/client'
import '@fontsource/cormorant-garamond/latin-300.css'
import '@fontsource/cormorant-garamond/latin-400.css'
import '@fontsource/cormorant-garamond/latin-500.css'
import '@fontsource/cormorant-garamond/latin-400-italic.css'
import '@fontsource-variable/manrope/index.css'
import '../../src/plans/plans.css'
import './admin.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(<App />)
