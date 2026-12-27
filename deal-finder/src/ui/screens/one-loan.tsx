'use client'

import { useMemo, useRef, useState } from 'react'
import { DELAY_MONTHS, STRESS, exceeds, type CompleteAssessment, type LimitName } from '@/engine'
import { applyWhatIf, assessDeal, type Deal, type WhatIf } from '@/data/deal'
import type { Settings } from '@/data/settings'
import { updateDeal } from '@/data/store'
import { money, percent, todayIso } from '@/format'
import { EXPLAINED_NAMES, LIMITS, RESERVE_COSTS_TOO_MUCH, failureText, leftOverName, limitWhy, newLoanName } from '../copy'
import { Explainable, Figure } from '../explain'
import { MergeDiagram } from '../merge'
import { Button, Chips, IconButton, Slider, VerdictBadge } from '../parts'
import { go } from '../router'
import { PriceCeilings, missingSentence, stressScenario, verdictSentence } from '../verdict'

export function OneLoanScreen({ deal, settings }: { deal: Deal; settings: Settings }) {
  const saved = assessDeal(deal, settings)
  const back = () => go({ screen: 'deal', id: deal.id })
  if (saved.status === 'incomplete')
    return (
      <main className="screen">
        <TopBar title={deal.address} onBack={back} demo={deal.isDemo} />
        <p className="lead">{missingSentence(saved)}</p>
        <Button onClick={back}>Fill in what is missing</Button>
      </main>
    )
  return <Sliders deal={deal} settings={settings} saved={saved} onBack={back} />
}

function Sliders({
  deal,
  settings,
  saved,
  onBack,
}: {
  deal: Deal
  settings: Settings
  saved: CompleteAssessment
  onBack: () => void
}) {
  const { price, renovation, rent, refiRate, secondKind, secondHoldsReserve } = saved.inputs
  const start: WhatIf = { price, renovation, rent, refiRate, secondKind, secondHoldsReserve }
  const [moves, setMoves] = useState<Partial<WhatIf>>({})
  const now = { ...start, ...moves }
  const move =
    <K extends keyof WhatIf>(key: K) =>
    (value: WhatIf[K]) =>
      setMoves({ ...moves, [key]: value })
  const changed = (Object.keys(start) as (keyof WhatIf)[]).some((k) => now[k] !== start[k])
  const heading = useRef<HTMLHeadingElement>(null)
  const verdict = useRef<HTMLElement>(null)
  /** The buttons that were just pressed disappear, so the focus needs a new place. */
  const settle = () => {
    setMoves({})
    heading.current?.focus({ preventScroll: true })
  }

  // Judged as if these numbers were saved, so an invented rent never borrows the trust of a signed lease.
  const a = useMemo(() => assessDeal(applyWhatIf(deal, moves, todayIso()), settings), [deal, settings, moves])
  if (a.status === 'incomplete') return null
  const r = a.expected
  const { fix } = a

  return (
    <Explainable assessment={a} deal={deal} settings={settings}>
      <main className="screen">
        <TopBar title={deal.address} onBack={onBack} demo={deal.isDemo} />

        <section ref={verdict} tabIndex={-1} className={`verdict-card verdict-card-${a.verdict}`} aria-live="polite">
          <VerdictBadge verdict={a.verdict} big />
          <p>{verdictSentence(a)}</p>
          <PriceCeilings a={a} />
          {fix && (
            <button
              type="button"
              className="quiet"
              onClick={() => {
                setMoves({ ...moves, price: fix.price, secondKind: fix.secondKind, secondHoldsReserve: fix.secondHoldsReserve })
                verdict.current?.focus({ preventScroll: true })
              }}
            >
              {fix.price < now.price ? `Try ${money(fix.price)}` : 'Try the plan that way'}
            </button>
          )}
        </section>

        <MergeDiagram assessment={a} />

        <section className={`result verdict-card-${a.verdict} ${r.leftOver >= 0 ? '' : 'is-short'}`}>
          <VerdictBadge verdict={a.verdict} />
          <div className="trio">
            <Figure of="leftOver">
              <strong>{money(Math.abs(r.leftOver))}</strong> {leftOverName(r)}
            </Figure>
            <Figure of="monthlyProfit">
              <strong>{money(r.monthlyProfit)}</strong> profit a month
            </Figure>
            <Figure of="myCash">
              <strong>{money(r.myCash)}</strong> my cash needed
            </Figure>
          </div>
        </section>

        <section className="sliders" aria-label="Try other numbers">
          <h2 ref={heading} tabIndex={-1}>
            Try other numbers
          </h2>
          <Slider label="Price" value={now.price} shown={money(now.price)} min={0} max={ceil(start.price * 1.3, 5_000)} step={500} onChange={(v) => move('price')(Math.max(500, v))} />
          <Slider label="Renovation" value={now.renovation} shown={money(now.renovation)} min={0} max={ceil(Math.max(start.renovation * 2, 40_000), 5_000)} step={500} onChange={move('renovation')} />
          <Slider label="Rent" value={now.rent} shown={`${money(now.rent)} a month`} min={floor(start.rent * 0.5, 100)} max={ceil(start.rent * 1.5, 100)} step={25} onChange={move('rent')} />
          <Slider label="Refinance rate" value={now.refiRate} shown={percent(now.refiRate)} min={0.03} max={0.13} step={0.00125} onChange={(v) => move('refiRate')(Number(v.toFixed(5)))} />
          <Chips
            label="The down payment loan covers"
            options={[
              { id: 'gap', name: 'Down payment and costs' },
              { id: 'reserve', name: 'Monthly payments too' },
              { id: 'none', name: 'No such loan' },
            ]}
            value={now.secondKind === 'none' ? 'none' : now.secondHoldsReserve ? 'reserve' : 'gap'}
            onChange={(covers) =>
              setMoves({
                ...moves,
                secondKind: covers === 'none' ? 'none' : start.secondKind === 'none' ? 'gap' : start.secondKind,
                secondHoldsReserve: covers === 'reserve',
              })
            }
          />
          {r.reserveCannotBeBorrowed && now.secondHoldsReserve && <p className="fine">{RESERVE_COSTS_TOO_MUCH}</p>}
          {changed && (
            <div className="keep">
              <Button
                onClick={() => {
                  updateDeal(deal.id, (d) => applyWhatIf(d, moves, todayIso()))
                  settle()
                }}
              >
                Keep these numbers
              </Button>
              <button type="button" className="quiet" onClick={settle}>
                Put them back
              </button>
            </div>
          )}
        </section>

        <LimitsCard a={a} />
        <StressCard a={a} reserve={settings.limits.stressReserve} />
        <PlanBCard a={a} />

        {!changed && <Button onClick={() => go({ screen: 'step', id: deal.id, step: 'checks' })}>Go to the checks</Button>}
      </main>
    </Explainable>
  )
}

