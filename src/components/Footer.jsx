import { content } from '../content/index.js'
import { Brand } from './Nav.jsx'
import { scrollToTarget } from '../lib/scroll.js'

const go = (href) => (e) => {
  e.preventDefault()
  scrollToTarget(href)
}

export default function Footer() {
  const c = content.footer
  const { phone } = content.contact
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-top">
          <div>
            <Brand />
            <p style={{ maxWidth: '22em', marginTop: 20, fontSize: '0.9rem' }}>
              {c.text}
            </p>
          </div>
          <div>
            <h5>Explore</h5>
            <ul>
              <li><a href="#explore" onClick={go('#explore')}>{content.brand.navResidences}</a></li>
            </ul>
          </div>
          <div>
            <h5>Company</h5>
            <ul>
              <li><a href="#why-dubai" onClick={go('#why-dubai')}>{content.brand.navWhy}</a></li>
              <li><a href="#contact" onClick={go('#contact')}>Contact</a></li>
            </ul>
          </div>
          <div>
            <h5>Visit</h5>
            <ul>
              <li>{c.address}</li>
              <li>{c.hours}</li>
              <li><a href={`tel:${phone.replace(/[^+\d]/g, '')}`}>{phone}</a></li>
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} {c.copyright}</span>
          <span>{c.note}</span>
        </div>
        <div className="footer-word" aria-hidden="true">{content.brand.name}</div>
      </div>
    </footer>
  )
}
