import { valueFromSales, type ValueEstimate } from '@/engine'
import { AREAS, type Area } from '@/data/deal'
import { addressKey, plainAddress, tidyAddress } from './address'
import { HttpError, type GetJson } from './http'
import type { Accuracy, FoundHouse, Hunt, SourceId, SourceReport } from './hunt'
import { cityHouses, rehabPermits, vacantNotices, type CityHouse } from './sources/city'
import { hudRents } from './sources/hud'
import { rentcastListings, type RentcastHouse } from './sources/rentcast'
import { recordsAt, renovatedSales, type RenovatedHome, type StateRecord } from './sources/state'

const DAY = 86_400_000
/** Listings that disappeared are only noticed when everything is asked for again. */
const FULL_EVERY_DAYS = 7
/** The smallest recorded size that is a house and not a garage. */
const SMALLEST = 500

export interface HuntRequest {
  get: GetJson
  /** The moment of this run, as an ISO date and time. */
  now: string
  /** What the last run found. */
  before: Hunt | null
  rentcast: { key: string; cap: number }
}

/** What changes from day to day is worked out against the last run, so this keeps nothing itself. */
type Fresh = Omit<FoundHouse, 'firstSeen' | 'priceSince' | 'priceBefore'>

/** Listings first, then what the values and rents rest on. */
const ORDER: SourceId[] = ['rentcast', 'city', 'sales', 'records', 'vacant', 'rehabs', 'rents']

