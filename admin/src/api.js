let onSignedOut = () => {}
export const whenSignedOut = (f) => (onSignedOut = f)

async function call(method, path, body, raw) {
  let r
  try {
    r = await fetch(`/api/admin${path}`, {
      method,
      credentials: 'same-origin',
      headers: { ...(method === 'GET' ? {} : { 'X-Aurelle-Admin': '1' }), ...(body && !raw ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? (raw ? body : JSON.stringify(body)) : undefined,
    })
  } catch {
    throw new Error('No connection to the server. Please try again.')
  }
  const isJson = /json/.test(r.headers.get('content-type') || '')
  const data = isJson ? await r.json() : {}
  if (!isJson) throw new Error('The admin server is not running here.')
  if (r.status === 401 && path !== '/login') onSignedOut()
  if (!r.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: r.status })
  return data
}

export const api = {
  session: () => call('GET', '/session'),
  login: (email, password) => call('POST', '/login', { email, password }),
  setup: (email, password) => call('POST', '/setup', { email, password }),
  logout: () => call('POST', '/logout', {}),
  site: () => call('GET', '/site'),
  save: (base, site) => call('PUT', '/site', { base, site }),
  media: (blob) => call('POST', '/media', blob, true),
  versions: () => call('GET', '/versions'),
  restore: (id) => call('POST', '/restore', { id }),
}

/** Any picture → a web-sized WebP (never more than 1600 px wide). */
export async function shrink(source) {
  const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source
  const bmp = await createImageBitmap(blob)
  const k = Math.min(1, 1600 / bmp.width)
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  return new Promise((r) => c.toBlob(r, 'image/webp', 0.85))
}
