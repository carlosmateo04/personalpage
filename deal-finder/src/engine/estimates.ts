import type { Range } from './helpers'

/**
 * Estimates for a house nobody has looked at yet: what it is worth renovated, what it rents for and
 * what it costs to renovate and own. Each one is a starting point that a real quote replaces.
 */

export type EstimateArea = 'baltimore_city' | 'baltimore_county'

// --- Value once renovated ------------------------------------------------------------------

interface Place {
  id: string
  lat: number
  lon: number
  sqft: number
  /** A rowhouse, shared walls on one or both sides. */
  attached: boolean
}

export interface RenovatedSale extends Place {
  address: string
  price: number
  date: string
}

export interface NearbySale {
  id: string
  address: string
  price: number
  date: string
  sqft: number
  miles: number
}

export interface ValueEstimate extends Range {
  low: number
  middle: number
  high: number
  withinMiles: number
  withinMonths: number
  sales: NearbySale[]
}

const DAY = 86_400_000
const DAYS_PER_MONTH = 30.4
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY

const FLIP = { fewestDays: 60, mostMonths: 30, leastBefore: 5_000, leastGain: 50_000, leastTimes: 1.4 }
const PERMIT_DAYS = 900

/**
 * Whether a sale price is that of a renovated house: bought cheap and resold for much more within months,
 * or sold after the City gave a permit to rehab it as a vacant building.
 */
export function isRenovatedSale(sale: {
  price: number
  date: string
  before: { price: number; date: string } | null
  permits: string[]
}): boolean {
  if (sale.permits.some((p) => daysBetween(p, sale.date) > -60 && daysBetween(p, sale.date) < PERMIT_DAYS)) return true
  if (!sale.before || sale.before.price < FLIP.leastBefore) return false
  const held = daysBetween(sale.before.date, sale.date)
  return (
    held > FLIP.fewestDays &&
    held < FLIP.mostMonths * DAYS_PER_MONTH &&
    sale.price - sale.before.price >= FLIP.leastGain &&
    sale.price / sale.before.price >= FLIP.leastTimes
  )
}

/** Miles between two places in greater Baltimore. Flat ground is exact enough within a few miles. */
export function milesBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  return Math.hypot((a.lat - b.lat) * 69.05, (a.lon - b.lon) * 53.4)
}

/** Each search is wider than the one before it. The first one with enough sales is used. */
const SEARCHES = [
  { miles: 0.25, months: 12 },
  { miles: 0.5, months: 12 },
  { miles: 0.75, months: 18 },
  { miles: 1, months: 18 },
]
const ENOUGH = 4
const FEWEST = 3
const MOST = 6

/** The value at a share of the way through a sorted list, between two entries when it falls there. */
function quantile(sorted: number[], share: number): number {
  const at = Math.min(Math.max(share * (sorted.length + 1), 1), sorted.length) - 1
  const below = sorted[Math.floor(at)]!
  const above = sorted[Math.ceil(at)]!
  return below + (above - below) * (at - Math.floor(at))
}

/**
 * What a house would sell for once renovated, from renovated houses of the same kind and a similar size
 * that sold nearby. Tested on 1,034 renovated houses that sold in 2026: the middle figure was typically
 * 8% to 10% off, and three out of four sold for at least the low one.
 */
export function valueFromSales(house: Place, sales: RenovatedSale[], today: string): ValueEstimate | null {
  const alike = sales.flatMap((s) => {
    const size = s.sqft / house.sqft
    const days = daysBetween(s.date, today)
    if (s.id === house.id || s.attached !== house.attached || size < 0.75 || size > 1.33 || days <= 0) return []
    const miles = milesBetween(s, house)
    return miles > 1 ? [] : [{ s, size, days, miles }]
  })
  let found: typeof alike = []
  let search = SEARCHES[0]!
  for (search of SEARCHES) {
    found = alike.filter((c) => c.miles <= search.miles && c.days < search.months * DAYS_PER_MONTH)
    if (found.length >= ENOUGH) break
  }
  if (found.length < FEWEST) return null
  const unlike = (c: (typeof alike)[number]) => c.miles + Math.abs(1 - c.size) * 0.8 + c.days / 730
  const best = found.sort((a, b) => unlike(a) - unlike(b)).slice(0, MOST)
  // Larger houses sell for more, but for less per square foot.
  const prices = best.map(({ s }) => s.price * Math.sqrt(house.sqft / s.sqft)).sort((a, b) => a - b)
  const [low, middle, high] = [0.25, 0.5, 0.75].map((share) => Math.round(quantile(prices, share)))
  return {
    low: low!,
    middle: middle!,
    high: high!,
    withinMiles: search.miles,
    withinMonths: search.months,
    sales: best.map(({ s, miles }) => ({
      id: s.id,
      address: s.address,
      price: s.price,
      date: s.date,
      sqft: s.sqft,
      miles: Number(miles.toFixed(2)),
    })),
  }
}

// --- Rent ---------------------------------------------------------------------------------------

/** What a tenant pays for gas, power and water by number of bedrooms. A planning figure, not a schedule. */
export const TENANT_UTILITIES = [100, 150, 200, 250, 300] as const
export const HUD_SHARES = { low: 0.8, middle: 0.9, high: 1 } as const

/**
 * HUD's fair market rent for a ZIP code counts utilities, and is above what weaker blocks rent for.
 * Decisions use 90% of it, less utilities. In 21213 that gives about the going rent for 3 bedrooms.
 */
export function rentFromHud(fairMarketRent: number, bedrooms: number): { low: number; middle: number; high: number } {
  const utilities = TENANT_UTILITIES[Math.min(bedrooms, 4)]!
  const less = (share: number) => Math.max(0, Math.round(fairMarketRent * share - utilities))
  return { low: less(HUD_SHARES.low), middle: less(HUD_SHARES.middle), high: less(HUD_SHARES.high) }
}

export function bedroomsFromSize(sqft: number): number {
  return sqft < 950 ? 2 : sqft < 1_700 ? 3 : 4
}

// --- Owning and renovating ---------------------------------------------------------------------------

/** Dollars a year per $100 of assessed value, 2026-27: City or County, plus the State's 0.112. */
export const TAX_RATES: Record<EstimateArea, number> = { baltimore_city: 2.248 + 0.112, baltimore_county: 1.1 + 0.112 }

export function monthlyTax(assessedValue: number, area: EstimateArea): number {
  return ((assessedValue / 100) * TAX_RATES[area]) / 12
}

export function renovationCost(sqft: number, perSqft: number): number {
  return Math.round((sqft * perSqft) / 500) * 500
}
