'use client'

import { useEffect, useRef, useState } from 'react'
import { exceeds } from '@/engine'
import { CHECKS } from '@/data/checks'
import { applyWhatIf, assessDeal, ownAssumptions, type Deal, type Decision } from '@/data/deal'
import type { Settings } from '@/data/settings'
import { updateDeal } from '@/data/store'
import { day, money, todayIso } from '@/format'
import { Icon, Marble, type Mood } from '../art'
import { CHECK_TEXT, FIGURE_NAMES, VERDICTS, leftOverName, paysOffName } from '../copy'
import { Explainable, Figure } from '../explain'
import { Button, Confetti, VerdictBadge } from '../parts'
import { go } from '../router'
import { LenderAllows, PriceCeilings, missingSentence, priceLine, stressScenario, verdictSentence } from '../verdict'
import { FailureList, TopBar } from './one-loan'

const MOODS: Record<string, Mood> = { go: 'cheer', negotiate: 'thinking', check_first: 'thinking', pass: 'stop' }

export function DecisionScreen({ deal, settings }: { deal: Deal; settings: Settings }) {
  const a = assessDeal(deal, settings)
  const [justLeft, setJustLeft] = useState(false)
  const back = () => go({ screen: 'deal', id: deal.id })
  const left = deal.decision?.choice === 'walk_away'
  // Deciding or changing the plan swaps what this screen says, so the focus moves to its headline.
  const headline = useRef<HTMLHeadingElement>(null)
  const says = `${deal.decision?.choice} ${a.status === 'complete' && a.verdict}`
  const said = useRef(says)
  useEffect(() => {
    if (said.current === says) return
    said.current = says
    window.scrollTo(0, 0)
    headline.current?.focus({ preventScroll: true })
  }, [says])
  const decide = (choice: Decision['choice'] | null) => {
    setJustLeft(choice === 'walk_away')
    updateDeal(deal.id, (d) => ({
      ...d,
      decision: choice && { choice, verdict: a.status === 'complete' ? a.verdict : 'incomplete', date: todayIso() },
    }))
  }
  const forPeople = CHECKS.filter((c) => c.when === 'before_closing' && deal.checks[c.id].status !== 'clear')

  if (deal.decision && left) {
    const badDeal = deal.decision.verdict === 'pass'
    return (
      <main className="screen decision">
        <TopBar title="Decision" onBack={back} demo={deal.isDemo} />
        {justLeft && badDeal && <Confetti />}
        <Marble size={180} mood={badDeal ? 'cheer' : 'happy'} />
        <h2 ref={headline} tabIndex={-1}>
          You walked away
        </h2>
        <p>
          {badDeal
            ? 'Saying no to a house that does not work is the skill that keeps your money safe.'
            : 'You can always say no. Another house will come.'}{' '}
          Decided {day(deal.decision.date)}.
        </p>
        <Button onClick={() => go({ screen: 'deals' })}>Back to your houses</Button>
        <button type="button" className="quiet" onClick={() => decide(null)}>
          Look at it again
        </button>
      </main>
    )
  }

  if (a.status === 'incomplete')
    return (
      <main className="screen decision">
        <TopBar title="Decision" onBack={back} demo={deal.isDemo} />
        <Marble size={150} mood="thinking" />
        <h2 ref={headline} tabIndex={-1}>
          Not enough to decide yet
        </h2>
        <p>{missingSentence(a)}</p>
        <Button onClick={back}>Fill in what is missing</Button>
        <button type="button" className="quiet" onClick={() => decide('walk_away')}>
          Walk away
        </button>
      </main>
    )

  const { fix, expected, stress } = a
  const refused = a.failures.includes('lender_forbids_second')
  const problems = CHECKS.filter((c) => a.open.includes(`problem:${c.id}`))
  const own = ownAssumptions(deal, settings)
  const badLuckCash = expected.myCash + stress.extraFromMe

  return (
    <Explainable assessment={a} deal={deal} settings={settings}>
      <main className="screen decision">
        <TopBar title="Decision" onBack={back} demo={deal.isDemo} />
        <Marble size={150} mood={MOODS[a.verdict]} />
        <VerdictBadge verdict={a.verdict} big />
        <h2 ref={headline} tabIndex={-1}>
          {verdictSentence(a)}
        </h2>
        <p>{priceLine(deal)}</p>
        {a.verdict !== 'go' && a.verdict !== 'check_first' && <FailureList a={a} />}
        {problems.length > 0 && (
          <ul className="reasons">
            {problems.map((c) => (
              <li key={c.id}>
                {CHECK_TEXT[c.id].name}: {deal.checks[c.id].note || 'problem found, no notes yet'}
              </li>
            ))}
          </ul>
        )}

        <ul className="facts">
          <li>
            <span>{paysOffName(a.inputs.secondKind)}</span>
            <b className={expected.paysOffLoans ? 'yes' : 'no'}>
              <Icon name={expected.paysOffLoans ? 'check' : 'stop'} size={16} />
              {expected.paysOffLoans ? 'Yes' : 'No'}
            </b>
          </li>
          <li>
            <span className="starts">{leftOverName(expected)}</span>
            <Figure of="leftOver">{money(Math.abs(expected.leftOver))}</Figure>
          </li>
          <li>
            <span>My cash needed</span>
            <Figure of="myCash">{money(expected.myCash)}</Figure>
          </li>
          <li>
            <span>Profit a month after refinance</span>
            <Figure of="monthlyProfit">{money(expected.monthlyProfit)}</Figure>
          </li>
          <li>
            <span>Short if things go wrong</span>
            <Figure of="leftOver" under={stressScenario(a)}>
              {money(stress.shortfall)}
            </Figure>
          </li>
          <li>
            <span>
              Extra cash from me if things go wrong and no lender lends more
              <small>
                Lenders rarely raise a loan after closing, so plan for this amount.
                {exceeds(badLuckCash, settings.limits.totalFromMe) &&
                  ` With it, you could have ${money(badLuckCash)} in this house. Your limit is ${money(settings.limits.totalFromMe)}.`}
              </small>
            </span>
            <Figure of="stressExtraCash">{money(stress.extraFromMe)}</Figure>
          </li>
        </ul>
        <LenderAllows deal={deal} />
        {own.length > 0 && a.verdict === 'go' && (
          <p className="warn">
            This rests on planning numbers you chose: {own.map((o) => FIGURE_NAMES[o.figure].split(',')[0]!.toLowerCase()).join(', ')}.
          </p>
        )}

        <PriceCeilings a={a} />

        {a.verdict === 'negotiate' && fix && (
          <Button icon="tag" onClick={() => updateDeal(deal.id, (d) => applyWhatIf(d, fix, todayIso()))}>
            {fix.price < a.inputs.price ? `Plan with ${money(fix.price)}` : 'Change the plan this way'}
          </Button>
        )}
        {refused && (
          <Button kind="plain" onClick={() => go({ screen: 'step', id: deal.id, step: 'funding', question: 'second' })}>
            Find the down payment elsewhere
          </Button>
        )}
        {a.verdict === 'check_first' && (
          <Button icon="search" onClick={() => go({ screen: 'step', id: deal.id, step: 'checks' })}>
            Finish the checks
          </Button>
        )}

        {a.verdict === 'go' && (
          <section className="panel">
            <h2>{forPeople.length === 0 ? 'Ready to close' : 'Not ready to close yet'}</h2>
            {forPeople.length === 0 ? (
              <p>The title search, inspection and lender approvals are done. If the price or a loan changed since, ask the lenders again.</p>
            ) : (
              <>
                <p>You can make an offer. People must still finish:</p>
                <ul className="reasons">
                  {forPeople.map((c) => (
                    <li key={c.id}>{CHECK_TEXT[c.id].name}</li>
                  ))}
                </ul>
              </>
            )}
            {deal.decision?.choice === 'pursue' ? (
              <p className="fine">You decided to go for it on {day(deal.decision.date)}.</p>
            ) : (
              <Button onClick={() => decide('pursue')}>I will pursue this house</Button>
            )}
          </section>
        )}
        {deal.decision?.choice === 'pursue' && a.verdict !== 'go' && (
          <p className="warn">
            You decided to pursue this on {day(deal.decision.date)}, when it was a Go. Now it is {VERDICTS[a.verdict].name}.
          </p>
        )}

        <Button kind="plain" onClick={() => decide('walk_away')}>
          Walk away
        </Button>
        <p className="fine">
          Planning tool only. Confirm loan terms, taxes and legal requirements with lenders, a real estate attorney and a CPA.
        </p>
      </main>
    </Explainable>
  )
}
