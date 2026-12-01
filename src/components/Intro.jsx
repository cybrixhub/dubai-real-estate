import { useEffect, useRef } from 'react'
import { content } from '../content/index.js'
import { gsap } from '../lib/scroll.js'
import { prefersReducedMotion } from '../lib/device.js'

export default function Intro() {
  const c = content.intro
  const root = useRef(null)
  useEffect(() => {
    const ctx = gsap.context(() => {
      if (prefersReducedMotion) {
        gsap.set('.w', { opacity: 1 })
        return
      }
      gsap.to('.w', {
        opacity: 1,
        stagger: 0.04,
        ease: 'none',
        scrollTrigger: { trigger: '.intro-statement', start: 'top 82%', end: 'bottom 45%', scrub: 0.6 },
      })
      gsap.from('.intro-meta > div', {
        y: 30,
        opacity: 0,
        stagger: 0.12,
        duration: 1.1,
        ease: 'power3.out',
        scrollTrigger: { trigger: '.intro-meta', start: 'top 88%' },
      })
    }, root)
    return () => ctx.revert()
  }, [])

  return (
    <section className="section intro" ref={root} aria-label="Our approach">
      <div className="container intro-grid">
        <span className="eyebrow">{c.eyebrow}</span>
        <div>
          <p className="intro-statement">
            {c.statement.split(' ').map((w, i) => (
              <span key={i} className="w">
                {w}{' '}
              </span>
            ))}
          </p>
          <div className="intro-meta">
            {c.points.map((p, i) => (
              <div key={i}>
                <strong style={{ display: 'block', color: 'var(--charcoal)', marginBottom: 6 }}>{p.title}</strong>
                {p.text}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
