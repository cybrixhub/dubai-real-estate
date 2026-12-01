/*
 * Every text on the website, with its original wording. The admin panel saves changes over these;
 * anything not changed there keeps the value below.
 */
export const DEFAULTS = {
  brand: {
    name: 'AURELLE',
    tagline: 'Dubai Residences',
    metaTitle: 'Aurelle — Dubai Private Residences',
    metaDescription:
      "Aurelle curates Dubai's most exceptional residences — sky villas, beachfront estates and penthouses across Downtown, Palm Jumeirah, Dubai Marina and Business Bay.",
    navResidences: 'Residences',
    navWhy: 'Why Dubai',
    navCta: 'Private viewing',
  },
  hero: {
    eyebrow: 'Private residences · Dubai',
    line1: 'Live above',
    line2: 'the horizon.',
    text: 'Aurelle curates Dubai’s most exceptional addresses — sky residences, beachfront villas and full-floor penthouses, selected for architecture that will still matter in fifty years.',
    button1: 'Explore residences',
    button2: 'Private consultation',
    cardEyebrow: 'Now releasing',
    cardTitle: 'The Aurelle Gold',
    cardText: 'Waterfront Downtown · 24 floors · gold-fin façade',
    cardLeftLabel: 'Floors available',
    cardLeftValue: '9',
    cardRightLabel: 'From',
    cardRightValue: 'AED 6.2M',
    stats: [
      { value: 'AED 9.4B', label: 'Transacted' },
      { value: '1,280', label: 'Homes placed' },
      { value: '17 yrs', label: 'In Dubai' },
    ],
  },
  tour: {
    eyebrow: 'Now releasing',
    title: 'The Aurelle Gold',
    text: '24 floors wrapped in brushed-gold fins, set in a private 4-acre park with a reflecting pond.',
    facts: [
      { value: '96 m', label: 'Height' },
      { value: '124', label: 'Residences' },
      { value: 'Q4 2028', label: 'Handover' },
    ],
    cards: [
      { eyebrow: 'Duplex penthouse · Level 23', title: 'The Salon', text: '64 m² of living beneath 3.8 m ceilings, framed by full-height glass on two sides.' },
      { eyebrow: 'Entertaining', title: 'Dining & kitchen', text: 'A walnut table for ten, a marble island and a linear fireplace in one long, light-filled room.' },
      { eyebrow: 'The view', title: '270° over the Gulf', text: 'From the supertall spire to the open sea — golden hour, every evening.' },
    ],
    button: 'Request a private viewing',
  },
  intro: {
    eyebrow: 'Our approach',
    statement:
      'We believe a home in Dubai should be chosen the way great architecture is made — slowly, with intent, and with an eye on the next generation. Every residence we represent is visited, measured and lived in by our team before it reaches you.',
    points: [
      { title: 'Curated, not listed', text: 'Fewer than one in twelve developments we review earns a place in our portfolio.' },
      { title: 'One advisor, end to end', text: 'From first viewing to title deed, Golden Visa and handover — a single point of contact.' },
    ],
  },
  explorer: {
    eyebrow: 'The Aurelle Gold · Downtown Dubai',
    title: 'Discover Your',
    titleEm: 'Future Residence',
    text: 'A forty-storey tower wrapped in brushed-gold fins, rising above the Burj skyline — four private residences on every floor, each with floor-to-ceiling views of the Gulf and the city.',
    facts: [
      { value: '40', label: 'Floors' },
      { value: '158 m', label: 'Height' },
      { value: '160', label: 'Residences' },
      { value: '4', label: 'Per floor' },
    ],
    button: 'Explore Building',
    note: 'Illustrative demonstration tower. Layouts and areas show design intent, not architectural plans.',
  },
  why: {
    eyebrow: 'Why Dubai',
    title: 'A city built',
    titleEm: 'for the long view',
    text: 'Political stability, a currency pegged to the US dollar, world-class infrastructure and one of the most transparent property registries in the region — Dubai has become the safe harbour for global private wealth.',
    reasons: [
      { prefix: '', value: '0', suffix: '%', label: 'Personal income tax', note: 'No tax on rental income or capital gains for individuals.' },
      { prefix: 'up to ', value: '7', suffix: '%', label: 'Gross rental yields', note: 'Among the highest of any global gateway city.' },
      { prefix: 'AED ', value: '2', suffix: 'M', label: 'Golden Visa threshold', note: '10-year renewable residency through property ownership.' },
      { prefix: '', value: '100', suffix: '%', label: 'Freehold ownership', note: 'Full foreign ownership in designated freehold zones.' },
    ],
    note: 'Indicative figures for guidance only. Yields vary by community and property; visa and ownership rules are set by the relevant UAE authorities and may change. Speak with an advisor for current criteria.',
  },
  plans: {
    eyebrow: 'Floor plans in 3D',
    title: 'Walk the plan',
    titleEm: 'before it’s built',
    text: 'Choose a home to see its plan, then step inside and walk every room.',
    button1: 'Start 3D walkthrough',
    button2: 'View 3D model',
    note: 'Illustrative sample. Layouts and prices are examples.',
  },
  contact: {
    eyebrow: 'Private consultation',
    title: 'Let’s find',
    titleEm: 'your address',
    text: 'Tell us how you’d like to live. An advisor will reply within one business day with a private shortlist — and arrange viewings in person or by live video.',
    address: 'Gate Avenue, DIFC · Dubai, UAE',
    phone: '+971 4 000 0000',
    email: 'advisory@aurelle.example',
    formTitle: 'Book a private viewing',
    formText: 'All conversations are confidential.',
    interests: ['Buying a home', 'Investment portfolio', 'Off-plan release', 'Golden Visa property', 'Selling with Aurelle'],
    budgets: ['< AED 3M', 'AED 3–10M', 'AED 10–25M', 'AED 25M +'],
    button: 'Send enquiry',
    consent: 'By submitting you agree to be contacted about your enquiry. We never share your details.',
    thanks: 'Your advisor will be in touch within one business day.',
  },
  footer: {
    text: 'Private real estate advisory for Dubai’s most exceptional residences.',
    address: 'Gate Avenue, DIFC',
    hours: 'Sun – Thu · 9:00 – 19:00',
    copyright: 'Aurelle Real Estate. All rights reserved.',
    note: 'Imagery rendered in real time from architectural models.',
  },
}

/** Lists whose length the design fixes. */
const FIXED = new Set(['stats', 'facts', 'cards', 'points'])

/** Saved values over the defaults, keeping the default's shape (unknown keys and wrong types are ignored). */
export function merge(base, saved, key = '') {
  if (Array.isArray(base)) {
    if (!Array.isArray(saved) || !saved.length) return base
    if (FIXED.has(key)) return base.map((b, i) => merge(b, saved[i]))
    return saved.slice(0, 12).map((v, i) => merge(base[Math.min(i, base.length - 1)], v))
  }
  if (base && typeof base === 'object') {
    const s = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}
    return Object.fromEntries(Object.entries(base).map(([k, v]) => [k, Object.hasOwn(s, k) ? merge(v, s[k], k) : v]))
  }
  return typeof saved === 'string' ? saved.slice(0, 1200) : base
}
