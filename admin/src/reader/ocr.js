/*
 * Reads the printed room names and sizes on an image plan, in this browser (nothing is sent anywhere).
 * Long straight lines are erased first: walls and furniture crossing a word are what confuse text reading.
 */
let worker = null

async function start() {
  const [{ createWorker }, { default: workerPath }, { default: core }, { default: lang }] = await Promise.all([
    import('tesseract.js'),
    import('tesseract.js/dist/worker.min.js?url'),
    import('tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'),
    import('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url'),
  ])
  const abs = (u) => new URL(u, location.href).href
  const langPath = abs(lang).split('/').slice(0, -1).join('/') // the library adds the file name itself
  const w = await createWorker('eng', 1, { langPath, workerPath: abs(workerPath), corePath: abs(core), workerBlobURL: false, cacheMethod: 'none', gzip: true })
  await w.setParameters({ tessedit_pageseg_mode: '11' })
  return w
}

/** Black on white, without runs longer than `len` pixels (letters are shorter). */
export function eraseLines(data, w, h, len) {
  const ink = new Uint8Array(w * h)
  for (let i = 0; i < ink.length; i++) {
    const p = i * 4
    ink[i] = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2] < 170 ? 1 : 0
  }
  const out = ink.slice()
  const sweep = (n, m, at) => {
    for (let v = 0; v < m; v++)
      for (let u = 0; u < n; ) {
        if (!ink[at(u, v)]) {
          u++
          continue
        }
        let e = u
        while (e < n && ink[at(e, v)]) e++
        if (e - u > len) for (let k = u; k < e; k++) out[at(k, v)] = 0
        u = e
      }
  }
  sweep(w, h, (u, v) => v * w + u)
  sweep(h, w, (u, v) => u * w + v)
  return out
}

/** canvas → [{ text, x, y }] in canvas pixels. Never throws: a plan without names is still a plan. */
export async function readText(canvas) {
  try {
    const k = Math.min(2, 2400 / canvas.width)
    const w = Math.round(canvas.width * k)
    const h = Math.round(canvas.height * k)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d', { willReadFrequently: true })
    g.imageSmoothingQuality = 'high'
    g.drawImage(canvas, 0, 0, w, h)
    const img = g.getImageData(0, 0, w, h)
    const keep = eraseLines(img.data, w, h, Math.max(30, Math.round(w / 70)))
    for (let i = 0; i < keep.length; i++) {
      const p = i * 4
      if (!keep[i]) img.data[p] = img.data[p + 1] = img.data[p + 2] = 255
    }
    g.putImageData(img, 0, 0)
    worker ||= start()
    const late = new Promise((r) => setTimeout(r, 30000, null))
    const res = await Promise.race([worker.then((eng) => eng.recognize(c, {}, { blocks: true, text: false })), late])
    if (!res) {
      worker = null
      return []
    }
    return (res.data.blocks || [])
      .flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
      .map((l) => ({ text: l.text.trim().slice(0, 40), x: (l.bbox.x0 + l.bbox.x1) / 2 / k, y: (l.bbox.y0 + l.bbox.y1) / 2 / k }))
      .filter((l) => l.text.length > 1 || /[WD]/.test(l.text))
  } catch (e) {
    console.warn('Text on the plan could not be read', e)
    worker = null
    return []
  }
}
