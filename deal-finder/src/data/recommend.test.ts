import { describe, expect, test } from 'vitest'
import type { CompleteAssessment } from '@/engine'
import type { FoundHouse, Hunt } from '@/finder/hunt'
import { assessDeal } from './deal'
import { dealFor, mostDeals, recommend, testHouse, workFor } from './recommend'
import { defaultSettings, type Settings } from './settings'

const TODAY = '2026-12-28'
const value = (middle: number): FoundHouse['value'] => ({
  low: middle * 0.95, middle, high: middle * 1.1, withinMiles: 0.25, withinMonths: 12, sales: [],
})
const house = (over: Partial<FoundHouse> = {}): FoundHouse => ({
  id: '212309elmst', source: 'rentcast', parcel: '100/9', address: '9 Elm St', area: 'baltimore_city', zip: '21230', neighborhood: '', lat: 39.3, lon: -76.6,
  price: 45_000, priceKind: 'asking', priceSince: TODAY, priceBefore: [], firstSeen: TODAY, listedOn: TODAY, beds: 3, baths: 1, sqft: 1_000,
  sqftFrom: 'record', yearBuilt: 1920, attached: true, assessed: 60_000, lastSale: null, vacantSince: null, listingType: 'Standard', value: value(90_000),
  ...over,
})
const huntOf = (...houses: FoundHouse[]): Hunt => ({
  format: 'stoop-houses', version: 1, madeAt: `${TODAY}T11:00:00.000Z`, sources: [], accuracy: {}, rents: { '21230': [1_600, 1_750, 2_150, 2_730, 3_020] },
  cityLots: 0, rentcast: { month: '2026-12', requests: 0, cap: 45, lastFull: null }, houses,
})
const base = defaultSettings()
/** Someone with room in their limits, so that single facts decide. */
const settings: Settings = {
  ...base,
  limits: { monthlyFromMe: 1_000, totalFromMe: 60_000, stressReserve: 60_000, lowestOfferPct: 0.75 },
  wishes: { ...base.wishes, areas: ['baltimore_city', 'baltimore_county'], mostWork: 'full', topPrice: 150_000, minBeds: 2 },
}
/** A house that works: worth $220,000 renovated, light work. */
const works = house({ id: 'works', parcel: '1/1', price: 45_000, value: value(220_000) })
const lightly: Settings = { ...settings, wishes: { ...settings.wishes, workCosts: { light: 20, medium: 25, full: 30 } } }

describe('a found house becomes a plan with every figure filled in', () => {
  const deal = dealFor(house({ value: value(100_000) }), huntOf(), settings, TODAY)

  test('and each one says where it comes from', () => {
    const f = deal.figures
    expect(f.price).toEqual({ value: 45_000, source: 'asking', date: TODAY })
    expect(f.arvLow).toEqual({ value: 95_000, source: 'renovated_sales', date: TODAY })
    // 90% of HUD's $2,730 for 3 bedrooms, less $250 for utilities.
    expect(f.rentMiddle).toEqual({ value: 2_207, source: 'voucher', date: TODAY })
    expect(f.renovation).toEqual({ value: 60_000, source: 'default', date: TODAY })
    expect(f.taxesMonthly.source).toBe('outside_estimate')
    expect(f.taxesMonthly.value).toBeCloseTo(196.67, 1)
    expect(deal).toMatchObject({ foundId: '212309elmst', address: '9 Elm St', askingPrice: 45_000, arvBasis: 'low', rentBasis: 'middle' })
    expect(assessDeal(deal, settings).status).toBe('complete')
  })

  test('ground rent stays unknown, and nobody has seen the house, so it cannot be a Go', () => {
    expect(deal.figures.otherMonthly.value).toBeNull()
    expect(deal.figures.contingencyPct.value).toBe(0.2)
    const a = assessDeal(dealFor(works, huntOf(), lightly, TODAY), lightly)
    expect(a).toMatchObject({ status: 'complete', verdict: 'check_first' })
  })

  test('what is not known stays missing', () => {
    const none = dealFor(house({ price: null, sqft: null, beds: null, value: null }), huntOf(), settings, TODAY)
    for (const key of ['price', 'arvLow', 'renovation', 'rentMiddle'] as const) expect(none.figures[key].value).toBeNull()
  })

  test('my own answer about the work replaces the guess', () => {
    expect(dealFor(house(), huntOf(), settings, TODAY, 'full').figures).toMatchObject({ renovation: { value: 125_000 }, monthsRenovation: { value: 8 } })
  })
})

describe('how much work a house needs before anyone has seen it', () => {
  test('a vacant building notice means a full renovation', () => {
    expect(workFor(house({ vacantSince: '2024-01-01' }))).toEqual({ work: 'full', because: 'vacant_notice' })
    expect(workFor(house({ source: 'city' }))).toEqual({ work: 'full', because: 'city_owned' })
  })
  test('otherwise the price beside renovated houses nearby is the only clue', () => {
    const at = (price: number) => workFor(house({ price, value: value(100_000) }))
    expect(at(39_000)).toEqual({ work: 'full', because: 'far_below' })
    expect(at(60_000)).toEqual({ work: 'medium', because: 'below' })
    expect(at(75_000)).toEqual({ work: 'light', because: 'close_to' })
  })
})

