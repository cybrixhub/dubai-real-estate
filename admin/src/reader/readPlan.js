/*
 * Opens a floor plan file and reads it. Everything happens in this browser tab: the file is never uploaded, stored
 * or sent anywhere. The type is checked by content (not by name), and size, pages and pixels are limited.
 */
import { typeFromLabel } from '../../../src/plans/model.js'
import { readText } from './ocr.js'
import { joinText, pageLines } from './vector.js'

export const MAX_MB = 40
const MAX_PAGES = 120
const MAX_FLOORS = 30
const MAX_SIDE = 2400 // pixels analysed

export const MESSAGES = {
  type: 'Please choose a PDF, PNG, JPG or WebP floor plan.',
  size: `That file is larger than ${MAX_MB} MB. Please choose a smaller one.`,
  broken: 'This file could not be opened. It may be damaged or password protected.',
  'no-walls': 'No clear walls were found. Draw a box close around the plan, or use a sharper drawing.',
  'no-rooms': 'Walls were found but no enclosed rooms. Draw a box around the whole outline of one floor.',
  unclear: 'This drawing is not clear enough to build a reliable 3D home. Draw a box around one floor, or use a cleaner drawing (walls without hatching and notes).',
  'no-plans': 'No floor plan was found in this document. Choose the page yourself and draw a box around the plan.',
  failed: 'This plan could not be read. Please try another page or a clearer file.',
  slow: 'This drawing took too long to read. Draw a box close around one floor and try again.',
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

/** → { pages, page(n) → { canvas, labels, lines, mPerPx }, likely() → [page numbers], close() } */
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
  let labels = null
  return {
    pages: 1,
    likely: async () => [1],
    page: async () => ({ n: 1, canvas, lines: [], labels: (labels ||= await readText(canvas)), mPerPx: 0 }),
    close() {},
  }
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

  return {
    pages,
    /** The pages that read like floor plans, in order. Sections, elevations, schedules and notes are left out. */
    async likely(onStep) {
      const found = []
      let silent = 0
      for (let n = 1; n <= pages; n++) {
        onStep?.(n, pages)
        const p = await doc.getPage(n)
        const items = await texts(p)
        if (items.length < 4) {
          silent++
          found.push({ n, score: 2, silent: true }) // scanned: only the drawing can tell
          continue
        }
        const labels = joinText(items, p.getViewport({ scale: 1 }))
        const rooms = labels.filter((l) => typeFromLabel(l.text))
        const kinds = new Set(rooms.map((l) => typeFromLabel(l.text)))
        const all = labels.map((l) => l.text).join(' ').toLowerCase()
        const sizes = (all.match(/\d+'\s*-?\s*\d*"?\s*x\s*\d+'|\d+[.,]\d+\s*x\s*\d+[.,]\d+|\d+([.,]\d+)?\s*m²|\d{4}\s*x\s*\d{4}/g) || []).length
        const title = (all.match(/\b(floor|level|basement|mezzanine|ground|typical)\b[^.]{0,20}\b(plan|layout)\b/g) || []).length
        const other = (all.match(/\b(elevation|section [a-z]-?[a-z]?|schedule|stormwater|sediment|drainage|landscape|shadow diagram|reflected ceiling|electrical|plumbing|structural|slab plan|roof plan|site plan|cover sheet|drawing list)\b/g) || []).length
        const score = Math.min(rooms.length, 14) + kinds.size * 1.5 + Math.min(sizes, 12) * 1.2 + Math.min(title, 3) * 3 - Math.min(other, 10) * 1.2
        // a sheet of sections or elevations names rooms too
        const sliced = (all.match(/\b(section|elevation)s?\b/g) || []).length
        if (rooms.length >= 2 && kinds.size >= 2 && !(sliced > 1 && !title)) found.push({ n, score })
        p.cleanup()
      }
      const real = found.filter((q) => !q.silent)
      const top = Math.max(0, ...real.map((q) => q.score))
      const keep = real.filter((q) => q.score >= Math.max(7, top * 0.36))
      if (keep.length) return keep.map((q) => q.n)
      if (real.length) return real.sort((a, b) => b.score - a.score).slice(0, 2).map((q) => q.n)
      // no words at all: a drawing without text, or scanned sheets
      return found.slice(0, silent > 12 ? 12 : silent).map((q) => q.n)
    },
    async page(n) {
      const p = await doc.getPage(n)
      const v1 = p.getViewport({ scale: 1 })
      const scale = Math.min(5, 3000 / Math.max(v1.width, v1.height))
      const vp = p.getViewport({ scale })
      let lines = []
      try {
        lines = pageLines(await p.getOperatorList(), pdfjs.OPS, vp)
      } catch {
        /* the picture alone will do */
      }
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(vp.width)
      canvas.height = Math.round(vp.height)
      await p.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp }).promise
      const items = await texts(p)
      const labels = joinText(items, vp)
      // "1 : 100" printed on the sheet gives the true size (1 pt = 0.3528 mm)
      // (slopes such as "1:50" are noted too: the sheet's scale is the one repeated most, then the larger)
      const seen = {}
      for (const m of items.map((i) => i.str).join(' ').matchAll(/\b1\s*:\s*(50|75|100|125|150|200|250|300|400|500)\b/g)) seen[m[1]] = (seen[m[1]] || 0) + 1
      const ratio = Object.keys(seen).sort((a, b) => seen[b] - seen[a] || b - a)[0]
      p.cleanup()
      // a scanned page has no text of its own
      return { n, canvas, lines, labels: labels.length > 3 ? labels : await readText(canvas), mPerPx: ratio ? (0.00035278 * +ratio) / scale : 0 }
    },
    close: () => task.destroy(),
  }
}

