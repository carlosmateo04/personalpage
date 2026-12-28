'use client'

import { useEffect, useState, type ReactNode } from 'react'
import type { Area } from '@/data/deal'
import { WORK, type Settings, type Work } from '@/data/settings'
import { updateSettings, useApp } from '@/data/store'
import { money } from '@/format'
import { Marble } from '../art'
import { AREA_NAMES, WORK_NAMES } from '../copy'
import { Flow, type Question } from '../flow'
import { Button, NumberField } from '../parts'
import { leaveTo, useRoute } from '../router'

const COSTS: { costs: Record<Work, number>; note: string }[] = [
  { costs: { light: 30, medium: 60, full: 125 }, note: "The going rate, or I'm not sure" },
  { costs: { light: 25, medium: 50, full: 95 }, note: 'A bit less than most people pay' },
  { costs: { light: 20, medium: 40, full: 70 }, note: 'I have my own crew' },
]
const costsLine = (c: Record<Work, number>) => `$${c.light}, $${c.medium} and $${c.full}`

/** What to look for, one tap a question. Asked at the start, and again whenever I want to change it. */
export function WishesScreen() {
  const { settings } = useApp()
  const { wishes, limits, setupDone } = settings
  const [answered, setAnswered] = useState<string[]>([])
  const route = useRoute()
  // Before the first answers the address can still name a screen from another time, in this tab or another.
  const astray = !setupDone && route.screen !== 'today'
  useEffect(() => {
    if (astray) leaveTo({ screen: 'today' })
  }, [astray])
  if (astray) return null

  const tap = <T,>(
    id: string,
    title: string,
    options: Option<T>[],
    now: T,
    change: (s: Settings, value: T) => Settings,
    more: { hint?: string; art?: ReactNode; other?: string } = {},
  ): Question => ({
    id,
    title,
    hint: more.hint,
    ready: true,
    body: (next) => (
      <>
        {more.art}
        <Taps
          options={options}
          // Nothing looks chosen until I have chosen it.
          now={setupDone || answered.includes(id) ? now : null}
          other={more.other}
          onPick={(value) => {
            updateSettings((s) => change(s, value))
            setAnswered((a) => [...a, id])
            next()
          }}
        />
      </>
    ),
  })
  const amounts = (...list: number[]): Option<number>[] => list.map((value) => ({ value, name: money(value) }))
  const wish = (change: Partial<Settings['wishes']>) => (s: Settings) => ({ ...s, wishes: { ...s.wishes, ...change } })
  const limit = (key: keyof Settings['limits']) => (s: Settings, value: number) => ({ ...s, limits: { ...s.limits, [key]: value } })

  return (
    <Flow
      onExit={setupDone ? () => leaveTo(null) : undefined}
      onDone={() => {
        updateSettings((s) => ({ ...s, setupDone: true }))
        leaveTo({ screen: 'today' })
      }}
      questions={[
        tap(
          'where',
          'Where do you want to buy?',
          [
            { value: 'baltimore_city', name: AREA_NAMES.baltimore_city },
            { value: 'baltimore_county', name: AREA_NAMES.baltimore_county },
            { value: 'both', name: 'Both' },
          ],
          wishes.areas.length > 1 ? 'both' : wishes.areas[0]!,
          (s, value) => wish({ areas: value === 'both' ? ['baltimore_city', 'baltimore_county'] : [value as Area] })(s),
          {
            hint: 'Eight quick taps, then I look for houses for you every morning.',
            art: (
              <div className="setup-art">
                <Marble size={130} />
              </div>
            ),
          },
        ),
        tap('price', 'What is the highest price to look at?', amounts(50_000, 100_000, 150_000, 250_000), wishes.topPrice, (s, topPrice) => wish({ topPrice })(s), {
          hint: 'The price before any renovation.',
          other: 'Highest price',
        }),
        tap(
          'work',
          'How much work would you take on?',
          WORK.map((value) => ({ value, name: WORK_NAMES[value].most, note: WORK_NAMES[value].what })),
          wishes.mostWork,
          (s, mostWork) => wish({ mostWork })(s),
        ),
        tap(
          'costs',
          'What do renovations cost you?',
          COSTS.map(({ costs, note }) => ({ value: costs, name: costsLine(costs), note })),
          COSTS.find(({ costs }) => costsLine(costs) === costsLine(wishes.workCosts))?.costs ?? null,
          (s, workCosts) => (workCosts ? wish({ workCosts })(s) : s),
          { hint: 'A square foot, for light, medium and full work. You can set your own numbers later under Me.' },
        ),
        tap('cash', 'How much of your own cash could you put in one house?', amounts(0, 10_000, 25_000, 50_000), limits.totalFromMe, limit('totalFromMe'), {
          hint: 'You get it back at the refinance, or the house is not recommended.',
          other: 'Most of my own cash',
        }),
        tap('monthly', 'What could you pay each month from your salary?', amounts(0, 250, 500, 1_000), limits.monthlyFromMe, limit('monthlyFromMe'), {
          hint: 'Only until the refinance. After that the rent has to pay for everything.',
          other: 'Most a month',
        }),
        tap('reserve', 'If a project goes badly, how large a shortfall could you cover?', amounts(0, 10_000, 25_000, 50_000), limits.stressReserve, limit('stressReserve'), {
          hint: 'Every house is tested against bad luck. At $0 almost none will pass.',
          other: 'Shortfall I could cover',
        }),
        tap('profit', 'What monthly profit makes it worth your time?', amounts(100, 150, 250, 400), settings.minMonthlyProfit, (s, minMonthlyProfit) => ({ ...s, minMonthlyProfit }), {
          hint: 'After every cost, reserve and loan payment.',
          other: 'Smallest monthly profit',
        }),
      ]}
    />
  )
}

interface Option<T> {
  value: T
  name: string
  note?: string
}

/** Answers to tap. The one I gave before is marked, and tapping it again is fine too. */
function Taps<T>({ options, now, other, onPick }: { options: Option<T>[]; now: T | null; other?: string | undefined; onPick: (value: T) => void }) {
  const mine = now !== null && !options.some((o) => o.value === now)
  const [typing, setTyping] = useState(other !== undefined && mine)
  const [typed, setTyped] = useState<number | null>(typeof now === 'number' ? now : null)
  return (
    <div className="taps">
      {options.map((o) => (
        <button key={o.name} type="button" className="tap" aria-pressed={now === o.value} onClick={() => onPick(o.value)}>
          <strong>{o.name}</strong>
          {o.note && <span>{o.note}</span>}
        </button>
      ))}
      {other && !typing && (
        <button type="button" className="quiet" onClick={() => setTyping(true)}>
          Another amount
        </button>
      )}
      {other && typing && (
        <>
          <NumberField label={other} unit="money" max={9_999_999} big value={typed} onChange={setTyped} />
          {/* Only questions about money have another amount. */}
          <Button disabled={typed === null} onClick={() => onPick(typed as T)}>
            Use this amount
          </Button>
        </>
      )}
    </div>
  )
}