const ceil = (n: number, to: number) => Math.ceil(n / to) * to
const floor = (n: number, to: number) => Math.floor(n / to) * to

export function TopBar({ title, onBack, demo }: { title: string; onBack: () => void; demo?: boolean }) {
  return (
    <header className="topbar">
      <IconButton name="back" label="Back" onClick={onBack} />
      <h1>{title}</h1>
      {demo && <span className="demo">Demo</span>}
    </header>
  )
}

function LimitsCard({ a }: { a: CompleteAssessment }) {
  const r = a.expected
  const rows: [LimitName, number, 'valueLimit' | 'coverageLimit' | 'cashFlowLimit'][] = [
    ['value', r.valueLimit, 'valueLimit'],
    ['coverage', r.coverageLimit, 'coverageLimit'],
    ['cashFlow', r.cashFlowLimit, 'cashFlowLimit'],
  ]
  return (
    <section className="panel">
      <h2>Why the loan stops at {money(r.newLoan)}</h2>
      <p>The bank and your own rules set three limits. The smallest one decides.</p>
      <ul className="facts">
        {rows.map(([id, value, of]) => (
          <li key={id} className={id === r.bindingLimit ? 'is-deciding' : ''}>
            <span>
              {LIMITS[id].name}
              <small>{id === r.bindingLimit && 'This one decides. '}{limitWhy(id, value)}</small>
            </span>
            <Figure of={of}>{money(value)}</Figure>
          </li>
        ))}
      </ul>
      {r.valueLimit > r.newLoan && r.profitAtValueLimit < 0 && (
        <p className="warn">
          Borrowing the full {money(r.valueLimit)} would lose{' '}
          <Figure of="profitAtValueLimit">{money(-r.profitAtValueLimit)}</Figure> every month.
        </p>
      )}
    </section>
  )
}

