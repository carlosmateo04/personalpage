'use client'

import { useRef, useState, type ReactNode, type RefObject } from 'react'
import type { DecisionBasis } from '@/engine'
import { changeLender, inOrder, setFigure, typeFigure, type Deal, type Figure, type FigureKey, type LoanId, type SourceId, type TermStatus } from '@/data/deal'
import { updateDeal } from '@/data/store'
import { day, todayIso } from '@/format'
import { FIGURE_NAMES, SOURCE_NAMES } from './copy'
import { Chips, NumberField, type Unit } from './parts'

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
}) {
  const f = deal.figures[figure]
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
        onChange={(value) => updateDeal(deal.id, (d) => typeFigure(d, figure, value, todayIso(), last.current))}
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
            updateDeal(deal.id, (d) => setFigure(d, figure, d.figures[figure].value, source, todayIso()))
          }}
        />
      )}
    </>
  )
}

/** Sources that are a list of examples, so the low, middle and high figure all come from them. */
const LISTS: SourceId[] = ['renovated_sales', 'comparable_rentals']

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
  const choose = (chosen: SourceId) => {
    const today = todayIso()
    const from = LISTS.includes(chosen) ? [low, middle, high] : [main]
    for (const key of from) settled[key]!.current = { value: deal.figures[key].value, source: chosen, date: today }
    updateDeal(deal.id, (d) => from.reduce((next, key) => setFigure(next, key, next.figures[key].value, chosen, today), d))
  }
  const comesFrom = (key: FigureKey) => {
    const f = deal.figures[key]
    return f.value === null ? undefined : `${SOURCE_NAMES[f.source]}, ${day(f.date)}`
  }
  return (
    <>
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
      <p className="fine">The high figure is shown for reference. It never decides anything.</p>
      {!inOrder(deal, low, middle, high) && (
        <p className="warn" role="alert">
          These are out of order. Low should be the smallest and high the largest.
        </p>
      )}
    </>
  )
}

/** Who a loan's terms come from. Unverified terms can never lead to a Go. */
export function LoanSource({ deal, loan }: { deal: Deal; loan: LoanId }) {
  const terms = deal.loans[loan]
  /** The deal before I typed another lender's name, to go back to if I was only fixing the name. */
  const [before, setBefore] = useState<Deal | null>(null)
  const opened = useRef(terms.lender)
  const rename = (lender: string) => {
    const change = (d: Deal): Deal => ({ ...d, loans: { ...d.loans, [loan]: { ...d.loans[loan], lender } } })
    if (before === null && opened.current.trim() !== '' && lender.trim() !== opened.current.trim()) {
      setBefore(deal)
      updateDeal(deal.id, (d) => changeLender(d, loan, lender, todayIso()))
    } else updateDeal(deal.id, change)
  }
  const sameLender = () => {
    if (!before) return
    updateDeal(deal.id, (d) => ({
      ...d,
      lenderPermission: before.lenderPermission,
      checks: before.checks,
      // Terms I have changed since then are still not this lender's quote.
      loans: {
        ...d.loans,
        [loan]: { ...(d.figures === before.figures ? before.loans[loan] : d.loans[loan]), lender: d.loans[loan].lender },
      },
    }))
    opened.current = terms.lender
    setBefore(null)
  }
  return (
    <>
      <Chips<TermStatus>
        label="Are these the lender's real terms?"
        options={[
          { id: 'quoted', name: SOURCE_NAMES.quoted },
          { id: 'published', name: SOURCE_NAMES.published },
          { id: 'unverified', name: SOURCE_NAMES.unverified },
        ]}
        value={terms.status}
        onChange={(status) =>
          updateDeal(deal.id, (d) => ({
            ...d,
            loans: { ...d.loans, [loan]: { ...d.loans[loan], status, date: todayIso() } },
          }))
        }
      />
      <label className="field-text">
        Lender name <span className="tag">optional</span>
        <input value={terms.lender} maxLength={80} autoComplete="off" onChange={(e) => rename(e.target.value)} />
      </label>
      {before && (
        <div className="warn" role="status">
          <p>A new lender has not quoted or approved anything yet, so those answers start over.</p>
          <button type="button" className="quiet" onClick={sameLender}>
            It is the same lender, I only fixed the name
          </button>
        </div>
      )}
      {terms.status !== 'unverified' && <p className="fine">Checked {day(terms.date)}.</p>}
    </>
  )
}
