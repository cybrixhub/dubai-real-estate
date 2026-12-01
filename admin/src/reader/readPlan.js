/*
 * Opens a visitor's file. Everything happens in this browser tab: the file is never uploaded, stored or
 * sent anywhere. The type is checked by content (not by name), and size, pages and pixels are limited.
 */
import { readText } from './ocr.js'

export const MAX_MB = 15
const MAX_PAGES = 60
const MAX_SIDE = 2400 // pixels analysed

export const MESSAGES = {
  type: 'Please choose a PDF, PNG, JPG or WebP floor plan.',
  size: `That file is larger than ${MAX_MB} MB. Please choose a smaller one.`,
  broken: 'This file could not be opened. It may be damaged or password protected.',
  'no-walls': 'We could not find clear walls. Crop closer to the plan, or try a sharper drawing with solid walls.',
  'no-rooms': 'We found walls but no enclosed rooms. Crop closer to the plan so the whole outline is visible.',
  failed: 'This plan could not be read. Please try another page or a clearer image.',
  slow: 'This drawing took too long to read. Crop closer to the plan and try again.',
}
const fail = (code) => Object.assign(new Error(code), { code })

async function sniff(file) {
  const b = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const is = (...v) => v.every((x, i) => b[i] === x)
  if (is(0x25, 0x50, 0x44, 0x46)) return 'pdf'
  if (is(0x89, 0x50, 0x4e, 0x47)) return 'image'
  if (is(0xff, 0xd8, 0xff)) return 'image'
  if (is(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image'
  return null
}

/** → { pages, page(n) → { canvas, labels, mPerPx }, close() } */
export async function openPlan(file) {
  if (!file || file.size === 0) throw fail('type')
  if (file.size > MAX_MB * 1048576) throw fail('size')
  const kind = await sniff(file)
  if (!kind) throw fail('type')
  try {
    return kind === 'pdf' ? await openPdf(file) : await openImage(file)
  } catch (e) {
    throw typeof e.code === 'string' ? e : fail('broken')
  }
}

async function openImage(file) {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bmp.width * k))
  canvas.height = Math.max(1, Math.round(bmp.height * k))
  const g = canvas.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  return { pages: 1, suggested: 1, page: async () => ({ canvas, labels: await readText(canvas), mPerPx: 0 }), close() {} }
}

async function openPdf(file) {
  const [pdfjs, { default: workerSrc }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
  // no embedded scripts, no external resources
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, enableXfa: false, disableAutoFetch: true, stopAtErrors: false })
  task.onPassword = () => task.destroy()
  const doc = await task.promise
  const pages = Math.min(doc.numPages, MAX_PAGES)
  const texts = async (p) => (await p.getTextContent()).items.filter((i) => i.str?.trim())

  // open on the page that reads most like a floor plan
  let suggested = 1
  let top = 0
  for (let n = 1; n <= Math.min(pages, 20); n++) {
    const p = await doc.getPage(n)
    const all = (await texts(p)).map((i) => i.str).join(' ').toLowerCase()
    const words = (all.match(/\b(bed|bath|living|kitchen|dining|lounge|ens|wir|w\.i\.r|robe|balcony|study|terrace)\b/g) || []).length
    const areas = (all.match(/\d+(\.\d+)?\s*m²/g) || []).length
    const s = words + areas * 2.5 + (/floor plan/.test(all) ? 4 : 0)
    if (s > top) {
      top = s
      suggested = n
    }
  }
  return {
    pages,
    suggested,
    async page(n) {
      const p = await doc.getPage(n)
      const v1 = p.getViewport({ scale: 1 })
      const scale = Math.min(5, 3000 / Math.max(v1.width, v1.height))
      const vp = p.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(vp.width)
      canvas.height = Math.round(vp.height)
      await p.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp }).promise
      const items = await texts(p)
      const labels = items.slice(0, 1500).map((i) => {
        const [x, y] = vp.convertToViewportPoint(i.transform[4] + i.width / 2, i.transform[5])
        return { text: i.str.slice(0, 40), x, y }
      })
      // "1 : 100" printed on the sheet gives the true size (1 pt = 0.3528 mm)
      // (slopes such as "1:50" are noted too: the sheet's scale is the one repeated most, then the larger)
      const seen = {}
      for (const m of items.map((i) => i.str).join(' ').matchAll(/\b1\s*:\s*(50|75|100|125|150|200)\b/g)) seen[m[1]] = (seen[m[1]] || 0) + 1
      const ratio = Object.keys(seen).sort((a, b) => seen[b] - seen[a] || b - a)[0]
      // a scanned page has no text of its own
      return { canvas, labels: labels.length > 3 ? labels : await readText(canvas), mPerPx: ratio ? (0.00035278 * +ratio) / scale : 0 }
    },
    close: () => task.destroy(),
  }
}

/** Reads the cropped part of a page in a worker (so the page never stalls). crop: [x, y, w, h] in 0..1 */
export async function readWalls(page, crop, widthM = 0) {
  const whole = crop[2] > 0.96 && crop[3] > 0.96
  if (whole) {
    // a full sheet: find the drawing first, then read just that part at full sharpness
    const { box } = await analyse(page, crop, 0, true)
    const w = box[2] - box[0]
    const h = box[3] - box[1]
    const p = 0.4 * Math.max(w, h)
    const x0 = Math.max(0, box[0] - p)
    const y0 = Math.max(0, box[1] - p)
    crop = [x0, y0, Math.min(1, box[2] + p) - x0, Math.min(1, box[3] + p) - y0]
  }
  const model = await analyse(page, crop, widthM, false)
  return { model, crop: model.box }
}

function analyse({ canvas, labels, mPerPx }, crop, widthM, coarse) {
  const sx = Math.round(crop[0] * canvas.width)
  const sy = Math.round(crop[1] * canvas.height)
  const sw = Math.max(40, Math.round(crop[2] * canvas.width))
  const sh = Math.max(40, Math.round(crop[3] * canvas.height))
  const k = Math.min(1, MAX_SIDE / Math.max(sw, sh))
  const c = document.createElement('canvas')
  c.width = Math.round(sw * k)
  c.height = Math.round(sh * k)
  const g = c.getContext('2d', { willReadFrequently: true })
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.imageSmoothingQuality = 'high'
  g.drawImage(canvas, sx, sy, sw, sh, 0, 0, c.width, c.height)
  const img = g.getImageData(0, 0, c.width, c.height)
  const near = labels.map((l) => ({ text: l.text, x: (l.x - sx) * k, y: (l.y - sy) * k })).filter((l) => l.x > 0 && l.y > 0 && l.x < c.width && l.y < c.height)
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./detect.worker.js', import.meta.url), { type: 'module' })
    const end = (f) => {
      clearTimeout(timer)
      worker.terminate()
      f()
    }
    const timer = setTimeout(() => end(() => reject(fail('slow'))), 30000)
    worker.onmessage = ({ data }) =>
      end(() => {
        if (!data.ok) return reject(fail(data.code))
        // box in page fractions
        const [a, b, e, f] = data.model.box
        data.model.box = [(a / k + sx) / canvas.width, (b / k + sy) / canvas.height, (e / k + sx) / canvas.width, (f / k + sy) / canvas.height]
        resolve(data.model)
      })
    worker.onerror = () => end(() => reject(fail('failed')))
    worker.postMessage({ buffer: img.data.buffer, w: c.width, h: c.height, mPerPx: mPerPx ? mPerPx / k : 0, widthM, coarse, labels: near }, [img.data.buffer])
  })
}
