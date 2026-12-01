import { DEFAULTS, merge } from './defaults.js'

/** The website's texts. Filled once, before the first render (see load). */
export const content = merge(DEFAULTS, null)
/** Floor plans saved in the admin panel; null = nothing saved yet, show the built-in samples. */
export const saved = { plans: null }

const KEY = 'aurelle-content'
const WAIT = 1500 // a slow answer never holds the page longer than this

function use(data) {
  if (!data || typeof data !== 'object') return false
  Object.assign(content, merge(DEFAULTS, data.content))
  saved.plans = Array.isArray(data.plans) ? data.plans : null
  return true
}

/** Saved content if it answers quickly, otherwise the copy from the last visit, otherwise the defaults. */
export async function load() {
  const get = fetch('/api/content', { credentials: 'omit' })
    .then((r) => (r.ok && /json/.test(r.headers.get('content-type') || '') ? r.json() : null))
    .then((d) => {
      try {
        if (d) localStorage.setItem(KEY, JSON.stringify(d))
      } catch {
        /* private window or full */
      }
      return d
    })
    .catch(() => null)
  const data = await Promise.race([get, new Promise((r) => setTimeout(r, WAIT, null))])
  if (!use(data)) {
    try {
      use(JSON.parse(localStorage.getItem(KEY)))
    } catch {
      /* first visit */
    }
  }
  document.title = content.brand.metaTitle
  document.querySelector('meta[name="description"]')?.setAttribute('content', content.brand.metaDescription)
}
