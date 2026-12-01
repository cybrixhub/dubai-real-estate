import { useMemo } from 'react'

/** The plan as a crisp drawing. `marker` (ref) is the visitor's position on the mini-map. */
export default function PlanSvg({ model, labels = true, active, onRoom, marker, className = '', onOpening, onWall, picked }) {
  const B = model.bounds
  const p = 0.5
  const vb = `${B.x0 - p} ${B.z0 - p} ${B.x1 - B.x0 + 2 * p} ${B.z1 - B.z0 + 2 * p}`
  const marks = useMemo(
    () =>
      model.openings.map((o, i) => {
        if (o.kind === 'open') return null
        const X = o.axis === 'x'
        const pt = (u, v) => (X ? `${u},${o.at + v}` : `${o.at + v},${u}`)
        if (o.kind === 'door' || o.kind === 'entry') {
          const w = o.b - o.a
          return <path key={i} className="ps-door" d={`M${pt(o.a, 0)} L${pt(o.a, w)} A${w},${w} 0 0 ${X ? 0 : 1} ${pt(o.b, 0)}`} />
        }
        return <path key={i} className="ps-glass" d={`M${pt(o.a, -0.07)} L${pt(o.b, -0.07)} M${pt(o.a, 0.07)} L${pt(o.b, 0.07)}`} />
      }),
    [model]
  )
  return (
    <svg className={`ps ${className}`} viewBox={vb} role="img" aria-label={`Floor plan of ${model.name}`}>
      {model.rooms.map((r) => (
        <g key={r.id} className={`ps-room t-${r.type} ${active === r.id ? 'is-active' : ''}`} onClick={onRoom ? () => onRoom(r.id) : undefined}>
          {r.tiles.map((t, i) => (
            <rect key={i} x={t[0]} y={t[1]} width={t[2] - t[0]} height={t[3] - t[1]} />
          ))}
        </g>
      ))}
      {model.walls.map((w, i) => (
        <rect key={i} className={w.kind === 'rail' ? 'ps-rail' : 'ps-wall'} x={w.x0} y={w.z0} width={w.x1 - w.x0} height={w.z1 - w.z0} />
      ))}
      {marks}
      {onWall &&
        model.walls.map((w, i) => (
          <rect
            key={`w${i}`}
            className={`ps-hit ${picked?.wall === i ? 'is-on' : ''}`}
            x={w.x0 - 0.08}
            y={w.z0 - 0.08}
            width={w.x1 - w.x0 + 0.16}
            height={w.z1 - w.z0 + 0.16}
            onClick={(e) => {
              const s = e.currentTarget.ownerSVGElement
              const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(s.getScreenCTM().inverse())
              onWall(i, [p.x, p.y])
            }}
          />
        ))}
      {onOpening &&
        model.openings.map((o, i) => {
          const [x, y, w, h] = o.axis === 'x' ? [o.a, o.at - 0.25, o.b - o.a, 0.5] : [o.at - 0.25, o.a, 0.5, o.b - o.a]
          return <rect key={`o${i}`} className={`ps-hit ${o.kind === 'entry' ? 'is-entry' : ''} ${picked?.opening === i ? 'is-on' : ''}`} x={x} y={y} width={w} height={h} onClick={() => onOpening(i)} />
        })}
      {labels &&
        model.rooms.map((r) => {
          const w = r.rect[2] - r.rect[0]
          const d = r.rect[3] - r.rect[1]
          const turn = d > w * 1.5 && w < 2.2
          const s = Math.min(0.34, (turn ? d : w) / (r.name.length * 0.62))
          if (s < 0.15) return null
          const x = (r.rect[0] + r.rect[2]) / 2
          const z = (r.rect[1] + r.rect[3]) / 2
          return (
            <text key={r.id} x={x} y={z} fontSize={s} transform={turn ? `rotate(-90 ${x} ${z})` : undefined}>
              <tspan x={x}>{r.name}</tspan>
              {Math.min(w, d) > 1.5 && (
                <tspan x={x} dy={s * 1.25} className="ps-area">
                  {r.area} m²
                </tspan>
              )}
            </text>
          )
        })}
      {marker && (
        <g ref={marker} className="ps-me">
          <path d="M0,0 L-0.9,-1.5 A1.75,1.75 0 0 1 0.9,-1.5 Z" />
          <circle r="0.26" />
        </g>
      )}
    </svg>
  )
}
