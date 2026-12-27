'use client'

import type { CompleteAssessment, ExplainedKey } from '@/engine'
import { money } from '@/format'
import { SECOND_KINDS, newLoanName } from './copy'
import { Figure } from './explain'
import { useWidth } from './parts'

const TOP = 40
const FLOW = 62
const NEED = 46
const SUPPORT = 26
const GAP = 3

interface Part {
  id: string
  name: string
  value: number
  color: string
  of: ExplainedKey
}

/**
 * Everything owed flowing into the one loan that must pay it back, drawn to the same scale as
 * the largest loan the rent and the value allow. Whatever sticks out past its line is the problem.
 */
export function MergeDiagram({ assessment }: { assessment: CompleteAssessment }) {
  const [ref, width] = useWidth()
  const { expected: r, inputs } = assessment
  const parts: Part[] = [
    { id: 'first', name: 'Hard money loan', value: r.firstLoan, color: 'var(--sky)', of: 'firstLoan' },
    { id: 'second', name: secondName(inputs.secondKind), value: r.secondLoan, color: 'var(--orange)', of: 'secondLoan' },
    { id: 'mine', name: 'My cash', value: r.myCash, color: 'var(--violet)', of: 'myCash' },
    { id: 'costs', name: 'Refinance costs', value: r.loanNeeded - r.totalToPayBack, color: 'var(--stone)', of: 'loanNeededCosts' },
  ].filter((p) => p.value >= 0.5) as Part[]

  // Room for more lines of text when the letters are large for the screen.
  const label = width < 200 ? 74 : width < 260 ? 54 : 30
  const short = r.newLoan < r.loanNeeded
  const scale = width > 0 ? (width - GAP * (parts.length - 1)) / Math.max(r.loanNeeded, r.newLoan) : 0
  const needWidth = r.loanNeeded * scale
  const supportWidth = r.newLoan * scale
  const limitX = Math.min(width - 1, Math.max(1, supportWidth))
  const needTop = TOP + FLOW
  const supportTop = needTop + NEED + label
  const height = supportTop + SUPPORT + label - 4

  let topX = 0
  let bottomX = 0
  const drawn = parts.map((p) => {
    const w = p.value * scale
    const at = { ...p, w, topX, bottomX }
    topX += w + GAP
    bottomX += w
    return at
  })

  const summary = `You would owe ${money(r.totalToPayBack)}. One loan of ${money(r.loanNeeded)} would pay it back. ${newLoanName(r)}: ${money(r.newLoan)}.`
  return (
    <figure className="merge">
      <div ref={ref} className="merge-canvas" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={summary}>
            <defs>
              <pattern id="over" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="9" height="9" fill="var(--stop)" />
                <rect width="3.5" height="9" fill="var(--stop-edge)" />
              </pattern>
              <clipPath id="need-shape">
                <rect x="0" y={needTop} width={Math.max(0, needWidth)} height={NEED} rx="10" />
              </clipPath>
            </defs>

            <g className="merge-flows">
              {drawn.map((p) => (
                <path key={p.id} d={ribbon(p.topX, p.w, p.bottomX, TOP - 2, needTop + 2)} fill={p.color} opacity="0.32" />
              ))}
            </g>
            {drawn.map((p) => (
              <rect key={p.id} x={p.topX} y="0" width={Math.max(2, p.w)} height={TOP} rx={Math.min(8, p.w / 2)} fill={p.color} />
            ))}

            <g className="merge-need" clipPath="url(#need-shape)">
              <rect x="0" y={needTop} width={Math.min(needWidth, supportWidth)} height={NEED} fill="var(--go)" />
              {short && (
                <rect x={supportWidth} y={needTop} width={needWidth - supportWidth} height={NEED} fill="url(#over)" />
              )}
            </g>
            <rect x="1.5" y={supportTop} width={Math.max(2, supportWidth - 3)} height={SUPPORT} rx="8" className="merge-support" />
            {/* The limit, drawn across both bars but not through the label between them. */}
            <path
              d={`M${limitX} ${needTop - 8}V${needTop + NEED + 3}M${limitX} ${supportTop - 2}V${supportTop + SUPPORT}`}
              className="merge-line"
            />
          </svg>
        )}
        <div className="merge-label" style={{ top: needTop + NEED }}>
          <span>One loan you need</span>
          <Figure of="loanNeeded">{money(r.loanNeeded)}</Figure>
        </div>
        <div className="merge-label" style={{ top: supportTop + SUPPORT }}>
          <span>{newLoanName(r)}</span>
          <Figure of="newLoan">{money(r.newLoan)}</Figure>
        </div>
      </div>
      <figcaption>
        <ul className="legend">
          {parts.map((p) => (
            <li key={p.id}>
              <i style={{ background: p.color }} />
              <span>{p.name}</span>
              <Figure of={p.of}>{money(p.value)}</Figure>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  )
}

function secondName(kind: CompleteAssessment['inputs']['secondKind']): string {
  return kind === 'gap' ? 'Down payment loan' : SECOND_KINDS[kind].name
}

function ribbon(x1: number, w: number, x2: number, y1: number, y2: number): string {
  const mid = (y1 + y2) / 2
  return `M${x1} ${y1}C${x1} ${mid} ${x2} ${mid} ${x2} ${y2}H${x2 + w}C${x2 + w} ${mid} ${x1 + w} ${mid} ${x1 + w} ${y1}Z`
}
