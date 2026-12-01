import Lenis from 'lenis'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { prefersReducedMotion } from './device.js'
import { boot, whenRehearsing, whenRevealed } from './boot.js'

gsap.registerPlugin(ScrollTrigger)
// Mobile URL-bar show/hide must not re-layout pinned sections mid-scroll.
ScrollTrigger.config({ ignoreMobileResize: true })

let lenis = null

export function initSmoothScroll() {
  if (lenis || prefersReducedMotion) return () => {}
  lenis = new Lenis({ duration: 0.8, easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), smoothWheel: true, wheelMultiplier: 1.1 })
  lenis.on('scroll', ScrollTrigger.update)
  if (import.meta.env.DEV) window.__lenis = lenis
  const raf = (time) => lenis.raf(time * 1000)
  gsap.ticker.add(raf)
  gsap.ticker.lagSmoothing(0)
  // Always open on the hero (the intro is designed for it), unless a deep link asks otherwise.
  lenis.scrollTo(0, { immediate: true, force: true })
  if (!boot.revealed) {
    lenis.stop()
    whenRehearsing.then(() => ScrollTrigger.refresh())
    whenRevealed.then(() => lenis?.start())
  }
  if (location.hash.length > 1) {
    const hash = location.hash
    whenRevealed.then(() => setTimeout(() => scrollToTarget(hash), 400))
  }
  return () => {
    gsap.ticker.remove(raf)
    lenis.destroy()
    lenis = null
  }
}

/** Scroll to an absolute Y position (works with or without Lenis). */
export function scrollToY(y, { immediate = false, duration = 1.1 } = {}) {
  if (immediate) {
    if (lenis) lenis.scrollTo(y, { immediate: true, force: true })
    else window.scrollTo(0, y)
  } else if (lenis) lenis.scrollTo(y, { duration })
  else window.scrollTo({ top: y, behavior: prefersReducedMotion ? 'auto' : 'smooth' })
}

export function scrollToTarget(target) {
  const el = typeof target === 'string' ? document.getElementById(decodeURIComponent(target.replace(/^#/, ''))) : target
  if (!el) return
  if (lenis)
    lenis.scrollTo(el, {
      offset: 0,
      duration: 1.6,
      // if layout changed mid-flight (lazy content, pin refresh), finish the last stretch precisely
      onComplete: () => {
        if (Math.abs(el.getBoundingClientRect().top) > 4) lenis?.scrollTo(el, { duration: 0.6 })
      },
    })
  else el.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' })
}

export function lockScroll(lock) {
  if (lenis) lock ? lenis.stop() : lenis.start()
  document.documentElement.style.overflow = lock ? 'hidden' : ''
}

export { gsap, ScrollTrigger }
