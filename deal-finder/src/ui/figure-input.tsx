'use client'

import { useRef, type ReactNode } from 'react'
import type { DecisionBasis } from '@/engine'
import { inOrder, setFigure, typeFigure, type Deal, type FigureKey, type LoanId, type SourceId, type TermStatus } from '@/data/deal'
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
}) {
  const f = deal.figures[figure]
  const settled = useRef(f)
  const unit = unitOf(figure)
  return (
    <>
      <NumberField
        label={FIGURE_NAMES[figure]}
        value={f.value}
        unit={unit}
        max={MOST_FOR[figure] ?? MOST[unit]}
        onChange={(value) => updateDeal(deal.id, (d) => typeFigure(d, figure, value, todayIso(), settled.current))}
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
            settled.current = { value: f.value, source, date: todayIso() }
            updateDeal(deal.id, (d) => setFigure(d, figure, d.figures[figure].value, source, todayIso()))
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
  const basis = deal[basisKey]
  const main = basis === 'low' ? low : middle
  const other = basis === 'low' ? middle : low
  return (
    <>
      <FigureInput
        key={main}
        deal={deal}
        figure={main}
        big
        sources={sources}
        between={
          <Chips<DecisionBasis>
            label="Decide with"
            options={[
              { id: 'middle', name: 'Middle figure' },
              { id: 'low', name: 'Low figure, safer' },
            ]}
            value={basis}
            onChange={(b) => updateDeal(deal.id, (d) => ({ ...d, [basisKey]: b }))}
          />
        }
      />
      <div className="rows">
        <FigureInput key={other} deal={deal} figure={other} optional />
        <FigureInput deal={deal} figure={high} optional />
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
  const save = (change: Partial<typeof terms>) =>
    updateDeal(deal.id, (d) => ({
      ...d,
      loans: { ...d.loans, [loan]: { ...d.loans[loan], ...change } },
    }))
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
        onChange={(status) => save({ status, date: todayIso() })}
      />
      <label className="field-text">
        Lender name <span className="tag">optional</span>
        <input value={terms.lender} maxLength={80} autoComplete="off" onChange={(e) => save({ lender: e.target.value })} />
      </label>
      {terms.status !== 'unverified' && <p className="fine">Checked {day(terms.date)}.</p>}
    </>
  )
}
