import {
  bedroomsFromSize,
  highestPassingPrice,
  highestRenovation,
  monthlyTax,
  renovationCost,
  rentFromHud,
  type CompleteAssessment,
} from '@/engine'
import type { FoundHouse, Hunt } from '@/finder/hunt'
import { assessDeal, changeFunding, newDeal, setFigure, type Deal, type FigureKey, type SourceId } from './deal'
import { WORK, type Settings, type Work } from './settings'

// --- What a house needs, before anyone has seen it -------------------------------------------------

export type WorkClue = 'vacant_notice' | 'city_owned' | 'far_below' | 'below' | 'close_to' | 'no_clue'

/** Listings do not say how much work a house needs. A price far below renovated houses nearby is the best clue. */
export function workFor(house: FoundHouse): { work: Work; because: WorkClue } {
  if (house.vacantSince) return { work: 'full', because: 'vacant_notice' }
  if (house.source === 'city') return { work: 'full', because: 'city_owned' }
  if (!house.price || !house.value) return { work: 'medium', because: 'no_clue' }
  const share = house.price / house.value.middle
  if (share < 0.4) return { work: 'full', because: 'far_below' }
  return share < 0.7 ? { work: 'medium', because: 'below' } : { work: 'light', because: 'close_to' }
}

export function bedroomsOf(house: FoundHouse): number | null {
  return house.beds ?? (house.sqft ? bedroomsFromSize(house.sqft) : null)
}

// --- A found house as a plan -------------------------------------------------------------------------

/** Months of work. The City gives a year for its vacant houses. */
const MONTHS: Record<Work, number> = { light: 2, medium: 4, full: 8 }
/** For a house nobody has looked at yet, as the plan asks for whenever information is missing. */
const UNSEEN_CONTINGENCY = 0.2
/** The top of what a Baltimore manager quotes for a rowhouse, $1,400 a year. */
const INSURANCE_MONTHLY = 117
/** Insurance for a vacant house, power and water while it is renovated. A planning figure. */
const VACANT_MONTHLY = 250

/** Fills in every figure the public records and the listing can give. Whatever they cannot give stays missing. */
export function dealFor(house: FoundHouse, hunt: Hunt, settings: Settings, today: string, work: Work = workFor(house).work): Deal {
  const { id, area, value, sqft, price } = house
  const found = hunt.madeAt.slice(0, 10)
  const beds = bedroomsOf(house)
  const hud = beds === null ? undefined : hunt.rents[house.zip]?.[Math.min(beds, 4)]
  const rent = hud === undefined || beds === null ? null : rentFromHud(hud, beds)
  const figures: [FigureKey, number | null | undefined, SourceId][] = [
    ['price', price, 'asking'],
    ['arvLow', value?.low, 'renovated_sales'],
    ['arvMiddle', value?.middle, 'renovated_sales'],
    ['arvHigh', value?.high, 'renovated_sales'],
    ['rentLow', rent?.low, 'voucher'],
    ['rentMiddle', rent?.middle, 'voucher'],
    ['rentHigh', rent?.high, 'voucher'],
    ['renovation', sqft && renovationCost(sqft, settings.wishes.workCosts[work]), 'default'],
    ['contingencyPct', Math.max(settings.defaults.contingencyPct ?? 0, UNSEEN_CONTINGENCY), 'default'],
    ['monthsRenovation', MONTHS[work], 'default'],
    // The State assesses a renovated house again, so this counts on the tax it will have then.
    ['taxesMonthly', value && monthlyTax(value.middle, area), 'outside_estimate'],
    ['insuranceMonthly', INSURANCE_MONTHLY, 'default'],
    ['holdingMonthly', Math.round(monthlyTax(house.assessed ?? price ?? 0, area)) + VACANT_MONTHLY, 'default'],
  ]
  const blank: Deal = { ...newDeal({ id, address: house.address, area }, settings, today), foundId: id, arvBasis: 'low' }
  return figures.reduce((deal, [key, n, source]) => setFigure(deal, key, n ?? null, source, source === 'default' ? today : found), blank)
}

// --- Choosing --------------------------------------------------------------------------------------------

export interface Pick {
  house: FoundHouse
  work: Work
  because: WorkClue
  deal: Deal
  a: CompleteAssessment
  /** The highest price at which every test passes. `null` when no price is low enough. */
  mostToPay: number | null
  /** The most the repairs can cost at this price. `null` when it is too dear even without repairs. */
  mostForRepairs: number | null
}

