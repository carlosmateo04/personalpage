'use client'

import { useState } from 'react'
import { HUD_SHARES, TENANT_UTILITIES } from '@/engine'
import { bedroomsOf, testHouse, type Pick } from '@/data/recommend'
import { TURNED_DOWN, WORK, type Settings, type Work } from '@/data/settings'
import { addDeal, newId, turnDown, useApp } from '@/data/store'
import type { FoundHouse, Hunt } from '@/finder/hunt'
import { day, money, moneyUnder, percent, todayIso } from '@/format'
import { Marble } from '../art'
import { AREA_NAMES, TURN_DOWN, WORK_CLUES, WORK_NAMES, pickLine } from '../copy'
import { Button, Chips, Sheet, VerdictBadge } from '../parts'
import { go, leaveTo } from '../router'
import { TopBar } from './one-loan'

/** One house the app found: what to pay, what the repairs may cost, and where every number comes from. */
export function FoundScreen({ id }: { id: string }) {
  const { hunt, hunting, settings, deals } = useApp()
  const [work, setWork] = useState<Work | undefined>()
  const [refusing, setRefusing] = useState(false)
  const house = hunt?.houses.find((h) => h.id === id)
  const saved = deals.find((d) => d.foundId === id)
  const today = todayIso()

  if (!hunt || !house)
    return hunting === 'looking' ? (
      <main className="screen empty" role="status">
        <Marble size={150} mood="thinking" />
        <h1>Looking for this house…</h1>
      </main>
    ) : (
      <main className="screen empty">
        <Marble size={150} mood="thinking" />
        <h1>This house is no longer for sale</h1>
        <p>It was not on any list the last time I looked.</p>
        <Button onClick={() => go({ screen: 'today' })}>See today's houses</Button>
      </main>
    )

  const pick = testHouse(house, hunt, settings, today, work)
  const keep = () => {
    if (!pick) return
    const deal = { ...pick.deal, id: newId() }
    addDeal(deal)
    leaveTo({ screen: 'deal', id: deal.id })
  }
  return (
    <main className="screen">
      <TopBar title={house.address} onBack={() => leaveTo(null)} demo={false} />
      <p className="lead found-where">
        {[house.neighborhood, AREA_NAMES[house.area], house.zip].filter(Boolean).join(', ')}
      </p>
      {pick ? <Answer pick={pick} asked={work !== undefined} onWork={setWork} /> : <p className="warn">Too little is known about this house to run the numbers.</p>}
      <SeeIt house={house} />
      {saved ? (
        <Button onClick={() => go({ screen: 'deal', id: saved.id })}>Open my plan for this house</Button>
      ) : (
        <div className="two">
          {pick && <Button onClick={keep}>Save this house</Button>}
          <Button kind="plain" onClick={() => setRefusing(true)}>
            Not for me
          </Button>
        </div>
      )}
      {pick && <Because pick={pick} hunt={hunt} settings={settings} />}
      {house.priceKind === 'city_set' && <CityRules />}

      {refusing && (
        <Sheet title="Why not?" onClose={() => setRefusing(false)}>
          <p>I will not show it again. If the price is the reason, it comes back when the price falls.</p>
          <div className="taps">
            {TURNED_DOWN.map((reason) => (
              <button
                key={reason}
                type="button"
                className="tap"
                onClick={() => {
                  setRefusing(false)
                  turnDown(house, reason, today)
                  leaveTo({ screen: 'today' })
                }}
              >
                <strong>{TURN_DOWN[reason]}</strong>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </main>
  )
}

function Answer({ pick, asked, onWork }: { pick: Pick; asked: boolean; onWork: (work: Work) => void }) {
  const { a, work, because, mostToPay, mostForRepairs, house } = pick
  const { line, beside } = pickLine(pick)
  const atAsking = a.verdict === 'negotiate' && <small>at the asking price</small>
  return (
    <>
      <section className={`verdict-card verdict-card-${a.verdict}`}>
        <VerdictBadge verdict={a.verdict} big />
        <h2>{line}</h2>
        <p>{beside}</p>
        <ul className="ceilings">
          <li>
            <span>
              Most to pay
              <small>with {WORK_NAMES[work].name.toLowerCase()} work for {money(a.inputs.renovation)}</small>
            </span>
            <b>{mostToPay === null ? 'No price' : moneyUnder(mostToPay)}</b>
          </li>
          <li>
            <span>
              Most the repairs can cost
              <small>at {money(a.inputs.price)}</small>
            </span>
            <b>{mostForRepairs === null ? 'Nothing' : moneyUnder(mostForRepairs)}</b>
          </li>
          {a.verdict !== 'pass' && (
            <>
              <li>
                <span>My cash needed{atAsking}</span>
                <b>{money(a.expected.myCash)}</b>
              </li>
              <li>
                <span>Profit a month{atAsking}</span>
                <b>{money(a.expected.monthlyProfit)}</b>
              </li>
            </>
          )}
        </ul>
      </section>
      <section className="panel">
        <Chips
          label="How much work does it need?"
          options={WORK.map((id) => ({ id, name: WORK_NAMES[id].name }))}
          value={work}
          onChange={onWork}
        />
        <p>
          {WORK_NAMES[work].what}. {asked ? 'I ran the numbers again with your answer.' : `${WORK_CLUES[because]} Look at it below, then tap what you see.`}
        </p>
        {house.sqftFrom === 'block' && <p>Its size is not recorded. I used the middle size of the houses on its block.</p>}
      </section>
    </>
  )
}

const inMaps = (h: FoundHouse) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${h.address}, ${h.area === 'baltimore_city' ? 'Baltimore, ' : ''}MD ${h.zip}`)}`
const inStreetView = (h: FoundHouse) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${h.lat}%2C${h.lon}`
const inSearch = (h: FoundHouse) => `https://www.google.com/search?q=${encodeURIComponent(`"${h.address}" MD ${h.zip} for sale`)}`

function SeeIt({ house }: { house: FoundHouse }) {
  return (
    <nav className="see-it" aria-label="See this house">
      {(
        [
          ['See the street', inStreetView(house)],
          ['Map', inMaps(house)],
          ['Find the listing', inSearch(house)],
        ] as const
      ).map(([name, href]) => (
        <a key={name} href={href} target="_blank" rel="noreferrer">
          {name}
        </a>
      ))}
    </nav>
  )
}

/** Every number with its source, so I can disagree with any of them. */
function Because({ pick, hunt, settings }: { pick: Pick; hunt: Hunt; settings: Settings }) {
  const { house, a, work, deal } = pick
  const value = house.value!
  const accuracy = hunt.accuracy[house.area]
  const beds = bedroomsOf(house)!
  const perSqft = settings.wishes.workCosts[work]
  const facts: [name: string, shown: string, from: string][] = [
    [
      'Worth once renovated',
      money(a.inputs.arv),
      `The low figure from ${value.sales.length} renovated houses sold within ${miles(value.withinMiles)} in the last ${value.withinMonths} months. The middle is ${money(value.middle)}.`,
    ],
    [
      'Rent a month',
      money(a.inputs.rent),
      `${percent(HUD_SHARES.middle)} of HUD's rent for ${beds} bedrooms in ${house.zip}, less ${money(TENANT_UTILITIES[Math.min(beds, 4)]!)} for utilities the tenant pays.${house.beds === null ? ' The bedrooms are my guess from the size.' : ''}`,
    ],
    [
      'Repairs',
      money(a.inputs.renovation),
      `${house.sqft!.toLocaleString('en-US')} sq ft at ${money(perSqft)}. Another ${percent(a.inputs.contingencyPct)} is set aside for surprises.`,
    ],
    ['Property tax a month', money(a.inputs.taxesMonthly), 'At the 2026-27 rate on the middle value, because the State assesses it again after the work.'],
    ['Insurance a month', money(a.inputs.insuranceMonthly), 'A planning number. Get a quote before you offer.'],
  ]
  const more: [name: string, shown: string][] = [
    ...(house.vacantSince ? [['Vacant building notice since', day(house.vacantSince)] as [string, string]] : []),
    ...(house.listedOn ? [['On the market since', day(house.listedOn)] as [string, string]] : []),
    ...house.priceBefore.map((p): [string, string] => [`Price on ${day(p.since)}`, money(p.price)]),
    ...(house.beds ? [['Bedrooms', String(house.beds)] as [string, string]] : []),
    ...(house.baths ? [['Bathrooms', String(house.baths)] as [string, string]] : []),
    ...(house.yearBuilt ? [['Built', String(house.yearBuilt)] as [string, string]] : []),
    ...(house.assessed ? [['State assessment now', money(house.assessed)] as [string, string]] : []),
    ...(house.lastSale ? [[`Last sold ${day(house.lastSale.date)}`, money(house.lastSale.price)] as [string, string]] : []),
  ]
  return (
    <section className="panel">
      <h2>Where the numbers come from</h2>
      <ul className="facts">
        {facts.map(([name, shown, from]) => (
          <li key={name}>
            <span>
              {name}
              <small>{from}</small>
            </span>
            <b>{shown}</b>
          </li>
        ))}
      </ul>
      <details className="group">
        <summary>The {value.sales.length} renovated houses I compared</summary>
        <ul className="facts">
          {value.sales.map((s) => (
            <li key={s.id}>
              <span>
                {s.address}
                <small>
                  Sold {day(s.date)}, {s.miles} miles away, {s.sqft.toLocaleString('en-US')} sq ft
                </small>
              </span>
              <b>{money(s.price)}</b>
            </li>
          ))}
        </ul>
        {accuracy && (
          <p className="fine">
            Tested on {accuracy.tested} renovated houses that sold in {AREA_NAMES[house.area]} lately, this way of valuing was typically{' '}
            {percent(Number(accuracy.typicalMiss.toFixed(2)))} off. {percent(Number(accuracy.lowHeld.toFixed(2)))} sold for at least the low figure.
          </p>
        )}
      </details>
      {more.length > 0 && (
        <details className="group">
          <summary>More about this house</summary>
          <ul className="facts">
            {more.map(([name, shown]) => (
              <li key={name}>
                <span>{name}</span>
                <b>{shown}</b>
              </li>
            ))}
          </ul>
        </details>
      )}
      {deal.figures.otherMonthly.value === null && <p className="fine">Ground rent is not known yet. Ask before you offer.</p>}
    </section>
  )
}

const miles = (n: number) => ({ 0.25: 'a quarter mile', 0.5: 'half a mile', 0.75: 'three quarters of a mile' })[n] ?? `${n} mile`

function CityRules() {
  return (
    <section className="panel">
      <h2>Buying from the City</h2>
      <p>
        $3,000 is what the City's program sheet of March 2024 sets for developers in this area. Confirm it still holds: 410-396-4111.
      </p>
      <ul className="reasons">
        <li>You show at least $90,000 in assets or financing for each house.</li>
        <li>You renovate it and get the occupancy permit within 12 months of closing.</li>
        <li>You apply, and the City decides. It checks for liens, judgments and open vacant building notices on what you own.</li>
      </ul>
      <p>
        <a href="https://static.foxbusiness.com/foxbusiness.com/content/uploads/2024/03/FIXED-PRICING-PROGRAM.pdf" target="_blank" rel="noreferrer">
          Read the City's sheet
        </a>
      </p>
    </section>
  )
}
