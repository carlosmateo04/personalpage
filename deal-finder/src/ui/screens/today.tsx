'use client'

import { useMemo } from 'react'
import type { Hunt, SourceReport } from '@/finder/hunt'
import { recommend, type LeftOut, type Pick } from '@/data/recommend'
import { findHouses, useApp } from '@/data/store'
import { money, percent, todayIso, when } from '@/format'
import { Icon, Marble, Rowhouse } from '../art'
import { AREA_NAMES, FINDER_SOURCES, LEFT_OUT, paysOffName, pickLine } from '../copy'
import { Button, VerdictBadge } from '../parts'
import { toHash } from '../router'

const HOUR = 3_600_000

/** The houses that fit what I asked for, best first. When none works it says so and shows what came closest. */
export function TodayScreen() {
  const { hunt, hunting, settings, deals } = useApp()
  const today = todayIso()
  const list = useMemo(() => hunt && recommend(hunt, settings, deals, today), [hunt, settings, deals, today])

  if (!hunt || !list)
    return hunting === 'looking' ? (
      <main className="screen empty" role="status">
        <Marble size={170} mood="thinking" />
        <h1>Looking for houses…</h1>
      </main>
    ) : (
      <main className="screen empty">
        <Marble size={170} mood="stop" />
        <h1>The houses could not be loaded</h1>
        <p>Check your connection, then try again. Your saved houses are still here.</p>
        <Button onClick={() => void findHouses()}>Try again</Button>
      </main>
    )

  const { good, goodInAll, close, tested } = list
  const old = Date.now() - Date.parse(hunt.madeAt) > 36 * HOUR
  const noListings = hunt.sources.find((s) => s.id === 'rentcast')?.state === 'off'
  return (
    <main className="screen">
      <header className="home-head">
        <h1>Today</h1>
        <Marble size={84} mood={good.length > 0 ? 'cheer' : 'thinking'} />
      </header>
      {hunting === 'failed' ? (
        <p className="warn">No connection. These houses are from {when(hunt.madeAt)}.</p>
      ) : (
        old && <p className="warn">These houses are from {when(hunt.madeAt)}. The morning search has not run since.</p>
      )}

      {good.length > 0 ? (
        <section className="today-head">
          <h2>{goodInAll === 1 ? '1 house works for you' : `${goodInAll} houses work for you`}</h2>
          <p className="lead">
            {goodInAll > good.length ? `The best ${good.length} of them` : 'Best one first'}, out of {hunt.houses.length} for sale.
          </p>
        </section>
      ) : (
        <section className="today-head">
          <h2>No good deals today</h2>
          <p className="lead">
            {tested > 0
              ? `I ran the numbers on ${tested} ${tested === 1 ? 'house' : 'houses'}. None pays back everything you would borrow${close.length > 0 ? '. These came closest.' : '.'}`
              : `None of the ${hunt.houses.length} houses for sale fits your answers.`}
          </p>
        </section>
      )}

      <ul className="deals">
        {(good.length > 0 ? good : close).map((pick) => (
          <li key={pick.house.id}>
            <PickCard pick={pick} />
          </li>
        ))}
      </ul>

      {noListings && <Missing />}
      <a className="btn btn-plain" href={toHash({ screen: 'wishes' })}>
        Change what I look for
      </a>
      <Looked hunt={hunt} left={list.left} tested={tested} good={goodInAll} />
    </main>
  )
}

function PickCard({ pick }: { pick: Pick }) {
  const { house, a } = pick
  const { line, beside } = pickLine(pick)
  const works = a.verdict !== 'pass'
  return (
    <a className="deal" href={toHash({ screen: 'found', id: house.id })}>
      <div className="deal-body">
        <div className="pick-head">
          <span className="pick-house">
            <Rowhouse step={works ? 'refinance' : 'decision'} done={works} />
          </span>
          <div>
            <h2>{house.address}</h2>
            <p>
              {house.neighborhood || AREA_NAMES[house.area]}, {house.zip}
            </p>
            <VerdictBadge verdict={a.verdict} />
          </div>
        </div>
        <div className={`pick-line verdict-card-${a.verdict}`}>
          <strong>{line}</strong>
          <span>{beside}</span>
        </div>
        {a.verdict === 'negotiate' && <p className="fine">At the asking price:</p>}
        {works ? (
          <dl>
            <div>
              <dt>My cash needed</dt>
              <dd>{money(a.expected.myCash)}</dd>
            </div>
            <div>
              <dt>Profit a month</dt>
              <dd>{money(a.expected.monthlyProfit)}</dd>
            </div>
            <div>
              <dt>{paysOffName(pick.deal.secondKind)}</dt>
              <dd className={a.expected.paysOffLoans ? 'yes' : 'no'}>
                <Icon name={a.expected.paysOffLoans ? 'check' : 'stop'} size={16} />
                {a.expected.paysOffLoans ? 'Yes' : 'No'}
              </dd>
            </div>
          </dl>
        ) : (
          <dl>
            <div>
              <dt>Loan it needs</dt>
              <dd>{money(a.expected.loanNeeded)}</dd>
            </div>
            <div>
              <dt>Loan it can get</dt>
              <dd>{money(a.expected.newLoan)}</dd>
            </div>
          </dl>
        )}
      </div>
    </a>
  )
}

