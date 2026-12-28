import { describe, expect, test } from 'vitest'
import { HttpError, type GetJson } from './http'
import type { Hunt } from './hunt'
import { runHunt } from './run'

const NOW = '2026-12-28T11:00:00.000Z'
const place = { lon: '-76.6000', lat: '39.3000' }
const place2 = { x: -76.6, y: 39.3 }

const record = (lot: string, over: object = {}) => ({
  j: 'BACI', id: `03010100${lot}`, addr: `${lot} N TEST ST`, zip: '21213', lu: 'Residential (R)', block: '0100', lot, year: '1920', sqft: '1200',
  type: 'DWEL Center Unit (0003)', style: 'STRY TH Center 2 Story', assessed: '30000', d1: '2019.05.01', p1: '20000', d2: '', p2: '0', ...place, ...over,
})
/** Four houses on the next block, bought cheap last year and sold renovated this autumn. */
const flips = ['1', '2', '3', '4'].map((lot, i) =>
  record(lot, { id: `flip${lot}`, block: '0200', d1: '2026.10.01', p1: String(200_000 + i * 10_000), d2: '2025.11.01', p2: '50000' }),
)
const cityRow = (lot: string, over: object = {}) => ({
  Address: `${lot} N TEST ST`, Block: '0100', Lot: `0${lot}`, Status: 'Available', Neighborhood: 'Broadway East', HousingMarketTypology2017: 'I', ...over,
})
const rentcastRow = (street: string, price: number) => ({
  addressLine1: street, zipCode: '21213', county: 'Baltimore City', latitude: 39.3, longitude: -76.6, propertyType: 'Townhouse', bedrooms: 3,
  bathrooms: 1, squareFootage: 1_150, yearBuilt: 1920, price, listingType: 'Standard', listedDate: '2026-12-20T00:00:00.000Z',
})

interface World {
  city?: object[] | Error
  vacant?: object[]
  records?: object[]
  sold?: object[] | Error
  rentcast?: object[] | Error
}
/** Stands in for the five services. Counts what is asked of the paid one. */
function world(w: World): { get: GetJson; asked: Record<string, unknown>[] } {
  const asked: Record<string, unknown>[] = []
  const layer = (rows: object[]) => ({ features: rows.map((attributes) => ({ attributes, geometry: place2 })) })
  const or = (rows: object[] | Error | undefined) => {
    if (rows instanceof Error) throw rows
    return rows ?? []
  }
  const get: GetJson = async (url, params = {}) => {
    if (url.includes('rentcast')) {
      asked.push(params)
      return or(w.rentcast ?? new HttpError(401, 'api.rentcast.io'))
    }
    if (url.includes('Fair_Market')) return layer([{ ID: '21213', SAFMR_0BR: 1_200, SAFMR_1BR: 1_450, SAFMR_2BR: 1_770, SAFMR_3BR: 2_280, SAFMR_4BR: 2_550 }])
    if (url.includes('FeatureServer/7')) return layer(or(w.city))
    if (url.includes('FeatureServer/1/')) return layer(w.vacant ?? [])
    if (url.includes('FeatureServer/2/')) return layer([])
    if (String(params.$where).includes('starts_with')) return or(w.sold ?? flips)
    return w.records ?? []
  }
  return { get, asked }
}
const hunt = (w: World, before: Hunt | null = null, now = NOW, key = '') =>
  runHunt({ get: world(w).get, now, before, rentcast: { key, cap: 45 } })
const report = (h: Hunt, id: string) => h.sources.find((s) => s.id === id)!

describe('finding houses', () => {
  const city: World = {
    city: [cityRow('10'), cityRow('11'), cityRow('12')],
    vacant: [{ BLOCKLOT: '0100 010', DateNotice: Date.UTC(2020, 0, 2) }],
    records: [record('10'), record('11', { sqft: '0', year: '0000' }), record('12', { sqft: '0', year: '1920' })],
  }

  test('a City house comes with its size, value, vacancy and assessment', async () => {
    const h = await hunt(city)
    expect(h.houses).toHaveLength(1)
    expect(h.houses[0]).toMatchObject({
      id: '2121310ntestst', source: 'city', address: '10 N Test St', area: 'baltimore_city', zip: '21213', parcel: '100/10', price: 3_000,
      priceKind: 'city_set', priceSince: '2026-12-28', firstSeen: '2026-12-28', sqft: 1_200, sqftFrom: 'record', yearBuilt: 1920, attached: true,
      assessed: 30_000, vacantSince: '2020-01-02', beds: null,
    })
    expect(h.houses[0]!.value).toMatchObject({ low: 202_500, middle: 215_000, withinMiles: 0.25 })
    expect(h.rents['21213']).toEqual([1_200, 1_450, 1_770, 2_280, 2_550])
  })

  test('empty lots are counted, not shown as houses', async () => {
    expect((await hunt(city)).cityLots).toBe(2)
  })

  test('a vacant house of unknown size gets the middle size of its block, marked as such', async () => {
    const h = await hunt({
      city: [cityRow('10')],
      vacant: city.vacant!,
      records: [record('10', { sqft: '0' }), record('20', { sqft: '1000' }), record('21', { sqft: '1100' }), record('22', { sqft: '1300' })],
    })
    expect(h.houses[0]).toMatchObject({ sqft: 1_100, sqftFrom: 'block' })
  })

  test('names its sources in the same order every day', async () => {
    expect((await hunt(city)).sources.map((s) => s.id)).toEqual(['rentcast', 'city', 'sales', 'records', 'vacant', 'rehabs', 'rents'])
  })

  test('says how far off the values were on houses that really sold', async () => {
    const { accuracy } = await hunt(city)
    // Each of the four can only be valued from sales before its own day, and they all sold on the same day.
    expect(accuracy).toEqual({})
    const spread = flips.map((f, i) => ({ ...f, d1: `2026.10.0${i + 1}` }))
    const later = { ...record('5', { id: 'flip5', block: '0200', d1: '2026.11.01', p1: '215000', d2: '2025.12.01', p2: '50000' }) }
    const h = await hunt({ ...city, sold: [...spread, later] })
    expect(h.accuracy.baltimore_city!.tested).toBe(2)
    expect(h.accuracy.baltimore_city!.typicalMiss).toBeLessThan(0.12)
  })
})