/** Why a house was left out before any numbers were run. */
export type LeftOut = 'area' | 'price' | 'work' | 'beds' | 'no_price' | 'no_size' | 'no_value' | 'no_rent' | 'hidden' | 'saved'

export interface Shortlist {
  /** At most five that work, best first. */
  good: Pick[]
  goodInAll: number
  /** Only when nothing is good: the houses that come closest. */
  close: Pick[]
  left: Partial<Record<LeftOut, number>>
  /** How many were put through the whole plan. */
  tested: number
}

export const mostDeals = 5
const MOST_CLOSE = 3

function whyLeftOut(house: FoundHouse, hunt: Hunt, { wishes, hidden }: Settings, saved: Set<string>): LeftOut | null {
  const no = hidden[house.id]
  if (saved.has(house.id)) return 'saved'
  // Only a house that cost too much gets a second look, once it costs less.
  if (no && !(no.reason === 'price' && house.price !== null && no.price !== null && house.price < no.price)) return 'hidden'
  if (!wishes.areas.includes(house.area)) return 'area'
  if (house.price === null) return 'no_price'
  if (house.price > wishes.topPrice) return 'price'
  if (WORK.indexOf(workFor(house).work) > WORK.indexOf(wishes.mostWork)) return 'work'
  const beds = bedroomsOf(house)
  if (beds === null) return 'no_size'
  if (beds < wishes.minBeds) return 'beds'
  if (!house.sqft) return 'no_size'
  if (!house.value) return 'no_value'
  return hunt.rents[house.zip] ? null : 'no_rent'
}

/** Runs the whole plan on one house. `null` when a figure it cannot do without is missing. */
export function testHouse(house: FoundHouse, hunt: Hunt, settings: Settings, today: string, work?: Work): Pick | null {
  const guess = workFor(house)
  const limits = limitsFor(house, settings)
  const assessed = (d: Deal) => assessDeal(d, { ...settings, limits })
  let deal = dealFor(house, hunt, settings, today, work)
  let a = assessed(deal)
  // Nobody has chosen the funding yet, so the plan starts with the arrangement that gets furthest.
  if (a.status === 'complete' && a.fix?.changesPlan) {
    deal = changeFunding(deal, { secondKind: a.fix.secondKind, secondHoldsReserve: a.fix.secondHoldsReserve }, today)
    a = assessed(deal)
  }
  if (a.status === 'incomplete') return null
  return {
    house,
    work: work ?? guess.work,
    because: guess.because,
    deal,
    a,
    mostToPay: highestPassingPrice(a.inputs, limits),
    mostForRepairs: highestRenovation(a.inputs, limits),
  }
}

/** The City does not bargain about the price it set, so there is no lower offer to make. */
const limitsFor = (house: FoundHouse, { limits }: Settings): Settings['limits'] =>
  house.priceKind === 'city_set' ? { ...limits, lowestOfferPct: 1 } : limits

/** How many dollars, off the price or the repairs, a house is away from working. */
function away({ a, mostToPay, mostForRepairs }: Pick): number {
  const gaps = [mostToPay === null ? Infinity : a.inputs.price - mostToPay, mostForRepairs === null ? Infinity : a.inputs.renovation - mostForRepairs]
  return Math.min(...gaps)
}
const byLeftOver = (x: Pick, y: Pick) => y.a.expected.leftOver - x.a.expected.leftOver

export function recommend(hunt: Hunt, settings: Settings, deals: Deal[], today: string): Shortlist {
  const saved = new Set(deals.map((d) => d.foundId))
  const left: Shortlist['left'] = {}
  const picks: Pick[] = []
  for (const house of hunt.houses) {
    const why = whyLeftOut(house, hunt, settings, saved)
    if (why) left[why] = (left[why] ?? 0) + 1
    else picks.push(testHouse(house, hunt, settings, today)!)
  }
  const asIs = picks.filter((p) => p.a.failures.length === 0).sort(byLeftOver)
  // The smaller the discount I need, the better the chance of getting it.
  const bargains = picks.filter((p) => p.a.verdict === 'negotiate').sort((x, y) => share(y) - share(x))
  const good = [...asIs, ...bargains]
  const misses = picks.filter((p) => p.a.verdict === 'pass')
  return {
    good: good.slice(0, mostDeals),
    goodInAll: good.length,
    close: good.length > 0 ? [] : misses.sort((x, y) => (away(x) === away(y) ? byLeftOver(x, y) : away(x) - away(y))).slice(0, MOST_CLOSE),
    left,
    tested: picks.length,
  }
}

const share = (p: Pick) => (p.mostToPay ?? 0) / p.a.inputs.price
