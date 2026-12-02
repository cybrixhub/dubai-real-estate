import { detectPlan, findDrawings } from './detect.js'

const KNOWN = ['no-walls', 'no-rooms', 'unclear']
self.onmessage = ({ data }) => {
  try {
    const lines = []
    for (let i = 0; i < data.lines.length; i += 6) lines.push(Array.from(data.lines.subarray(i, i + 6)))
    const job = { ...data, lines, data: new Uint8ClampedArray(data.buffer) }
    if (data.task === 'find') self.postMessage({ ok: true, boxes: findDrawings(job) })
    else self.postMessage({ ok: true, model: detectPlan(job) })
  } catch (e) {
    if (!KNOWN.includes(e.message)) console.error(e)
    self.postMessage({ ok: false, code: KNOWN.includes(e.message) ? e.message : 'failed' })
  }
}