describe('the funding of a found house', () => {
  test('is the arrangement that works, when the usual one does not', () => {
    // With room in my salary I can carry the monthly payments, which saves the interest of borrowing them.
    const salary: Settings = { ...lightly, limits: { ...lightly.limits, monthlyFromMe: 5_000 } }
    const plan = (price: number) => assessDeal(dealFor({ ...works, price }, huntOf(), salary, TODAY), salary) as CompleteAssessment
    const price = Math.floor(plan(55_000).fix!.price)
    expect(plan(price)).toMatchObject({ verdict: 'negotiate', fix: { price, changesPlan: true, secondHoldsReserve: false } })

    const pick = testHouse({ ...works, price }, huntOf(), salary, TODAY)!
    expect(pick.a).toMatchObject({ failures: [], verdict: 'check_first' })
    expect(pick.deal).toMatchObject({ secondKind: 'gap', secondHoldsReserve: false })
    expect(pick.a.expected.myMonthly).toBeGreaterThan(0)
  })
})

describe('recommending houses', () => {
  test('shows a house that works, with the most to pay and to spend on repairs', () => {
    const { good, close } = recommend(huntOf(works), lightly, [], TODAY)
    expect(good.map((p) => p.house.id)).toEqual(['works'])
    expect(close).toEqual([])
    expect(good[0]!.a.verdict).toBe('check_first')
    expect(good[0]!.mostToPay!).toBeGreaterThan(45_000)
    expect(good[0]!.mostForRepairs!).toBeGreaterThan(30_000)
  })

  test('never lowers the standard: with nothing good it shows the closest misses instead', () => {
    const cheap = house({ id: 'near', parcel: '2/2', price: 40_000 })
    const dear = house({ id: 'far', parcel: '3/3', price: 60_000 })
    const { good, close } = recommend(huntOf(dear, cheap), settings, [], TODAY)
    expect(good).toEqual([])
    expect(close.map((p) => p.house.id)).toEqual(['near', 'far'])
    expect(close.every((p) => p.a.verdict === 'pass')).toBe(true)
  })

  test('shows at most five a day, those that work as they stand before those to bargain for', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ ...works, id: `w${i}`, parcel: `9/${i}`, price: 45_000 + i * 1_000 }))
    const top = recommend(huntOf(...many), lightly, [], TODAY)
    expect(top.good).toHaveLength(mostDeals)
    expect(top.goodInAll).toBe(7)
    const most = top.good[0]!.mostToPay!
    const bargain = { ...works, id: 'bargain', parcel: '8/8', price: Math.round(most * 1.15) }
    const both = recommend(huntOf(bargain, works), lightly, [], TODAY)
    expect(both.good.map((p) => [p.house.id, p.a.verdict])).toEqual([['works', 'check_first'], ['bargain', 'negotiate']])
  })

  test('does not suggest bargaining below my lowest offer, or with the City about a price it set', () => {
    const most = recommend(huntOf(works), lightly, [], TODAY).good[0]!.mostToPay!
    const price = Math.round(most / 0.7)
    expect(recommend(huntOf({ ...works, price }), lightly, [], TODAY).good).toEqual([])
    const set = { ...works, priceKind: 'city_set' as const, price: Math.round(most * 1.1) }
    expect(recommend(huntOf(set), lightly, [], TODAY).good).toEqual([])
  })

  test('leaves out what I did not ask for and says how many for each reason', () => {
    const picky: Settings = { ...lightly, wishes: { ...lightly.wishes, areas: ['baltimore_city'], topPrice: 50_000, minBeds: 3, mostWork: 'medium' } }
    const found = [
      works,
      { ...works, id: 'a', area: 'baltimore_county' as const },
      { ...works, id: 'b', price: 50_001 },
      { ...works, id: 'c', beds: 2 },
      { ...works, id: 'd', vacantSince: '2024-01-01' },
      { ...works, id: 'e', price: null },
      { ...works, id: 'f', sqft: null },
      { ...works, id: 'g', value: null },
      { ...works, id: 'h', zip: '99999' },
    ]
    const light = { ...picky, wishes: { ...picky.wishes, mostWork: 'full' as const } }
    expect(recommend(huntOf(...found), light, [], TODAY).left).toEqual({ area: 1, price: 1, beds: 1, no_price: 1, no_size: 1, no_value: 1, no_rent: 1 })
    expect(recommend(huntOf(found[4]!), picky, [], TODAY).left).toEqual({ work: 1 })
  })

  test('a house I turned down stays away until its price falls', () => {
    const turnedDown = (price: number): Settings => ({ ...lightly, hidden: { works: { reason: 'price', price, date: TODAY } } })
    expect(recommend(huntOf(works), turnedDown(45_000), [], TODAY)).toMatchObject({ good: [], left: { hidden: 1 } })
    const badArea: Settings = { ...lightly, hidden: { works: { reason: 'area', price: 60_000, date: TODAY } } }
    expect(recommend(huntOf(works), badArea, [], TODAY).left).toEqual({ hidden: 1 })
    expect(recommend(huntOf(works), turnedDown(55_000), [], TODAY).good).toHaveLength(1)
  })

  test('a house I saved is not recommended again', () => {
    const saved = dealFor(works, huntOf(), lightly, TODAY)
    expect(recommend(huntOf(works), lightly, [saved], TODAY)).toMatchObject({ good: [], left: { saved: 1 } })
  })
})
