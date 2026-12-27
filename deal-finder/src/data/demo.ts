import { newDeal, setFigure, type Deal, type FigureKey } from './deal'
import { defaultSettings, type Settings } from './settings'

/** The example keeps its own rate, whatever the starting values for new houses become. */
function exampleSettings(): Settings {
  const base = defaultSettings()
  return { ...base, defaults: { ...base.defaults, refiRate: 0.07 } }
}

/** The worked example from the plan. Illustrative figures, always labelled as a demo. */
export function demoDeal(price: 150_000 | 80_000, today: string): Deal {
  const known: [FigureKey, number][] = [
    ['price', price],
    ['arvMiddle', 270_000],
    ['rentMiddle', 2_300],
    ['renovation', 45_000],
    ['taxesMonthly', 270],
    ['insuranceMonthly', 110],
    ['holdingMonthly', 400],
  ]
  let deal = newDeal(
    { id: `demo${price / 1000}`, address: `Example house at $${price / 1000},000`, area: 'baltimore_city' },
    exampleSettings(),
    today,
  )
  for (const [key, value] of known) deal = setFigure(deal, key, value, key === 'price' ? 'asking' : 'guess', today)
  return { ...deal, isDemo: true, secondHoldsReserve: false, reviewed: ['funding', 'refinance'] }
}
