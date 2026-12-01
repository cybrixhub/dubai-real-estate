import { useEffect, useState } from 'react'
import { tier } from './device.js'

/*
 * Preloader state. The markup and animation live in index.html (they paint before any JS); this module
 * tracks what is really ready and lifts the curtain once everything the visitor is about to see has
 * been built, compiled and drawn once behind it.
 */
const WEIGHTS =
  tier === 2
    ? { hero: 0.45, interior: 0.3, explorer: 0.25 } // desktop: hero, penthouse, explorer tower
    : tier === 1
      ? { hero: 0.6, interior: 0.4 } // phones: the explorer stays on demand (a second 3D scene is too much GPU memory)
      : {}
const CAP = 12000 // never hold a visitor longer than this
const MIN = 900 // long enough never to flash
const done = new Map()
const listeners = new Set()
export const boot = { revealed: false, revealedAt: 0 }

let resolveReveal
/** Resolves when the curtain lifts. */
export const whenRevealed = new Promise((r) => (resolveReveal = r))

const el = document.getElementById('preloader')
/** Resolves just before that: scenes start running behind the curtain, so first-frame hitches are never seen. */
let resolveRehearsal
export const whenRehearsing = new Promise((r) => (resolveRehearsal = r))

let shown = 0
function paint(p) {
  shown = Math.max(shown, p)
  if (!el) return
  el.style.setProperty('--p', shown.toFixed(3)) // eased by a CSS transition on the compositor
  const n = el.querySelector('[data-pct]')
  if (n) n.textContent = String(Math.round(shown * 100))
}

let lifting = false
function lift() {
  if (lifting) return
  lifting = true
  resolveRehearsal()
  paint(1)
  // let the bar finish, then hand over
  setTimeout(() => {
    boot.revealed = true
    boot.revealedAt = performance.now()
    resolveReveal()
    document.documentElement.classList.remove('is-loading')
    el?.classList.add('is-done')
    setTimeout(() => el?.remove(), 1200)
  }, 320)
}

/** Run the hero behind the curtain until it is steady (12 good frames in a row), within reason. */
function rehearse() {
  if (lifting || rehearsing) return
  rehearsing = true
  resolveRehearsal()
  if (!('hero' in WEIGHTS)) return lift()
  const t0 = performance.now()
  let last = t0
  let good = 0
  const frame = () => {
    const now = performance.now()
    good = now - last < 60 ? good + 1 : 0
    last = now
    if ((good >= 12 && now - t0 > 500) || now - t0 > 1400) lift()
    else requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}
let rehearsing = false

function check() {
  const p = Object.entries(WEIGHTS).reduce((a, [k, w]) => a + w * (done.get(k) || 0), 0)
  paint(0.04 + 0.96 * p)
  listeners.forEach((f) => f())
  if (Object.keys(WEIGHTS).every((k) => done.get(k) === 1)) {
    const fonts = document.fonts?.ready || Promise.resolve()
    const cap = new Promise((r) => setTimeout(r, 1500))
    Promise.race([fonts, cap]).then(() => setTimeout(rehearse, Math.max(0, MIN - performance.now())))
  }
}

/** Report real progress (0..1) of one part; 1 = built, compiled and drawn. */
export function report(part, p = 1) {
  if (!(part in WEIGHTS) || (done.get(part) || 0) >= p) return
  done.set(part, p)
  if (!lifting) check()
}

/** Resolves when a part has reached `p`, or when the curtain lifts without it. */
export function whenDone(part, p = 1) {
  return new Promise((r) => {
    const f = () => {
      if ((done.get(part) || 0) < p && !boot.revealed) return
      listeners.delete(f)
      r()
    }
    listeners.add(f)
    whenRevealed.then(f)
    f()
  })
}

/** Yield between heavy build steps: back to back behind the curtain, idle time once the page is in use. */
export function slice(timeout = 1200) {
  if (!boot.revealed) return new Promise((r) => setTimeout(r, 0))
  return new Promise((r) => (window.requestIdleCallback ? window.requestIdleCallback(r, { timeout }) : setTimeout(r, 120)))
}

function useFlag(promise, initial) {
  const [v, set] = useState(initial)
  useEffect(() => {
    let on = true
    promise.then(() => on && set(true))
    return () => {
      on = false
    }
  }, [promise])
  return v
}
export const useRevealed = () => useFlag(whenRevealed, boot.revealed)
export const useRehearsing = () => useFlag(whenRehearsing, boot.revealed)

// the limit counts visible time only: a tab opened in the background cannot draw, so it keeps preparing
let seen = 0
const clock = setInterval(() => {
  if (document.visibilityState === 'visible') seen += 250
  if (seen >= CAP) lift()
  if (lifting) clearInterval(clock)
}, 250)
check()
