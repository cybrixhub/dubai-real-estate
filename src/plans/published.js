import { listings } from './data.js'

/** One saved record + its geometry: a built-in sample by id, or the plan that was uploaded. */
export function toListing(p) {
  const base = listings.find((l) => l.id === p.id)
  const floors = p.floors?.filter((f) => f.model)
  if (!base && !p.model && !floors?.length) return null
  const { model, floors: _f, ...info } = p
  const shape = base || model || floors[0].model
  const many = !base && floors?.length > 1
  return {
    ...shape,
    ...info,
    ...(many ? { floors, area: floors.reduce((a, f) => a + f.model.area, 0) } : {}),
    // counted before a large plan was shortened for the page (see slim)
    ...(p.lazy ? { area: p.lazy.area, spaces: p.lazy.spaces } : { spaces: many ? floors.reduce((a, f) => a + f.model.rooms.length, 0) : shape.rooms.length }),
    cover: p.cover || (base ? `/plans/${p.id}.webp` : ''),
  }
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
