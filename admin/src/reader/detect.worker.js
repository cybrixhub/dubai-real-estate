import { detectPlan } from './detect.js'

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ ok: true, model: detectPlan({ ...data, data: new Uint8ClampedArray(data.buffer) }) })
  } catch (e) {
    self.postMessage({ ok: false, code: e.message === 'no-walls' || e.message === 'no-rooms' ? e.message : 'failed' })
  }
}
