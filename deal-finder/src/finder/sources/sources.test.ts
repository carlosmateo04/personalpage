import { describe, expect, test } from 'vitest'
import { HttpError, type GetJson } from '../http'
import { cityHouses, rehabPermits, vacantNotices } from './city'
import { hudRents } from './hud'
import { rentcastListings } from './rentcast'
import { recordsAt, renovatedSales } from './state'

/** Answers like the real service does, with rows copied from it. */
const answers = (rows: unknown[]): GetJson => async () => ({ features: rows.map((attributes) => ({ attributes, geometry: { x: -76.6, y: 39.3 } })) })

describe("the City's own houses", () => {
  const listed = { Address: '324 S PARRISH ST', Block: '0279', Lot: '087', Status: 'Available', Neighborhood: 'Mount Clare', HousingMarketTypology2017: 'I' }

  test('a vacant house in the program area has the price the City set', async () => {
    const [house] = await cityHouses(answers([listed]))
    expect(house).toEqual({
      parcel: '279/87',
      address: '324 S Parrish St',
      neighborhood: 'Mount Clare',
      lat: 39.3,
      lon: -76.6,
      price: 3_000,
    })
  })

  test('outside the program area the price is unknown, not zero', async () => {
    const [house] = await cityHouses(answers([{ ...listed, HousingMarketTypology2017: 'C' }]))
    expect(house!.price).toBeNull()
  })

  test('a house that is no longer available is left out', async () => {
    expect(await cityHouses(answers([{ ...listed, Status: 'Sold' }]))).toEqual([])
  })

  test('open vacant notices and rehab permits are found by parcel', async () => {
    const vacant = await vacantNotices(answers([{ BLOCKLOT: '0702 050', DateNotice: Date.UTC(2026, 4, 28) }]))
    expect(vacant.get('702/50')).toBe('2026-05-28')
    const permits = await rehabPermits(answers([{ Block: '0702', Lot: '050', DateIssue: Date.UTC(2025, 11, 22) }]))
    expect(permits.get('702/50')).toEqual(['2025-12-22'])
  })

  test('an error inside a normal answer is an error, not an empty list', async () => {
    await expect(cityHouses(async () => ({ error: { message: 'Service not started' } }))).rejects.toThrow('Service not started')
  })
})

test('HUD rents are kept by ZIP code', async () => {
  const row = { ID: '21230', SAFMR_0BR: 1_600, SAFMR_1BR: 1_750, SAFMR_2BR: 2_150, SAFMR_3BR: 2_730, SAFMR_4BR: 3_020 }
  expect(await hudRents(answers([row]))).toEqual({ '21230': [1_600, 1_750, 2_150, 2_730, 3_020] })
})

describe('State property records', () => {
  const row = {
    j: 'BACI', id: '0301011738 013', addr: '2127 E BALTIMORE ST', zip: '21231', lon: '-76.586433', lat: '39.291618', lu: 'Residential (R)',
    block: '1738', lot: '013', year: '1914', sqft: '2112', type: 'DWEL Center Unit (0003)', style: 'STRY TH Center 3 Story With Basement (0038)',
    assessed: '532000', d1: '2026.02.19', p1: '675000', d2: '2025.07.02', p2: '240000',
  }

  test('a record becomes a house with its size, kind, assessment and last sale', async () => {
    const [record] = await recordsAt(async () => [row], { addresses: ['2127 E BALTIMORE ST'] })
    expect(record).toMatchObject({
      parcel: '1738/13', address: '2127 E BALTIMORE ST', zip: '21231', area: 'baltimore_city', sqft: 2_112, yearBuilt: 1914,
      attached: true, assessed: 532_000, lastSale: { price: 675_000, date: '2026-02-19' },
    })
  })

  test('zeros in a record mean nobody filled it in', async () => {
    const [record] = await recordsAt(async () => [{ ...row, sqft: '0', year: '0000', p1: '0', d1: '0000.00.00', assessed: '0' }], { addresses: ['X'] })
    expect(record).toMatchObject({ sqft: null, yearBuilt: null, lastSale: null, assessed: null })
  })

  test('only sales of renovated homes are used as examples', async () => {
    const ordinary = { ...row, id: 'x', p2: '600000' }
    const shop = { ...row, id: 'y', lu: 'Commercial (C)' }
    const { sales, renovated } = await renovatedSales(async () => [row, ordinary, shop], new Map(), '2026-12-27')
    expect(sales).toBe(3)
    expect(renovated.map((s) => s.id)).toEqual(['0301011738 013'])
    expect(renovated[0]).toMatchObject({ price: 675_000, date: '2026-02-19', sqft: 2_112, attached: true, area: 'baltimore_city' })
  })
})

