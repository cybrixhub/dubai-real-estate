import { listings } from './data.js'

/** One saved record + its geometry: a built-in sample by id, or the plan that was uploaded. */
export function toListing(p) {
  const base = listings.find((l) => l.id === p.id)
  if (!base && !p.model) return null
  const { model, ...info } = p
  const shape = base || model
  return { ...shape, ...info, cover: p.cover || (base ? `/plans/${p.id}.webp` : '') }
}

/** The built-in samples as editable records (what the admin panel starts with). */
export const samples = () =>
  listings.map((l) => ({
    id: l.id,
    name: l.name,
    place: l.place,
    kind: l.kind,
    beds: l.beds,
    price: l.price,
    note: l.note,
    palette: l.palette,
    outside: l.outside || 'city',
    published: true,
    cover: `/plans/${l.id}.webp`,
  }))

export const published = (saved) => (saved || samples()).map(toListing).filter(Boolean)
