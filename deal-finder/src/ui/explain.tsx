'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'
import { explain, type CompleteAssessment, type ExplainedKey, type PlanInputs, type PlanResult, type Term } from '@/engine'
import { figureOrigin, toDraftInputs, type Deal, type FigureKey } from '@/data/deal'
import type { Settings } from '@/data/settings'
import { day, money, number, percent } from '@/format'
import { Icon } from './art'
import { CONFIDENCE_NAMES, EXPLAINED_NAMES, FIGURE_NAMES, INPUT_NAMES, SOURCE_NAMES, termName } from './copy'
import { IconButton, Sheet } from './parts'

/** Other numbers than the plan's own, such as the stress test, with a note on each changed input. */
export interface Scenario {
  name: string
  inputs: PlanInputs
  result: PlanResult
  changed: Partial<Record<keyof PlanInputs, string>>
}

interface Opened {
  figure: ExplainedKey
  scenario?: Scenario
}

const Open = createContext<(opened: Opened) => void>(() => {})

/** Lets any calculated figure inside it be opened to show its steps, sources and dates. */
export function Explainable({
  assessment,
  deal,
  settings,
  children,
}: {
  assessment: CompleteAssessment
  deal: Deal
  settings: Settings
  children: ReactNode
}) {
  const [trail, setTrail] = useState<Opened[]>([])
  const top = trail.at(-1)
  const before = trail.at(-2)
  return (
    <Open.Provider value={(opened) => setTrail([opened])}>
      {children}
      {top && (
        <Sheet title={EXPLAINED_NAMES[top.figure].name} onClose={() => setTrail([])}>
          {before && (
            <div className="sheet-back">
              <IconButton name="back" label="Back" onClick={() => setTrail(trail.slice(0, -1))} />
              <span>{EXPLAINED_NAMES[before.figure].name}</span>
            </div>
          )}
          {top.scenario && <p className="scenario">{top.scenario.name}</p>}
          <Steps
            {...top}
            inputs={(top.scenario ?? assessment).inputs}
            result={top.scenario?.result ?? assessment.expected}
            deal={deal}
            settings={settings}
            onOpen={(figure) => setTrail([...trail, { figure, scenario: top.scenario }])}
          />
        </Sheet>
      )}
    </Open.Provider>
  )
}

/** A calculated number. Tap it to see how it was worked out. */
export function Figure({ of, under, children }: { of: ExplainedKey; under?: Scenario; children: ReactNode }) {
  const open = useContext(Open)
  return (
    <button type="button" className="figure" onClick={() => open({ figure: of, scenario: under })}>
      {children}
      <span className="sr-only">, see how this is worked out</span>
    </button>
  )
}

const SIGNS: Record<Term['op'], string> = { '+': '+', '-': '−', '×': '×', '÷': '÷', min: 'or, if less,', max: 'but' }
const show = (t: Pick<Term, 'as' | 'value'>) =>
  t.as === 'money' ? money(t.value) : t.as === 'percent' ? percent(t.value) : number(t.value)