/**
 * Every floor plan in the document → [{ name, page, model, crop, picture }]
 * hooks: { step(text, done, total), stopped(), found(floor) }
 */
export async function readDocument(doc, hooks) {
  hooks.step('Looking through the pages', 0, 1)
  const list = await doc.likely((n, of) => hooks.step(`Looking through the pages: ${n} of ${of}`, n / of, 1))
  const floors = []
  let problem = null
  for (let i = 0; i < list.length && floors.length < MAX_FLOORS; i++) {
    if (hooks.stopped()) break
    hooks.step(list.length > 1 ? `Reading page ${list[i]} (${i + 1} of ${list.length})` : 'Reading walls, doors, windows and names', i, list.length)
    try {
      const page = await doc.page(list[i])
      for (const f of await readPage(page, hooks)) {
        floors.push(f)
        hooks.found?.(f)
      }
      page.canvas.width = page.canvas.height = doc.pages > 1 ? 1 : page.canvas.width
    } catch (e) {
      problem = e
    }
  }
  if (!floors.length) throw problem && list.length < 2 ? problem : fail('no-plans')
  return tidy(floors)
}

/** Every drawing on one page that reads as a floor plan. */
async function readPage(page, hooks) {
  const boxes = await analyse(page, [0, 0, 1, 1], 0, 'find')
  const out = []
  let problem = null
  for (const b of boxes) {
    if (hooks.stopped()) break
    try {
      out.push(await readBox(page, b))
    } catch (e) {
      problem = e
    }
  }
  if (!out.length) throw problem || fail('no-walls')
  const best = Math.max(...out.map((f) => f.model.quality))
  // a legend, a key plan or a detail on the same sheet is not a floor
  return out.filter((f) => f.model.quality > best * 0.62 && f.model.rooms.length > 1).sort((p, q) => p.crop[1] - q.crop[1] || p.crop[0] - q.crop[0])
}