/** Said plainly, because without regular listings the app sees only a small part of what is for sale. */
function Missing() {
  return (
    <section className="panel panel-todo">
      <h2>Most houses are still missing</h2>
      <p>
        Right now I can only see the houses Baltimore City sells itself. Houses for sale by agents and owners come from RentCast, which
        is free for 50 requests a month.
      </p>
      <ol className="steps">
        <li>
          <a href="https://www.rentcast.io/api" target="_blank" rel="noreferrer">
            Make a free RentCast account
          </a>{' '}
          and create an API key.
        </li>
        <li>Tell Claude you have it. It opens a secure form for the key.</li>
      </ol>
      <p>The key never goes into this app.</p>
    </section>
  )
}

function Looked({ hunt, left, tested, good }: { hunt: Hunt; left: Partial<Record<LeftOut, number>>; tested: number; good: number }) {
  const reasons = Object.entries(left) as [LeftOut, number][]
  const failed = hunt.sources.filter((s) => s.state === 'failed')
  return (
    <section className="panel">
      <h2>How I looked</h2>
      {failed.map((s) => (
        <p key={s.id} className="warn">
          {FINDER_SOURCES[s.id].name}: no answer {when(hunt.madeAt)}.{' '}
          {s.lastGood ? `What you see is from ${when(s.lastGood)}.` : 'It has not worked yet.'} {s.problem}
        </p>
      ))}
      <ul className="facts">
        <Row name="Houses for sale I found" value={hunt.houses.length} note={`Searched ${when(hunt.madeAt)}`} />
        <Row name="Tested with the full plan" value={tested} />
        <Row name="Work for you" value={good} />
      </ul>
      {reasons.length > 0 && (
        <details className="group">
          <summary>Why the others were left out</summary>
          <ul className="facts">
            {reasons
              .sort((a, b) => b[1] - a[1])
              .map(([why, count]) => (
                <Row key={why} name={capital(LEFT_OUT[why])} value={count} />
              ))}
          </ul>
        </details>
      )}
      <details className="group">
        <summary>Where it all comes from</summary>
        <ul className="facts">
          {hunt.sources.map((s) => (
            <SourceRow key={s.id} report={s} />
          ))}
        </ul>
        {hunt.rentcast.requests > 0 && (
          <p className="fine">
            RentCast requests this month: {hunt.rentcast.requests}. I stop at {hunt.rentcast.cap}, so it stays free.
          </p>
        )}
      </details>
      <Accuracy hunt={hunt} />
    </section>
  )
}

const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1)

function Row({ name, value, note }: { name: string; value: number; note?: string }) {
  return (
    <li>
      <span>
        {name}
        {note && <small>{note}</small>}
      </span>
      <b>{value.toLocaleString('en-US')}</b>
    </li>
  )
}

function SourceRow({ report }: { report: SourceReport }) {
  const { name, what } = FINDER_SOURCES[report.id]
  return (
    <li>
      <span>
        {name}
        <small>{what}</small>
      </span>
      <b className={report.state === 'ok' ? 'yes' : report.state === 'failed' ? 'no' : ''}>
        {report.state === 'ok' ? report.count.toLocaleString('en-US') : report.state === 'failed' ? 'No answer' : 'Not connected'}
      </b>
    </li>
  )
}

function Accuracy({ hunt }: { hunt: Hunt }) {
  const tests = Object.values(hunt.accuracy)
  if (tests.length === 0) return null
  const count = tests.reduce((sum, t) => sum + t.tested, 0)
  const worst = Math.max(...tests.map((t) => t.typicalMiss))
  return (
    <p className="fine">
      I check my values against houses that really sold after a renovation. On the last {count.toLocaleString('en-US')} of them I was
      typically off by up to {percent(Number(worst.toFixed(2)))}. That is why I count on the low figure.
    </p>
  )
}
