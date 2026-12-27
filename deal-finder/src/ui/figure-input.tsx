'use client'

import type { DecisionBasis } from '@/engine'
import { setFigure, type Deal, type FigureKey, type LoanId, type SourceId, type TermStatus } from '@/data/deal'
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
}: {
  deal: Deal
  figure: FigureKey
  /** Where this number can come from. The first tap on a source also stamps today's date. */
  sources?: SourceId[]
  big?: boolean
  hint?: string
  optional?: boolean
}) {
  const f = deal.figures[figure]
  const unit = unitOf(figure)
  const save = (value: number | null) =>
    updateDeal(deal.id, (d) => {
      const before = d.figures[figure]
      // A default stops being one once I type over it. Until I say where it is from, it is my guess.
      const source = before.source === 'default' || before.source === 'what_if' ? 'guess' : before.source
      return value === before.value ? d : setFigure(d, figure, value, source, todayIso())
    })
  return (
    <>
      <NumberField
        label={FIGURE_NAMES[figure]}
        value={f.value}
        unit={unit}
        max={MOST_FOR[figure] ?? MOST[unit]}
        onChange={save}
        big={big}
        hint={hint}
        optional={optional}
      />
      {sources && (
        <Chips
          label="Where is this number from?"
          options={sources.map((id) => ({ id, name: SOURCE_NAMES[id] }))}
          value={f.value !== null && sources.includes(f.source) ? f.source : null}
          onChange={(source) => updateDeal(deal.id, (d) => setFigure(d, figure, d.figures[figure].value, source, todayIso()))}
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
  const values = [low, middle, high].map((k) => deal.figures[k].value).filter((v) => v !== null)
  const outOfOrder = values.some((v, i) => i > 0 && v < values[i - 1]!)
  return (
    <>
      <FigureInput deal={deal} figure={main} big />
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
        value={sources.includes(deal.figures[main].source) ? deal.figures[main].source : null}
        onChange={(source) => updateDeal(deal.id, (d) => setFigure(d, main, d.figures[main].value, source, todayIso()))}
      />
      <div className="rows">
        <FigureInput deal={deal} figure={other} optional />
        <FigureInput deal={deal} figure={high} optional />
      </div>
      <p className="fine">The high figure is shown for reference. It never decides anything.</p>
      {outOfOrder && (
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
      loans: { ...d.loans, [loan]: { ...d.loans[loan], ...change, date: todayIso() } },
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
        onChange={(status) => save({ status })}
      />
      <label className="field-text">
        Lender name <span className="tag">optional</span>
        <input value={terms.lender} maxLength={80} autoComplete="off" onChange={(e) => save({ lender: e.target.value })} />
      </label>
      {terms.status !== 'unverified' && <p className="fine">Checked {day(terms.date)}.</p>}
    </>
  )
}