async function readBox(page, b) {
  const pad = 0.12 * Math.max(b[2] - b[0], b[3] - b[1])
  const x0 = Math.max(0, b[0] - pad)
  const y0 = Math.max(0, b[1] - pad)
  const model = await analyse(page, [x0, y0, Math.min(1, b[2] + pad) - x0, Math.min(1, b[3] + pad) - y0], 0, 'read')
  return { page: page.n, model, crop: model.box, name: floorName(page, model.box), picture: cut(page.canvas, model.box) }
}

/** A part of a page chosen by hand. crop: [x, y, w, h] in 0..1 */
export async function readWalls(page, crop) {
  const model = await analyse(page, crop, 0, 'read')
  return { page: page.n, model, crop: model.box, name: floorName(page, model.box), picture: cut(page.canvas, model.box) }
}

const ORDER = [/basement|lower ground|cellar/, /ground|stilt|parking/, /mezzanine/, /\b(1st|first|one|1)\b/, /\b(2nd|second|two|2)\b/, /\b(3rd|third|three|3)\b/, /\b(4th|fourth|four|4)\b/, /\b(5th|fifth|five|5)\b/, /\b(6th|sixth|6)\b/, /\b(7th|seventh|7)\b/, /\b(8th|eighth|8)\b/, /\b(9th|ninth|9)\b/, /\b(10th|tenth|10)\b/, /typical|upper/, /penthouse/, /roof|terrace/]
const rank = (s) => {
  const i = ORDER.findIndex((r) => r.test(s.toLowerCase()))
  return i < 0 ? 99 : i
}