function Steps({
  figure,
  scenario,
  inputs,
  result,
  deal,
  settings,
  onOpen,
}: Opened & {
  inputs: PlanInputs
  result: PlanResult
  deal: Deal
  settings: Settings
  onOpen: (key: ExplainedKey) => void
}) {
  const { value, terms, leftOut } = explain(figure, inputs, result)
  // A floor is only worth showing when it is what decided the result.
  const visible = terms.filter((t) => (t.op === 'max' ? t.value === value : !(t.op === '+' && t.value === 0)))
  const used = [...new Set(visible.flatMap((t) => t.inputs ?? []))]
  return (
    <>
      <p className="sheet-means">{EXPLAINED_NAMES[figure].means}</p>
      <ol className="terms">
        {visible.map((t, i) => (
          <li key={i}>
            <span className="term-sign">{i === 0 ? '' : SIGNS[t.op]}</span>
            <span className="term-name">
              {t.result ? (
                <button type="button" className="term-link" onClick={() => onOpen(t.result!)}>
                  {termName(t.label)}
                </button>
              ) : (
                termName(t.label)
              )}
              {t.pct !== undefined && <small>{percent(t.pct)}</small>}
            </span>
            <span className="term-value">{show(t)}</span>
          </li>
        ))}
        {leftOut.map((key) => (
          <li key={key}>
            <span className="term-sign" />
            <span className="term-name">{INPUT_NAMES[key]}</span>
            <span className="shaky">Not known, left out</span>
          </li>
        ))}
        <li className="term-total">
          <span className="term-sign">=</span>
          <span className="term-name">{EXPLAINED_NAMES[figure].name}</span>
          <span className="term-value">
            {value === null ? 'None' : figure === 'coverage' ? number(Number(value.toFixed(2))) : money(value)}
          </span>
        </li>
      </ol>
      {used.length > 0 && (
        <>
          <h3>Where these numbers come from</h3>
          <ul className="origins">
            {used.flatMap((key) => originRows(key, inputs[key], deal, settings, scenario))}
          </ul>
        </>
      )}
    </>
  )
}

function figuresBehind(key: keyof PlanInputs, deal: Deal): FigureKey[] {
  switch (key) {
    case 'arv':
      return [deal.arvBasis === 'low' ? 'arvLow' : 'arvMiddle']
    case 'rent':
      return [deal.rentBasis === 'low' ? 'rentLow' : 'rentMiddle']
    case 'monthsToRefinance':
      return ['monthsRenovation', 'monthsLicensing', 'monthsTenant', 'monthsWaiting']
    case 'minMonthlyProfit':
    case 'secondKind':
    case 'secondHoldsReserve':
      return []
    default:
      return [key]
  }
}

function originRows(
  key: keyof PlanInputs,
  now: PlanInputs[keyof PlanInputs],
  deal: Deal,
  settings: Settings,
  scenario?: Scenario,
): ReactNode[] {
  const saved = toDraftInputs(deal, settings)[key]
  if (key === 'minMonthlyProfit')
    return [<Row key={key} name={INPUT_NAMES[key]} value={money(settings.minMonthlyProfit)} from="My settings" />]
  if (typeof now === 'number' && now !== saved)
    return [<Row key={key} name={INPUT_NAMES[key]} value={print(key, now)} from={scenario?.changed[key] ?? 'What-if slider, not saved'} shaky />]
  return figuresBehind(key, deal).map((f) => {
    const origin = figureOrigin(deal, f)
    const value = deal.figures[f].value
    return (
      <Row
        key={f}
        name={key === 'monthsToRefinance' ? FIGURE_NAMES[f] : INPUT_NAMES[key]}
        value={value === null ? 'Not known' : print(key, value)}
        from={origin.lender ? `${SOURCE_NAMES[origin.source]}, ${origin.lender}` : SOURCE_NAMES[origin.source]}
        on={origin.date}
        trust={CONFIDENCE_NAMES[origin.confidence]}
        shaky={origin.confidence === 'unconfirmed' || origin.confidence === 'default'}
      />
    )
  })
}

function print(key: keyof PlanInputs, value: number): string {
  if (/Pct|Rate|Ltv/.test(key)) return percent(value)
  if (key === 'monthsToRefinance') return `${number(value)} mo`
  if (key === 'refiYears') return `${number(value)} yr`
  if (key === 'refiMinCoverage') return `$${value.toFixed(2)}`
  return money(value)
}

function Row(p: { name: string; value: string; from: string; on?: string; trust?: string; shaky?: boolean }) {
  return (
    <li>
      <span>
        <strong>{p.name}</strong>
        <small>
          {p.from}
          {p.on && `, ${day(p.on)}`}
        </small>
      </span>
      <span>
        <strong>{p.value}</strong>
        {p.trust && (
          <small className={p.shaky ? 'shaky' : 'sure'}>
            <Icon name={p.shaky ? 'search' : 'check'} size={13} />
            {p.trust}
          </small>
        )}
      </span>
    </li>
  )
}
