'use client'

import { useRef, useState, type ReactNode, type RefObject } from 'react'
import type { DecisionBasis } from '@/engine'
import { changeLender, chooseSource, inOrder, sameTerms, typeFigure, type Deal, type Figure, type FigureKey, type LoanId, type SourceId, type TermStatus } from '@/data/deal'
import { updateDeal } from '@/data/store'
import { day, todayIso } from '@/format'
import { FIGURE_NAMES, SOURCE_NAMES } from './copy'
import { Chips, NumberField, Warning, type Unit } from './parts'

const UNITS: Partial<Record<FigureKey, Unit>> = {
  firstPointsPct: 'points',
  monthsRenovation: 'months',
  monthsLicensing: 'months',
  monthsTenant: 'months',
  monthsWaiting: 'months',
  refiYears: 'years',
  refiMinCoverage: 'ratio',
}
const unitOf = (key: FigureKey): Unit => UNITS[key] ?? (/Pct|Rate|Ltv/.test(key) ? 'percent' : 'money')

const MOST: Record<Unit, number> = { money: 9_999_999, percent: 100, months: 60, years: 40, points: 20, ratio: 5 }
const MOST_FOR: Partial<Record<FigureKey, number>> = {
  secondFeePct: 50,
  refiCostPct: 25,
  sellCostPct: 50,
  firstRate: 60,
  secondRate: 60,
  refiRate: 30,
}

/** Reads and saves one figure of a deal, together with its source and today's date. */
export function FigureInput({
  deal,
  figure,
  sources,
  big,
  hint,
  optional,
  between,
  settled,
  agreed,
}: {
  deal: Deal
  figure: FigureKey
  /** Where this number can come from. The first tap on a source also stamps today's date. */
  sources?: SourceId[]
  big?: boolean
  hint?: string
  optional?: boolean
  /** Shown between the number and its sources. */
  between?: ReactNode
  /** The figure as it was when its source was last chosen, when that happens outside this input. */
  settled?: RefObject<Figure>
  /** The deal as it was when the loan this figure belongs to was last said to be quoted or not. */
  agreed?: RefObject<Deal>
}) {
  const f = deal.figures[figure]
  const opened = useRef(deal)
  const own = useRef(f)
  const last = settled ?? own
  const unit = unitOf(figure)
  return (
    <>
      <NumberField
        label={FIGURE_NAMES[figure]}
        value={f.value}
        unit={unit}
        max={MOST_FOR[figure] ?? MOST[unit]}
        onChange={(value) => updateDeal(deal.id, (d) => typeFigure(d, figure, value, todayIso(), last.current, agreed?.current))}
        // A first answer keeps the source picked for it only until I leave the box.
        onLeave={() => {
          if (last.current.value === null) last.current = f
        }}
        big={big}
        hint={hint}
        optional={optional}
      />
      {between}
      {sources && (
        <Chips
          label="Where is this number from?"
          options={sources.map((id) => ({ id, name: SOURCE_NAMES[id] }))}
          value={sources.includes(f.source) ? f.source : null}
          onChange={(source) => {
            last.current = { value: f.value, source, date: todayIso() }
            updateDeal(deal.id, (d) => chooseSource(d, figure, [], source, todayIso(), opened.current))
          }}
        />
      )}
    </>
  )
}

