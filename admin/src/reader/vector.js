/*
 * The straight lines of a PDF page, exactly as drawn (no pixels involved): CAD plans keep their true geometry.
 * Returns [x0, y0, x1, y1, neutral, width] in page pixels; `neutral` = grey or black (walls), 0 = coloured.
 */
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]
const MAX = 250000

function neutral(c) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c)
  if (!m) return 1
  const [r, g, b] = m.slice(1).map((v) => parseInt(v, 16))
  if (Math.min(r, g, b) > 215) return -1 // white or nearly: not visible on the sheet
  return Math.max(r, g, b) - Math.min(r, g, b) < 40 ? 1 : 0
}

export function pageLines(opList, OPS, viewport) {
  const out = []
  let m = viewport.transform.slice()
  let stroke = '#000000'
  let fill = '#000000'
  let width = 1
  let dashed = false
  const stack = []
  const hex = (a) => (typeof a[0] === 'string' ? a[0] : a.length >= 3 ? `#${[0, 1, 2].map((i) => Math.max(0, Math.min(255, Math.round(a[i] > 1 || a[i] === 0 ? a[i] : a[i] * 255))).toString(16).padStart(2, '0')).join('')}` : '#000000')
  const PAINT = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke])
  const FILL = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke])
  const { fnArray, argsArray } = opList
  for (let i = 0; i < fnArray.length && out.length < MAX; i++) {
    const a = argsArray[i]
    switch (fnArray[i]) {
      case OPS.save:
        stack.push([m, stroke, fill, width, dashed])
        break
      case OPS.restore:
        if (stack.length) [m, stroke, fill, width, dashed] = stack.pop()
        break
      case OPS.transform:
        m = mul(m, a)
        break
      case OPS.paintFormXObjectBegin:
        stack.push([m, stroke, fill, width, dashed])
        if (a?.[0]) m = mul(m, a[0])
        break
      case OPS.paintFormXObjectEnd:
        if (stack.length) [m, stroke, fill, width, dashed] = stack.pop()
        break
      case OPS.setLineWidth:
        width = a[0]
        break
      case OPS.setGState:
        for (const [k, v] of a[0] || []) {
          if (k === 'LW') width = v
          else if (k === 'D') dashed = (v?.[0] || []).length > 0
        }
        break
      case OPS.setDash:
        dashed = (a[0] || []).length > 0
        break
      case OPS.setStrokeRGBColor:
      case OPS.setStrokeGray:
      case OPS.setStrokeColor:
      case OPS.setStrokeColorN:
        stroke = hex(a)
        break
      case OPS.setFillRGBColor:
      case OPS.setFillGray:
      case OPS.setFillColor:
      case OPS.setFillColorN:
        fill = hex(a)
        break
      case OPS.constructPath: {
        const [kind, paths] = a
        const strokes = PAINT.has(kind)
        const fills = FILL.has(kind)
        if (!strokes && !fills) break
        const n = neutral(strokes ? stroke : fill)
        if (n < 0 || (strokes && dashed)) break
        const w = strokes ? Math.max(0.2, width * Math.hypot(m[0], m[1])) : 0
        for (const d of paths || []) {
          if (!d || typeof d.length !== 'number') continue
          let x = 0, y = 0, sx = 0, sy = 0
          const P = (px, py) => [m[0] * px + m[2] * py + m[4], m[1] * px + m[3] * py + m[5]]
          const line = (X, Y) => {
            const [ax, ay] = P(x, y)
            const [bx, by] = P(X, Y)
            if (Math.abs(ax - bx) > 0.5 || Math.abs(ay - by) > 0.5) out.push([ax, ay, bx, by, n, w])
          }
          for (let k = 0; k < d.length; ) {
            const op = d[k++]
            if (op === 0) {
              x = sx = d[k++]
              y = sy = d[k++]
            } else if (op === 1) {
              const X = d[k++], Y = d[k++]
              line(X, Y)
              x = X
              y = Y
            } else if (op === 2) {
              k += 4
              x = d[k++]
              y = d[k++]
            } else if (op === 3) {
              k += 2
              x = d[k++]
              y = d[k++]
            } else if (op === 4) {
              line(sx, sy)
              x = sx
              y = sy
            } else break
          }
        }
        break
      }
      default:
    }
  }
  return out
}

/** Text runs that sit on one line become one label ("9'-6"x9'-4" was four pieces). */
export function joinText(items, viewport) {
  const t = items
    .filter((i) => i.str?.trim())
    .slice(0, 6000)
    .map((i) => {
      const [x, y] = viewport.convertToViewportPoint(i.transform[4], i.transform[5])
      const k = viewport.scale
      const vertical = Math.abs(i.transform[1]) > Math.abs(i.transform[0])
      return { text: i.str, x, y, w: i.width * k, h: Math.max(1, (i.height || Math.hypot(i.transform[2], i.transform[3])) * k), vertical }
    })
  const out = []
  const flat = t.filter((i) => !i.vertical).sort((a, b) => a.y - b.y || a.x - b.x)
  const used = new Set()
  for (const a of flat) {
    if (used.has(a)) continue
    used.add(a)
    let line = { text: a.text, x0: a.x, x1: a.x + a.w, y: a.y, h: a.h }
    for (let again = true; again; ) {
      again = false
      for (const b of flat) {
        if (used.has(b) || Math.abs(b.y - line.y) > line.h * 0.45) continue
        const gap = b.x - line.x1
        if (gap < -line.h * 0.2 || gap > line.h * 0.55) continue
        used.add(b)
        line = { ...line, text: line.text + (gap > line.h * 0.18 ? ' ' : '') + b.text, x1: b.x + b.w }
        again = true
      }
    }
    out.push({ text: line.text.trim().slice(0, 48), x: (line.x0 + line.x1) / 2, y: line.y - line.h * 0.35, h: line.h })
  }
  for (const a of t) if (a.vertical) out.push({ text: a.text.trim().slice(0, 48), x: a.x, y: a.y - a.w / 2 })
  return out.slice(0, 2500)
}