export async function runHunt({ get, now, before, rentcast }: HuntRequest): Promise<Hunt> {
  const today = now.slice(0, 10)
  const sources: SourceReport[] = []

  /** Asks one source. A failure is reported and the caller goes on with what it knew before. */
  async function ask<T>(id: SourceId, question: () => Promise<T>, count: (answer: T) => number): Promise<T | null> {
    const last = before?.sources.find((s) => s.id === id)
    try {
      const answer = await question()
      sources.push({ id, state: 'ok', lastGood: now, count: count(answer), problem: '' })
      return answer
    } catch (e) {
      const problem = e instanceof Error ? e.message : String(e)
      sources.push({ id, state: 'failed', lastGood: last?.lastGood ?? null, count: last?.count ?? 0, problem })
      return null
    }
  }

  const permits = ask('rehabs', () => rehabPermits(get), (a) => a.size)
  const [listed, vacant, rents, market, sold] = await Promise.all([
    ask('city', () => cityHouses(get), (a) => a.length),
    ask('vacant', () => vacantNotices(get), (a) => a.size),
    ask('rents', () => hudRents(get), (a) => Object.keys(a).length),
    regularListings(),
    ask('sales', () => renovatedSales(get, permits.then((p) => p ?? new Map()), today), (a) => a.sales),
  ])
  const records = await ask(
    'records',
    async () => {
      const [ofCity, ofMarket] = await Promise.all([
        recordsAt(get, { cityBlocks: [...new Set((listed ?? []).map((h) => h.parcel.split('/')[0]!))] }),
        recordsAt(get, { addresses: [...new Set((market.houses ?? []).map((h) => plainAddress(h.address)))] }),
      ])
      return { ofCity, ofMarket }
    },
    (a) => a.ofCity.length + a.ofMarket.length,
  )

  // --- Regular listings -------------------------------------------------------------------------

  async function regularListings() {
    const month = today.slice(0, 7)
    const last = before?.rentcast
    const used = last?.month === month ? last.requests : 0
    const usage = { month, requests: used, cap: rentcast.cap, lastFull: last?.lastFull ?? null }
    const counting: GetJson = (...question) => {
      usage.requests++
      return get(...question)
    }
    const newOnly = usage.lastFull !== null && Date.parse(now) - Date.parse(usage.lastFull) < FULL_EVERY_DAYS * DAY
    const report = before?.sources.find((s) => s.id === 'rentcast')
    let houses: RentcastHouse[] | null = null
    let complete = false
    try {
      if (used >= rentcast.cap) throw new Error(limitReached(rentcast.cap))
      const answer = await rentcastListings(counting, { key: rentcast.key, newOnly, budget: rentcast.cap - used })
      houses = answer.houses
      complete = answer.complete
      if (complete && !newOnly) usage.lastFull = now
      sources.push({ id: 'rentcast', state: complete ? 'ok' : 'failed', lastGood: now, count: 0, problem: complete ? '' : limitReached(rentcast.cap) })
    } catch (e) {
      const refused = e instanceof HttpError && [401, 403].includes(e.status)
      // Being turned away without a key only means that nobody has connected it yet. That costs no request.
      const off = refused && !rentcast.key && (report?.state ?? 'off') === 'off'
      if (refused) usage.requests = used
      sources.push({
        id: 'rentcast',
        state: off ? 'off' : 'failed',
        lastGood: report?.lastGood ?? null,
        count: 0,
        problem: off ? '' : refused ? 'RentCast refused the key.' : e instanceof Error ? e.message : String(e),
      })
    }
    return { houses, usage, replacesAll: complete && !newOnly }
  }

  // --- Turning rows into houses -------------------------------------------------------------------

  const known = new Map((before?.houses ?? []).map((h) => [h.id, h]))
  const renovated = sold?.renovated ?? null
  const valueOf = (h: Omit<Fresh, 'value'>, recordId: string): ValueEstimate | null => {
    if (!renovated) return known.get(h.id)?.value ?? null
    if (!h.sqft || h.attached === null) return null
    return valueFromSales({ id: recordId, lat: h.lat, lon: h.lon, sqft: h.sqft, attached: h.attached }, ofArea(renovated, h.area), today)
  }

  const cityByParcel = new Map((records?.ofCity ?? []).map((r) => [r.parcel, r]))
  const sizesOnBlock = (block: string) =>
    (records?.ofCity ?? []).flatMap((r) => (r.block === block && r.isHome && (r.sqft ?? 0) >= SMALLEST ? [r.sqft!] : []))
  let cityLots = 0
  const readCity = (h: CityHouse): Fresh[] => {
    const record = cityByParcel.get(h.parcel)
    const vacantSince = vacant?.get(h.parcel) ?? null
    const recorded = (record?.sqft ?? 0) >= SMALLEST ? record!.sqft : null
    if (!recorded && !vacantSince) {
      cityLots++
      return []
    }
    const zip = record?.zip ?? ''
    const sqft = recorded ?? middle(sizesOnBlock(h.parcel.split('/')[0]!))
    const house = {
      ...fromRecord(record),
      id: addressKey(h.address, zip),
      source: 'city' as const,
      parcel: h.parcel,
      address: h.address,
      area: 'baltimore_city' as const,
      zip,
      neighborhood: h.neighborhood,
      lat: h.lat,
      lon: h.lon,
      price: h.price,
      priceKind: 'city_set' as const,
      listedOn: null,
      beds: null,
      baths: null,
      sqft,
      sqftFrom: recorded ? ('record' as const) : sqft ? ('block' as const) : null,
      attached: record?.attached ?? null,
      vacantSince,
      listingType: '',
    }
    return [{ ...house, value: valueOf(house, record?.id ?? '') }]
  }

  const marketByKey = new Map((records?.ofMarket ?? []).map((r) => [addressKey(r.address, r.zip), r]))
  const readMarket = (h: RentcastHouse): Fresh => {
    const id = addressKey(h.address, h.zip)
    const record = marketByKey.get(id)
    const area = record?.area ?? h.area
    const house = {
      ...fromRecord(record),
      id,
      source: 'rentcast' as const,
      parcel: record?.parcel ?? null,
      address: tidyAddress(h.address),
      area,
      zip: h.zip,
      neighborhood: '',
      lat: h.lat,
      lon: h.lon,
      price: h.price,
      priceKind: 'asking' as const,
      listedOn: h.listedOn,
      beds: h.beds,
      baths: h.baths,
      sqft: record?.sqft ?? h.sqft,
      sqftFrom: record?.sqft ? ('record' as const) : h.sqft ? ('listing' as const) : null,
      yearBuilt: record?.yearBuilt ?? h.yearBuilt,
      attached: record?.attached ?? h.attached,
      vacantSince: area === 'baltimore_city' && record ? (vacant?.get(record.parcel) ?? null) : null,
      listingType: h.listingType,
    }
    return { ...house, value: valueOf(house, record?.id ?? '') }
  }

  // Without the records nobody can tell a City house from an empty lot, so the last list stays.
  const cityNow = listed && records ? listed.flatMap(readCity) : null
  const stay = (source: FoundHouse['source']) => (before?.houses ?? []).filter((h) => h.source === source)
  // One house can come from two sources. The regular listing has the real asking price, so it goes first.
  const houses = once([
    ...(market.houses ?? []).map(readMarket).map(withHistory),
    ...(market.replacesAll ? [] : stay('rentcast')),
    ...(cityNow ? cityNow.map(withHistory) : stay('city')),
  ])
  for (const report of sources)
    if (report.id === 'city' || report.id === 'rentcast') report.count = houses.filter((h) => h.source === report.id).length

  function withHistory(h: Fresh): FoundHouse {
    const last = known.get(h.id)
    if (!last) return { ...h, firstSeen: today, priceSince: today, priceBefore: [] }
    const { firstSeen, price, priceSince, priceBefore } = last
    if (price === h.price) return { ...h, firstSeen, priceSince, priceBefore }
    return { ...h, firstSeen, priceSince: today, priceBefore: price === null ? priceBefore : [...priceBefore, { price, since: priceSince }] }
  }

  return {
    format: 'stoop-houses',
    version: 1,
    madeAt: now,
    sources: sources.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id)),
    accuracy: renovated ? howFarOff(renovated, today) : (before?.accuracy ?? {}),
    rents: rents ?? before?.rents ?? {},
    cityLots: cityNow ? cityLots : (before?.cityLots ?? 0),
    rentcast: market.usage,
    houses,
  }
}