/** A low, middle and high figure. Decisions may use the low or middle one, never the high one. */
export function RangeInput({
  deal,
  low,
  middle,
  high,
  basisKey,
  sources,
}: {
  deal: Deal
  low: FigureKey
  middle: FigureKey
  high: FigureKey
  basisKey: 'arvBasis' | 'rentBasis'
  sources: SourceId[]
}) {
  const settled = {
    [low]: useRef(deal.figures[low]),
    [middle]: useRef(deal.figures[middle]),
    [high]: useRef(deal.figures[high]),
  }
  const basis = deal[basisKey]
  const main = basis === 'low' ? low : middle
  const other = basis === 'low' ? middle : low
  const { source } = deal.figures[main]
  const opened = useRef(deal)
  const [typing, setTyping] = useState(false)
  const choose = (chosen: SourceId) => {
    const beside = [low, middle, high].filter((key) => key !== main)
    const next = chooseSource(deal, main, beside, chosen, todayIso(), opened.current)
    for (const key of [low, middle, high]) settled[key]!.current = next.figures[key]
    updateDeal(deal.id, () => next)
  }
  const comesFrom = (key: FigureKey) => {
    const f = deal.figures[key]
    return f.value === null ? undefined : `${SOURCE_NAMES[f.source]}, ${day(f.date)}`
  }
  return (
    <div className="range" onFocus={(e) => setTyping(e.target instanceof HTMLInputElement)} onBlur={() => setTyping(false)}>
      <FigureInput key={main} deal={deal} figure={main} big settled={settled[main]} />
      <Chips<DecisionBasis>
        label="Decide with"
        options={[
          { id: 'middle', name: 'Middle figure' },
          { id: 'low', name: 'Low figure, safer' },
        ]}
        value={basis}
        onChange={(b) => updateDeal(deal.id, (d) => ({ ...d, [basisKey]: b }))}
      />
      <Chips
        label="Where is this number from?"
        options={sources.map((id) => ({ id, name: SOURCE_NAMES[id] }))}
        value={sources.includes(source) ? source : null}
        onChange={choose}
      />
      <div className="rows">
        <FigureInput key={other} deal={deal} figure={other} optional settled={settled[other]} hint={comesFrom(other)} />
        <FigureInput deal={deal} figure={high} optional settled={settled[high]} hint={comesFrom(high)} />
      </div>
      <p className="fine">The high figure is for reference only. It is never used in the numbers.</p>
      {/* Half a number is often out of order, so this waits until I leave the box. */}
      {!typing && !inOrder(deal, low, middle, high) && (
        <Warning>These are out of order. Low should be the smallest and high the largest.</Warning>
      )}
    </div>
  )
}

/** The terms of one loan and who they come from. Unverified terms can never lead to a Go. */
export function LoanTerms({ deal, loan, figures, optional = [] }: { deal: Deal; loan: LoanId; figures: FigureKey[]; optional?: FigureKey[] }) {
  const terms = deal.loans[loan]
  /** The deal when the status below was last chosen. Typing the same terms again brings the quote back. */
  const agreed = useRef(deal)
  const name = useRef<HTMLInputElement>(null)
  /** The deal before I typed another lender's name, to go back to if I was only fixing the name. */
  const [before, setBefore] = useState<Deal | null>(null)
  const opened = useRef(terms.lender)
  const setTerms = (change: Partial<Deal['loans'][LoanId]>) => {
    const next = { ...deal, loans: { ...deal.loans, [loan]: { ...terms, ...change } } }
    updateDeal(deal.id, () => next)
    return next
  }
  const rename = (lender: string) => {
    const other = before === null && opened.current.trim() !== '' && lender.trim() !== opened.current.trim()
    if (!other) return void setTerms({ lender })
    setBefore(deal)
    updateDeal(deal.id, (d) => changeLender(d, loan, lender, todayIso()))
  }
  const sameLender = () => {
    if (!before) return
    // Terms I have changed since then are still not this lender's quote.
    const quote = sameTerms(deal, before, loan) ? before.loans[loan] : terms
    const next = {
      ...deal,
      lenderPermission: before.lenderPermission,
      checks: before.checks,
      loans: { ...deal.loans, [loan]: { ...quote, lender: terms.lender } },
    }
    updateDeal(deal.id, () => next)
    agreed.current = next
    opened.current = terms.lender
    setBefore(null)
    name.current?.focus()
  }
  return (
    <>
      <div className="rows">
        {figures.map((figure) => (
          <FigureInput key={figure} deal={deal} figure={figure} optional={optional.includes(figure)} agreed={agreed} />
        ))}
      </div>
      <Chips<TermStatus>
        label="Are these the lender's real terms?"
        options={[
          { id: 'quoted', name: SOURCE_NAMES.quoted },
          { id: 'published', name: SOURCE_NAMES.published },
          { id: 'unverified', name: SOURCE_NAMES.unverified },
        ]}
        value={terms.status}
        onChange={(status) => {
          agreed.current = setTerms({ status, date: todayIso() })
        }}
      />
      <label className="field-text">
        Lender name <span className="tag">optional</span>
        <input ref={name} value={terms.lender} maxLength={80} autoComplete="off" onChange={(e) => rename(e.target.value)} />
      </label>
      {before && (
        <Warning>
          <p>A new lender has not quoted or approved anything yet, so those answers start over.</p>
          <button type="button" className="quiet" onClick={sameLender}>
            It is the same lender, I only fixed the name
          </button>
        </Warning>
      )}
      {terms.status !== 'unverified' && <p className="fine">Checked {day(terms.date)}.</p>}
    </>
  )
}
