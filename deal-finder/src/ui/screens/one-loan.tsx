'use client'

import { useMemo, useState } from 'react'
import { DELAY_MONTHS, STRESS, assess, type CompleteAssessment, type LimitName } from '@/engine'
import { applyWhatIf, assessDeal, openFacts, toDraftInputs, type Deal, type WhatIf } from '@/data/deal'
import type { Settings } from '@/data/settings'
import { updateDeal } from '@/data/store'
import { money, percent, todayIso } from '@/format'
import { FAILURES, LIMITS } from '../copy'
import { Explainable, Figure } from '../explain'
import { MergeDiagram } from '../merge'
import { Button, IconButton, Slider, VerdictBadge } from '../parts'
import { go } from '../router'
import { PriceCeilings, missingSentence, verdictSentence } from '../verdict'

export function OneLoanScreen({ deal, settings }: { deal: Deal; settings: Settings }) {
  const saved = assessDeal(deal, settings)
  const back = () => go({ screen: 'deal', id: deal.id })
  if (saved.status === 'incomplete')
    return (
      <main className="screen">
        <TopBar title="One loan" onBack={back} />
        <p className="lead">{missingSentence(saved)}</p>
        <Button onClick={back}>Fill in what is missing</Button>
      </main>
    )
  const { price, renovation, rent, refiRate } = saved.inputs
  // Starts again from the saved numbers whenever they change.
  return <Sliders key={[price, renovation, rent, refiRate].join()} deal={deal} settings={settings} saved={saved} onBack={back} />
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
  const start: WhatIf = {
    price: saved.inputs.price,
    renovation: saved.inputs.renovation,
    rent: saved.inputs.rent,
    refiRate: saved.inputs.refiRate,
  }
  const [now, setNow] = useState(start)
  const move = (key: keyof WhatIf) => (value: number) => setNow({ ...now, [key]: value })
  const changed = (Object.keys(start) as (keyof WhatIf)[]).some((k) => now[k] !== start[k])

  const a = useMemo(
    () =>
      assess({
        inputs: { ...toDraftInputs(deal, settings), ...now },
        limits: settings.limits,
        permission: deal.lenderPermission,
        open: openFacts(deal),
      }),
    [deal, settings, now],
  )
  if (a.status === 'incomplete') return null
  const r = a.expected
  const fixPrice = a.fix && a.fix.price < now.price && !a.fix.changesPlan ? a.fix.price : null

  return (
    <Explainable assessment={a} deal={deal} settings={settings}>
      <main className="screen">
        <TopBar title={deal.address} onBack={onBack} demo={deal.isDemo} />

        <section className={`verdict-card verdict-card-${a.verdict}`} aria-live="polite">
          <VerdictBadge verdict={a.verdict} big />
          <p>{verdictSentence(a)}</p>
          <PriceCeilings a={a} />
          {fixPrice !== null && (
            <button type="button" className="quiet" onClick={() => move('price')(fixPrice)}>
              Try {money(fixPrice)}
            </button>
          )}
        </section>

        <MergeDiagram assessment={a} />

        <section className={`result ${r.leftOver >= 0 ? 'result-good' : 'result-bad'}`}>
          <Figure of="leftOver">
            <strong>{money(Math.abs(r.leftOver))}</strong> {r.leftOver >= 0 ? 'left over' : 'short'}
          </Figure>
          <Figure of="monthlyProfit">
            <strong>{money(r.monthlyProfit)}</strong> profit a month
          </Figure>
        </section>

        <section className="sliders" aria-label="Try other numbers">
          <h2>Try other numbers</h2>
          <Slider label="Price" value={now.price} shown={money(now.price)} min={0} max={ceil(start.price * 1.3, 5_000)} step={500} onChange={(v) => move('price')(Math.max(500, v))} />
          <Slider label="Renovation" value={now.renovation} shown={money(now.renovation)} min={0} max={ceil(Math.max(start.renovation * 2, 40_000), 5_000)} step={500} onChange={move('renovation')} />
          <Slider label="Rent" value={now.rent} shown={`${money(now.rent)} a month`} min={floor(start.rent * 0.5, 100)} max={ceil(start.rent * 1.5, 100)} step={25} onChange={move('rent')} />
          <Slider label="Refinance rate" value={now.refiRate} shown={percent(now.refiRate)} min={0.03} max={0.13} step={0.00125} onChange={(v) => move('refiRate')(Number(v.toFixed(5)))} />
          {changed && (
            <div className="keep">
              <Button onClick={() => updateDeal(deal.id, (d) => applyWhatIf(d, now, todayIso()))}>Keep these numbers</Button>
              <button type="button" className="quiet" onClick={() => setNow(start)}>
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
              <small>{id === r.bindingLimit ? `This one decides. ${LIMITS[id].why}` : LIMITS[id].why}</small>
            </span>
            <Figure of={of}>{money(Math.max(0, value))}</Figure>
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
  const ok = stress.shortfall <= reserve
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
            <strong>{money(stress.shortfall)} short</strong>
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
          <span>Loan the rent would support</span>
          <b>{money(stress.result.newLoan)}</b>
        </li>
        <li>
          <span>Everything to pay back</span>
          <b>{money(stress.result.totalToPayBack)}</b>
        </li>
        <li>
          <span>
            Extra cash from you
            <small>If neither lender raises its loan to cover the overrun. Do not count on it.</small>
          </span>
          <b>{money(stress.extraFromMe)}</b>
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
          <b>{money(delay.payments)}</b>
        </li>
        <li>
          <span>
            Fee to extend the first loan
            {delay.extensionFee === null && <small>Ask the lender. It is not in the total below.</small>}
          </span>
          <b>{delay.extensionFee === null ? 'Not known' : money(delay.extensionFee)}</b>
        </li>
        <li className="is-deciding">
          <span>
            You would pay
            <small>No loan covers these months.</small>
          </span>
          <b>{money(delay.total)}</b>
        </li>
      </ul>
      <h3>Refused, so you sell</h3>
      <ul className="facts">
        <li>
          <span>Sale price after selling costs</span>
          <b>{money(sale.price - sale.sellingCosts)}</b>
        </li>
        <li>
          <span>After paying off both loans</span>
          <b>{money(sale.afterPayoff)}</b>
        </li>
        <li className="is-deciding">
          <span>
            {sale.profit >= 0 ? 'You would come out ahead by' : 'You would lose'}
            {sale.bringToClosing > 0 && <small>You would bring {money(sale.bringToClosing)} to the closing table.</small>}
          </span>
          <b>{money(Math.abs(sale.profit))}</b>
        </li>
      </ul>
    </section>
  )
}

export function FailureList({ a }: { a: CompleteAssessment }) {
  if (a.failures.length === 0) return null
  return (
    <ul className="reasons">
      {a.failures.map((f) => (
        <li key={f}>{FAILURES[f]}</li>
      ))}
    </ul>
  )
}