describe('RentCast', () => {
  /** The example answer from RentCast's own documentation, moved to Baltimore. */
  const listing = {
    id: '1627-Spence-St,-Baltimore,-MD-21230', formattedAddress: '1627 Spence St, Baltimore, MD 21230', addressLine1: '1627 Spence St', addressLine2: null,
    city: 'Baltimore', state: 'MD', zipCode: '21230', county: 'Baltimore City', latitude: 39.28, longitude: -76.64, propertyType: 'Townhouse',
    bedrooms: 2, bathrooms: 1, squareFootage: 984, lotSize: 900, yearBuilt: 1920, status: 'Active', price: 75_000, listingType: 'Standard',
    listedDate: '2026-12-02T00:00:00.000Z', removedDate: null, daysOnMarket: 25,
    history: { '2026-12-02': { event: 'Sale Listing', price: 75_000 } },
  }

  test('a listing becomes a house for sale', async () => {
    const { houses, complete } = await rentcastListings(async () => [listing], { key: '', newOnly: false, budget: 5 })
    expect(complete).toBe(true)
    expect(houses).toEqual([
      {
        address: '1627 Spence St', zip: '21230', area: 'baltimore_city', lat: 39.28, lon: -76.64, price: 75_000, listedOn: '2026-12-02',
        beds: 2, baths: 1, sqft: 984, yearBuilt: 1920, attached: true, listingType: 'Standard',
      },
    ])
  })

  test('leaves out other counties and listings without a price', async () => {
    const rows = [{ ...listing, county: 'Howard' }, { ...listing, county: 'Baltimore', price: null }, { ...listing, county: 'Baltimore' }]
    const { houses } = await rentcastListings(async () => rows, { key: '', newOnly: false, budget: 5 })
    expect(houses.map((h) => h.area)).toEqual(['baltimore_county'])
  })

  test('asks for the next page while pages are full, and stops at the limit I set', async () => {
    const asked: unknown[] = []
    const full: GetJson = async (_url, params) => {
      asked.push(params?.offset)
      return Array.from({ length: 500 }, () => listing)
    }
    const { houses, complete } = await rentcastListings(full, { key: '', newOnly: false, budget: 2 })
    expect(asked).toEqual([0, 500])
    expect({ houses: houses.length, complete }).toEqual({ houses: 1_000, complete: false })
  })

  test('nothing found is an empty list, but a refused key is an error', async () => {
    const says = (status: number): GetJson => async () => {
      throw new HttpError(status, 'api.rentcast.io')
    }
    expect(await rentcastListings(says(404), { key: '', newOnly: true, budget: 5 })).toEqual({ houses: [], complete: true })
    await expect(rentcastListings(says(401), { key: '', newOnly: true, budget: 5 })).rejects.toThrow('401')
  })

  test('sends the key only when it has one, so the environment can add it instead', async () => {
    const sent: unknown[] = []
    const get: GetJson = async (_url, _params, headers) => (sent.push(headers), [])
    await rentcastListings(get, { key: '', newOnly: true, budget: 5 })
    await rentcastListings(get, { key: 'abc', newOnly: true, budget: 5 })
    expect(sent).toEqual([{}, { 'X-Api-Key': 'abc' }])
  })
})
