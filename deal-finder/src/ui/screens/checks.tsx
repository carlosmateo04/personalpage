'use client'

import { CHECKS, type CheckId, type CheckStatus } from '@/data/checks'
import { inOrder, openFacts, ownAssumptions, type Assumption, type Deal, type FactId, type StepId } from '@/data/deal'
import type { Settings } from '@/data/settings'
import { updateDeal } from '@/data/store'
import { day, number, percent, todayIso } from '@/format'
import { Icon, Marble } from '../art'
import { CHECK_STATUS_NAMES, CHECK_TEXT, FACTS, FIGURE_NAMES } from '../copy'
import { Button, Chips, Confetti } from '../parts'
import { go, toHash } from '../router'
import { TopBar } from './one-loan'

export function ChecksScreen({ deal, settings }: { deal: Deal; settings: Settings }) {
  const own = ownAssumptions(deal, settings)
  const open = openFacts(deal)
  const facts = open.filter((f): f is Exclude<FactId, `check:${string}` | `problem:${string}`> => !f.includes(':'))
  const askLender = deal.secondKind !== 'none' && deal.lenderPermission !== 'yes'
  const left = open.length + (askLender ? 1 : 0)
  const forClosing = CHECKS.filter((c) => c.when === 'before_closing' && deal.checks[c.id].status !== 'clear').length
  const done = left === 0 && forClosing === 0
  return (
    <main className="screen">
      <TopBar title="Checks" onBack={() => go({ screen: 'deal', id: deal.id })} demo={deal.isDemo} />
      <section className="checks-head">
        <Marble size={96} mood={left === 0 ? 'cheer' : 'thinking'} />
        <div>
          <h2>{done ? 'Every check is clear' : left === 0 ? 'Ready for an offer' : `${left} still open`}</h2>
          <p>
            {done
              ? 'Nice work. You asked the hard questions first.'
              : left === 0
                ? `${forClosing} more to finish before you close.`
                : 'A house reaches Go only when all of these are clear.'}
          </p>
        </div>
        {done && <Confetti />}
      </section>

      {(facts.length > 0 || askLender) && (
        <section className="panel">
          <h2>Numbers to confirm</h2>
          <ul className="todo">
            {askLender && (
              <li>
                <a
                  href={toHash({
                    screen: 'step',
                    id: deal.id,
                    step: 'funding',
                    question: deal.lenderPermission === 'no' ? 'second' : 'permission',
                  })}
                >
                  <span>
                    <strong>{deal.lenderPermission === 'no' ? 'The first lender said no' : 'Ask the first lender'}</strong>
                    <small>
                      {deal.lenderPermission === 'no'
                        ? 'Pick another source for the down payment'
                        : 'Does it allow the second loan?'}
                    </small>
                  </span>
                  <Icon name="next" />
                </a>
              </li>
            )}
            {facts.map((f) => {
              const { name, at } = FACTS[f]
              const jumbled =
                (f === 'value' && !inOrder(deal, 'arvLow', 'arvMiddle', 'arvHigh')) ||
                (f === 'rent' && !inOrder(deal, 'rentLow', 'rentMiddle', 'rentHigh'))
              const next = jumbled ? 'Put the low, middle and high figure in order' : FACTS[f].next
              return (
                <li key={f}>
                  <a href={toHash(at === 'photos' ? { screen: 'deal', id: deal.id, part: 'photos' } : { screen: 'step', id: deal.id, ...at })}>
                    <span>
                      <strong>{name}</strong>
                      <small>{next}</small>
                    </span>
                    <Icon name="next" />
                  </a>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {own.length > 0 && (
        <section className="panel">
          <h2>Planning numbers you chose</h2>
          <p>Nobody can confirm these in advance, so they do not hold back a Go. Make sure you believe them.</p>
          <ul className="todo">
            {own.map(({ figure, value, usual }) => (
              <li key={figure}>
                <a href={toHash({ screen: 'step', id: deal.id, ...ASKED_AT[figure] })}>
                  <span>
                    <strong>
                      {FIGURE_NAMES[figure]}: {amount(figure, value)}
                    </strong>
                    {usual !== null && usual !== value && <small>You normally start from {amount(figure, usual)}</small>}
                  </span>
                  <Icon name="next" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="section-title">Before you make an offer</h2>
        {CHECKS.filter((c) => c.when === 'before_offer').map((c) => (
          <CheckCard key={c.id} deal={deal} id={c.id} />
        ))}
      </section>

      <section>
        <h2 className="section-title">Before you close</h2>
        <p className="lead">People must finish these. An unfinished one does not hold back an offer, but a problem does. Nothing is ready to close without them.</p>
        {CHECKS.filter((c) => c.when === 'before_closing').map((c) => (
          <CheckCard key={c.id} deal={deal} id={c.id} />
        ))}
      </section>

      <Button onClick={() => go({ screen: 'step', id: deal.id, step: 'decision' })}>Go to the decision</Button>
    </main>
  )
}

const RENTING = { step: 'rent', question: 'shares' } as const
const TIME = { step: 'repairs', question: 'time' } as const
const ASKED_AT: Record<Assumption, { step: StepId; question: string }> = {
  vacancyPct: RENTING,
  maintenancePct: RENTING,
  reservesPct: RENTING,
  managementPct: RENTING,
  contingencyPct: { step: 'repairs', question: 'contingency' },
  closingCostPct: { step: 'funding', question: 'first' },
  monthsRenovation: TIME,
  monthsLicensing: TIME,
  monthsTenant: TIME,
}
const amount = (figure: Assumption, value: number) => (figure.startsWith('months') ? number(value) : percent(value))

const STATUSES: CheckStatus[] = ['clear', 'problem', 'needs_person', 'not_checked']

function CheckCard({ deal, id }: { deal: Deal; id: CheckId }) {
  const result = deal.checks[id]
  const save = (change: Partial<typeof result>) =>
    updateDeal(deal.id, (d) => ({ ...d, checks: { ...d.checks, [id]: { ...d.checks[id], ...change, date: todayIso() } } }))
  return (
    <details className={`check check-${result.status}`}>
      <summary>
        <span className="check-mark">
          <Icon name={result.status === 'clear' ? 'check' : result.status === 'problem' ? 'stop' : result.status === 'needs_person' ? 'person' : 'search'} size={18} />
        </span>
        <span>
          <strong>{CHECK_TEXT[id].name}</strong>
          <small>{CHECK_STATUS_NAMES[result.status]}</small>
        </span>
      </summary>
      <div className="check-body">
        <p>{CHECK_TEXT[id].ask}</p>
        <Chips
          label="What did you find?"
          options={STATUSES.map((s) => ({ id: s, name: CHECK_STATUS_NAMES[s] }))}
          value={result.status}
          onChange={(status) => save({ status })}
        />
        <label className="field-text">
          Notes <span className="tag">optional</span>
          <textarea rows={2} maxLength={600} value={result.note} onChange={(e) => save({ note: e.target.value })} />
        </label>
        {result.status !== 'not_checked' && <p className="fine">Updated {day(result.date)}.</p>}
      </div>
    </details>
  )
}