/** "FIRST FLOOR PLAN" printed by the drawing → "First floor" */
function floorName({ labels, canvas }, [x0, y0, x1, y1]) {
  const [cx, w, h] = [((x0 + x1) / 2) * canvas.width, canvas.width, canvas.height]
  const named = labels
    .filter((l) => !/\b(above|below|over|under|line|refer|see|future|void|slab|ceiling|wall|joist|area|fsr|gfa|total)\b/i.test(l.text))
    .filter((l) => /\b(basement|ground|first|second|third|fourth|fifth|sixth|mezzanine|typical|upper|lower|roof|penthouse|\d{1,2}(st|nd|rd|th)|level\s*\d+|floor\s*\d+)\b/i.test(l.text) && /\b(floor|level|plan|layout|basement|mezzanine|penthouse)\b/i.test(l.text) && l.text.length < 44)
    // near the drawing, and large: a title, not a note
    .map((l) => ({ l, d: Math.abs(l.x - cx) / w - Math.min(0.25, ((l.h || 0) / h) * 5) + (l.y / h > y1 ? (l.y / h - y1) * 0.8 : l.y / h < y0 ? (y0 - l.y / h) * 1.1 : 0.12) }))
    .sort((a, b) => a.d - b.d)[0]
  if (!named) return ''
  const t = named.l.text
    .replace(/\b(proposed|existing|architectural|detailed|detail|general|site|furniture|working|layout|plan|scale.*|drawing|1\s*:\s*\d+)\b/gi, '')
    .replace(/[^A-Za-z0-9& ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
  return t ? t[0].toUpperCase() + t.slice(1, 30) : ''
}

/** Floors in the order of the building; the same floor drawn twice (furniture plan, electrical plan) is kept once. */
function tidy(floors) {
  const keep = []
  for (const f of floors) {
    const same = f.name && keep.find((k) => k.name.toLowerCase() === f.name.toLowerCase() && Math.abs(Math.log(k.model.area / Math.max(1, f.model.area))) < 0.4)
    if (!same) keep.push(f)
    else if (f.model.quality + (f.model.rooms.length > same.model.rooms.length ? 0.03 : 0) > same.model.quality) keep[keep.indexOf(same)] = f
  }
  const top = Math.max(...keep.map((f) => f.model.quality))
  const good = keep.filter((f) => f.model.quality > Math.max(0.42, top * 0.66))
  const list = good.length ? good : [keep.sort((a, b) => b.model.quality - a.model.quality)[0]]
  const sorted = list.every((f) => rank(f.name) < 99) ? list.map((f, i) => [f, i]).sort((a, b) => rank(a[0].name) - rank(b[0].name) || a[1] - b[1]).map((q) => q[0]) : list
  const used = new Set()
  sorted.forEach((f, i) => {
    let n = f.name || (sorted.length > 1 ? `Floor ${i + 1}` : 'Floor plan')
    for (let k = 2; used.has(n); k++) n = `${f.name || 'Floor'} ${k}`
    used.add(n)
    f.name = n
  })
  return sorted
}

function cut(canvas, [a, b, c, d]) {
  const p = 0.02
  const [x, y, X, Y] = [Math.max(0, a - p), Math.max(0, b - p), Math.min(1, c + p), Math.min(1, d + p)]
  const w = (X - x) * canvas.width
  const h = (Y - y) * canvas.height
  const k = Math.min(1, 1000 / Math.max(w, h))
  const o = document.createElement('canvas')
  o.width = Math.max(1, Math.round(w * k))
  o.height = Math.max(1, Math.round(h * k))
  o.getContext('2d').drawImage(canvas, x * canvas.width, y * canvas.height, w, h, 0, 0, o.width, o.height)
  return o.toDataURL('image/jpeg', 0.85)
}

/** task 'find' → boxes of the drawings (page fractions); 'read' → the plan. Runs in a worker, so the page never stalls. */
function analyse({ canvas, labels, lines, mPerPx }, crop, widthM, task) {
  const sx = Math.round(crop[0] * canvas.width)
  const sy = Math.round(crop[1] * canvas.height)
  const sw = Math.max(40, Math.round(crop[2] * canvas.width))
  const sh = Math.max(40, Math.round(crop[3] * canvas.height))
  const k = Math.min(1, (task === 'find' ? 1800 : MAX_SIDE) / Math.max(sw, sh))
  const c = document.createElement('canvas')
  c.width = Math.round(sw * k)
  c.height = Math.round(sh * k)
  const g = c.getContext('2d', { willReadFrequently: true })
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.imageSmoothingQuality = 'high'
  g.drawImage(canvas, sx, sy, sw, sh, 0, 0, c.width, c.height)
  const img = g.getImageData(0, 0, c.width, c.height)
  const inBox = (x, y) => x > -2 && y > -2 && x < c.width + 2 && y < c.height + 2
  const near = labels.map((l) => ({ text: l.text, x: (l.x - sx) * k, y: (l.y - sy) * k })).filter((l) => inBox(l.x, l.y))
  // exact lines travel as one flat array
  const part = []
  for (const [x0, y0, x1, y1, n, w] of lines || []) {
    const q = [(x0 - sx) * k, (y0 - sy) * k, (x1 - sx) * k, (y1 - sy) * k]
    if (inBox(q[0], q[1]) && inBox(q[2], q[3])) part.push(...q, n, w * k)
  }
  const flat = new Float32Array(part)
  const toPage = ([a, b, e, f]) => [(a / k + sx) / canvas.width, (b / k + sy) / canvas.height, (e / k + sx) / canvas.width, (f / k + sy) / canvas.height]
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./detect.worker.js', import.meta.url), { type: 'module' })
    const end = (f) => {
      clearTimeout(timer)
      worker.terminate()
      f()
    }
    const timer = setTimeout(() => end(() => reject(fail('slow'))), 60000)
    worker.onmessage = ({ data }) =>
      end(() => {
        if (!data.ok) return reject(fail(data.code))
        if (task === 'find') return resolve(data.boxes.map(toPage))
        data.model.box = toPage(data.model.box)
        resolve(data.model)
      })
    worker.onerror = () => end(() => reject(fail('failed')))
    worker.postMessage({ task, buffer: img.data.buffer, w: c.width, h: c.height, mPerPx: mPerPx ? mPerPx / k : 0, widthM, labels: near, lines: flat }, [img.data.buffer, flat.buffer])
  })
}