const limitReached = (cap: number) => `It reached your limit of ${cap} requests this month.`

const fromRecord = (r: StateRecord | undefined) => ({
  yearBuilt: r?.yearBuilt ?? null,
  assessed: r?.assessed ?? null,
  lastSale: r?.lastSale ?? null,
})

const ofArea = (sales: RenovatedHome[], area: Area) => sales.filter((s) => s.area === area)

/** The middle size of at least three houses. */
function middle(sizes: number[]): number | null {
  return sizes.length < 3 ? null : sizes.sort((a, b) => a - b)[Math.floor(sizes.length / 2)]!
}

function once(houses: FoundHouse[]): FoundHouse[] {
  const seen = new Set<string>()
  return houses.filter((h) => {
    const names = [h.id, ...(h.parcel ? [`${h.area} ${h.parcel}`] : [])]
    if (names.some((n) => seen.has(n))) return false
    for (const n of names) seen.add(n)
    return true
  })
}

const TEST_MONTHS = 9

/** Values each renovated house that sold lately as if it were for sale the day before, from older sales only. */
function howFarOff(sales: RenovatedHome[], today: string): Hunt['accuracy'] {
  const from = new Date(Date.parse(today) - TEST_MONTHS * 30.4 * DAY).toISOString().slice(0, 10)
  const found: Hunt['accuracy'] = {}
  for (const area of AREAS) {
    const here = ofArea(sales, area)
    const tests = here
      .filter((s) => s.date >= from)
      .flatMap((s) => {
        const value = valueFromSales(s, here, s.date)
        return value ? [{ miss: Math.abs(value.middle / s.price - 1), lowHeld: s.price >= value.low }] : []
      })
      .sort((a, b) => a.miss - b.miss)
    if (tests.length === 0) continue
    const share = (n: number): number => Number((n / tests.length).toFixed(3))
    const accuracy: Accuracy = {
      tested: tests.length,
      typicalMiss: Number(tests[Math.floor(tests.length / 2)]!.miss.toFixed(3)),
      within20: share(tests.filter((t) => t.miss <= 0.2).length),
      lowHeld: share(tests.filter((t) => t.lowHeld).length),
    }
    found[area] = accuracy
  }
  return found
}
