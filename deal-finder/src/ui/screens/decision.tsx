'use client'

import { useState } from 'react'
import { CHECKS } from '@/data/checks'
import { assessDeal, setFigure, type Deal, type Decision } from '@/data/deal'
import type { Settings } from '@/data/settings'
import { updateDeal } from '@/data/store'
import { day, money, todayIso } from '@/format'
import { Icon, Marble, type Mood } from '../art'
import { CHECK_TEXT, VERDICTS } from '../copy'
import { Explainable, Figure } from '../explain'
import { Button, Confetti, VerdictBadge } from '../parts'
import { go } from '../router'
import { PriceCeilings, missingSentence, verdictSentence } from '../verdict'
import { FailureList, TopBar } from './one-loan'

const MOODS: Record<string, Mood> = { go: 'cheer', negotiate: 'thinking', check_first: 'thinking', pass: 'stop' }

export function DecisionScreen({ deal, settings }: { deal: Deal; settings: Settings }) {
  const a = assessDeal(deal, settings)
  const [justLeft, setJustLeft] = useState(false)
  const back = () => go({ screen: 'deal', id: deal.id })
  const decide = (choice: Decision['choice'] | null) => {
    setJustLeft(choice === 'walk_away')
    updateDeal(deal.id, (d) => ({
      ...d,
      decision: choice && { choice, verdict: a.status === 'complete' ? a.verdict : 'incomplete', date: todayIso() },
    }))
  }
  const forPeople = CHECKS.filter((c) => c.when === 'before_closing' && deal.checks[c.id].status !== 'clear')

  if (deal.decision?.choice === 'walk_away')
    return (
      <main className="screen decision">
        <TopBar title="Decision" onBack={back} demo={deal.isDemo} />
        {justLeft && <Confetti />}
        <Marble size={180} mood="cheer" />
        <h2>You walked away</h2>
        <p>Saying no to a house that does not work is the skill that keeps your money safe. Decided {day(deal.decision.date)}.</p>
        <Button onClick={() => go({ screen: 'deals' })}>Back to your houses</Button>
        <button type="button" className="quiet" onClick={() => decide(null)}>
          Look at it again
        </button>
      </main>
    )

  if (a.status === 'incomplete')
    return (
      <main className="screen decision">
        <TopBar title="Decision" onBack={back} demo={deal.isDemo} />
        <Marble size={150} mood="thinking" />
        <h2>Not enough to decide yet</h2>
        <p>{missingSentence(a)}</p>
        <Button onClick={back}>Fill in what is missing</Button>
        <button type="button" className="quiet" onClick={() => decide('walk_away')}>
          Walk away
        </button>
      </main>
    )

  const { fix, expected } = a
  const useFix = () =>
    updateDeal(deal.id, (d) => ({
      ...(d.figures.price.value === fix!.price ? d : setFigure(d, 'price', fix!.price, 'my_offer', todayIso())),
      secondHoldsReserve: fix!.secondHoldsReserve,
    }))

  return (
    <Explainable assessment={a} deal={deal} settings={settings}>
      <main className="screen decision">
        <TopBar title="Decision" onBack={back} demo={deal.isDemo} />
        <Marble size={150} mood={MOODS[a.verdict]} />
        <VerdictBadge verdict={a.verdict} big />
        <h2>{verdictSentence(a)}</h2>
        {a.verdict !== 'go' && a.verdict !== 'check_first' && <FailureList a={a} />}

        <ul className="facts">
          <li>
            <span>Pays off both loans</span>
            <b className={expected.leftOver >= 0 ? 'yes' : 'no'}>
              <Icon name={expected.leftOver >= 0 ? 'check' : 'stop'} size={16} />
              {expected.leftOver >= 0 ? 'Yes' : 'No'}
            </b>
          </li>
          <li>
            <span>{expected.leftOver >= 0 ? 'Left over' : 'Short'}</span>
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
            <b>{money(a.stress.shortfall)}</b>
          </li>
        </ul>

        <PriceCeilings a={a} />

        {a.verdict === 'negotiate' && fix && (
          <Button icon="tag" onClick={useFix}>
            {fix.price < a.inputs.price ? `Plan with ${money(fix.price)}` : 'Change the plan this way'}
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
              <p>The title search, inspection and lender approvals are done.</p>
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