describe('when a source fails', () => {
  test('its houses stay, with the error and the day it last answered', async () => {
    const good = await hunt({ city: [cityRow('10')], records: [record('10')] })
    const h = await hunt({ city: new Error('The server is down'), records: [record('10')] }, good, '2026-12-29T11:00:00.000Z')
    expect(h.houses.map((x) => x.address)).toEqual(['10 N Test St'])
    expect(report(h, 'city')).toEqual({ id: 'city', state: 'failed', lastGood: NOW, count: 1, problem: 'The server is down' })
  })

  test('without the sales, the last known value stays', async () => {
    const good = await hunt({ city: [cityRow('10')], records: [record('10')] })
    const h = await hunt({ city: [cityRow('10')], records: [record('10')], sold: new Error('down') }, good)
    expect(h.houses[0]!.value).toEqual(good.houses[0]!.value)
    expect(h.accuracy).toEqual(good.accuracy)
  })
})

describe('what changed since the last time', () => {
  test('keeps the first day a house was seen and every earlier price', async () => {
    const first = await hunt({ rentcast: [rentcastRow('9 Elm St', 90_000)] }, null, NOW, 'k')
    const second = await hunt({ rentcast: [rentcastRow('9 Elm St', 80_000)] }, first, '2027-01-08T11:00:00.000Z', 'k')
    expect(second.houses[0]).toMatchObject({
      firstSeen: '2026-12-28', price: 80_000, priceSince: '2027-01-08', priceBefore: [{ price: 90_000, since: '2026-12-28' }],
    })
  })
})

describe('regular listings', () => {
  test('are not connected without a key, which is not an error', async () => {
    const h = await hunt({})
    expect(report(h, 'rentcast')).toMatchObject({ state: 'off', count: 0, lastGood: null })
  })

  test('a refused key that worked before is an error', async () => {
    const good = await hunt({ rentcast: [rentcastRow('9 Elm St', 90_000)] })
    const h = await hunt({ rentcast: new HttpError(401, 'api.rentcast.io') }, good)
    expect(report(h, 'rentcast')).toMatchObject({ state: 'failed', lastGood: NOW, count: 1 })
    expect(h.houses).toHaveLength(1)
  })

  test('the State record decides size and kind, and tells the parcel', async () => {
    const h = await hunt({ rentcast: [rentcastRow('10 N Test Street', 90_000)], records: [record('10')], vacant: [{ BLOCKLOT: '0100 010', DateNotice: Date.UTC(2020, 0, 2) }] })
    expect(h.houses[0]).toMatchObject({ source: 'rentcast', parcel: '100/10', sqft: 1_200, sqftFrom: 'record', beds: 3, vacantSince: '2020-01-02', assessed: 30_000 })
  })

  test('the same house from two sources is shown once', async () => {
    const h = await hunt({ city: [cityRow('10')], rentcast: [rentcastRow('10 North Test St', 90_000)], records: [record('10')] })
    expect(h.houses.map((x) => x.source)).toEqual(['rentcast'])
  })

  test('asks for everything once a week and only for new listings in between', async () => {
    const full = await hunt({ rentcast: [rentcastRow('9 Elm St', 90_000)] })
    const w = world({ rentcast: [rentcastRow('7 Oak St', 70_000)] })
    const next = await runHunt({ get: w.get, now: '2026-12-29T11:00:00.000Z', before: full, rentcast: { key: '', cap: 45 } })
    expect(w.asked[0]).toHaveProperty('daysOld')
    expect(next.houses.map((x) => x.address).sort()).toEqual(['7 Oak St', '9 Elm St'])
    const week = world({ rentcast: [rentcastRow('7 Oak St', 70_000)] })
    const fresh = await runHunt({ get: week.get, now: '2027-01-04T11:00:00.000Z', before: next, rentcast: { key: '', cap: 45 } })
    expect(week.asked[0]).not.toHaveProperty('daysOld')
    expect(fresh.houses.map((x) => x.address)).toEqual(['7 Oak St'])
  })

  test('counts its requests and stops at my limit, until a new month begins', async () => {
    const h = await hunt({ rentcast: [rentcastRow('9 Elm St', 90_000)] })
    expect(h.rentcast).toEqual({ month: '2026-12', requests: 1, cap: 45, lastFull: NOW })
    const used = { ...h, rentcast: { ...h.rentcast, requests: 45 } }
    const w = world({ rentcast: [] })
    const stopped = await runHunt({ get: w.get, now: '2026-12-29T11:00:00.000Z', before: used, rentcast: { key: '', cap: 45 } })
    expect(w.asked).toEqual([])
    expect(stopped.houses).toHaveLength(1)
    expect(report(stopped, 'rentcast')).toMatchObject({ state: 'failed', problem: 'It reached your limit of 45 requests this month.' })
    const january = await runHunt({ get: w.get, now: '2027-01-01T11:00:00.000Z', before: used, rentcast: { key: '', cap: 45 } })
    expect(january.rentcast).toMatchObject({ month: '2027-01', requests: 1 })
  })
})