function StressCard({ a, reserve }: { a: CompleteAssessment; reserve: number }) {
  const { stress } = a
  const ok = !exceeds(stress.shortfall, reserve)
  const under = stressScenario(a)
  return (
    <section className="panel">
      <h2>If things go wrong</h2>
      <p>
        Renovation {percent(STRESS.renovationOver)} over, {percent(STRESS.timeOver)} longer, rent and value{' '}
        {percent(STRESS.rentDown)} lower, and the refinance rate 1 point higher, all at once.
      </p>
      <p className={`stress ${ok ? 'is-ok' : 'is-bad'}`}>
        {stress.shortfall === 0 ? (
          <strong>It still pays everything back.</strong>
        ) : (
          <>
            <Figure of="leftOver" under={under}>
              <strong>{money(stress.shortfall)} short</strong>
            </Figure>
            <span>
              {ok
                ? `Within the ${money(reserve)} you said you could cover.`
                : `You said you could cover ${money(reserve)}.`}
            </span>
          </>
        )}
      </p>
      <ul className="facts">
        <li>
          <span>{newLoanName(stress.result)}</span>
          <Figure of="newLoan" under={under}>
            {money(stress.result.newLoan)}
          </Figure>
        </li>
        <li>
          <span>Everything to pay back</span>
          <Figure of="totalToPayBack" under={under}>
            {money(stress.result.totalToPayBack)}
          </Figure>
        </li>
        <li>
          <span>
            Extra cash from you
            <small>Lenders rarely raise a loan after closing, so plan for this amount.</small>
          </span>
          <Figure of="stressExtraCash">{money(stress.extraFromMe)}</Figure>
        </li>
      </ul>
    </section>
  )
}

function PlanBCard({ a }: { a: CompleteAssessment }) {
  const { delay, sale } = a
  return (
    <section className="panel">
      <h2>If the refinance is late or refused</h2>
      <h3>{DELAY_MONTHS} months late</h3>
      <ul className="facts">
        <li>
          <span>
            {DELAY_MONTHS} more monthly payments
            <small>With no rent coming in.</small>
          </span>
          <Figure of="delayPayments">{money(delay.payments)}</Figure>
        </li>
        <li>
          <span>
            Fee to extend the first loan
            {delay.extensionFee === null && <small>Ask the lender. It is not in the total below.</small>}
          </span>
          {delay.extensionFee === null ? <b>Not known</b> : <Figure of="extensionFee">{money(delay.extensionFee)}</Figure>}
        </li>
        <li className="is-deciding">
          <span>
            You would pay
            <small>No loan covers these months.</small>
          </span>
          <Figure of="delayTotal">{money(delay.total)}</Figure>
        </li>
      </ul>
      <h3>Refused, so you sell</h3>
      <ul className="facts">
        <li>
          <span>{EXPLAINED_NAMES.saleAfterCosts.name}</span>
          <Figure of="saleAfterCosts">{money(sale.price - sale.sellingCosts)}</Figure>
        </li>
        <li>
          <span>{EXPLAINED_NAMES.saleAfterPayoff.name}</span>
          <Figure of="saleAfterPayoff">{money(sale.afterPayoff)}</Figure>
        </li>
        <li className="is-deciding">
          <span>
            {sale.profit >= 0 ? 'You would come out ahead by' : 'You would lose'}
            {sale.bringToClosing > 0 && <small>You would bring {money(sale.bringToClosing)} to the closing table.</small>}
          </span>
          <Figure of="saleProfit">{money(Math.abs(sale.profit))}</Figure>
        </li>
      </ul>
    </section>
  )
}

export function FailureList({ a }: { a: CompleteAssessment }) {
  // When the lender's no is the whole verdict, it is already the headline above this list.
  const reasons = a.verdict === 'pass' ? a.failures.filter((f) => f !== 'lender_forbids_second') : a.failures
  if (reasons.length === 0) return null
  return (
    <ul className="reasons">
      {reasons.map((f) => (
        <li key={f}>{failureText(f, a)}</li>
      ))}
    </ul>
  )
}
