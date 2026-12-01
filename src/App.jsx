import { useEffect, useState } from 'react'
import { initSmoothScroll, ScrollTrigger } from './lib/scroll.js'
import Nav from './components/Nav.jsx'
import Hero from './components/Hero.jsx'
import Intro from './components/Intro.jsx'
import Explorer from './components/Explorer.jsx'
import WhyDubai from './components/WhyDubai.jsx'
import Plans from './components/Plans.jsx'
import Contact from './components/Contact.jsx'
import Footer from './components/Footer.jsx'

export default function App() {
  const [enquiry] = useState('')

  useEffect(() => {
    const stop = initSmoothScroll()
    const onLoad = () => ScrollTrigger.refresh()
    window.addEventListener('load', onLoad)
    document.fonts?.ready.then(onLoad)
    return () => {
      stop()
      window.removeEventListener('load', onLoad)
    }
  }, [])

  return (
    <>
      <Nav />
      <main>
        <Hero />
        <Intro />
        <Explorer />
        <WhyDubai />
        <Plans />
        <Contact enquiry={enquiry} />
      </main>
      <Footer />
    </>
  )
}
