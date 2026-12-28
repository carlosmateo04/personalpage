import { describe, expect, test } from 'vitest'
import {
  bedroomsFromSize,
  isRenovatedSale,
  monthlyTax,
  rentFromHud,
  renovationCost,
  valueFromSales,
  type RenovatedSale,
} from './estimates'

const house = { id: 'me', lat: 39.29, lon: -76.58, sqft: 1_200, attached: true }
/** `miles` north of the house. */
const sale = (id: string, price: number, miles = 0.1, change: Partial<RenovatedSale> = {}): RenovatedSale => ({
  id,
  address: `${id} Test St`,
  lat: 39.29 + miles / 69.05,
  lon: -76.58,
  sqft: 1_200,
  attached: true,
  price,
  date: '2026-10-01',
  ...change,
})
const four = [sale('a', 200_000), sale('b', 210_000), sale('c', 220_000), sale('d', 230_000)]

describe('value from renovated sales nearby', () => {
  test('gives a low, middle and high figure and names the sales', () => {
    const v = valueFromSales(house, four, '2026-12-27')!
    // Quartiles of 200, 210, 220 and 230 thousand.
    expect(v).toMatchObject({ low: 202_500, middle: 215_000, high: 227_500, withinMiles: 0.25, withinMonths: 12 })
    expect(v.sales.map((s) => s.id).sort()).toEqual(['a', 'b', 'c', 'd'])
    expect(v.sales[0]!.miles).toBeCloseTo(0.1, 2)
  })

  test('looks further away only when there are too few close by, and says so', () => {
    const far = [sale('a', 200_000), sale('b', 210_000, 0.4), sale('c', 220_000, 0.45), sale('d', 230_000, 0.45)]
    expect(valueFromSales(house, far, '2026-12-27')).toMatchObject({ withinMiles: 0.5, withinMonths: 12 })
  })

  test('is unknown with fewer than three sales, never zero', () => {
    expect(valueFromSales(house, four.slice(0, 2), '2026-12-27')).toBeNull()
  })

  test('ignores another kind of house, a very different size, old sales, later sales and the house itself', () => {
    const wrong = [
      sale('e', 900_000, 0.1, { attached: false }),
      sale('f', 900_000, 0.1, { sqft: 2_400 }),
      sale('g', 900_000, 0.1, { date: '2024-01-01' }),
      sale('h', 900_000, 0.1, { date: '2026-12-28' }),
      sale('me', 900_000, 0),
    ]
    expect(valueFromSales(house, [...four, ...wrong], '2026-12-27')!.middle).toBe(215_000)
  })

  test('a smaller house is worth less, but not in full proportion', () => {
    const v = valueFromSales({ ...house, sqft: 1_000 }, four, '2026-12-27')!
    expect(v.middle).toBeCloseTo(215_000 * Math.sqrt(1_000 / 1_200), 0)
  })

  test('uses at most six sales, the most alike first', () => {
    const many = [...four, sale('e', 205_000), sale('f', 215_000), sale('z', 500_000, 0.24, { sqft: 1_550, date: '2026-01-10' })]
    expect(valueFromSales(house, many, '2026-12-27')!.sales.map((s) => s.id)).not.toContain('z')
  })
})

describe('telling a renovated sale from an ordinary one', () => {
  const sold = { price: 240_000, date: '2026-06-01', before: { price: 80_000, date: '2025-08-01' }, permits: [] as string[] }
  test('bought cheap and sold for much more within months', () => {
    expect(isRenovatedSale(sold)).toBe(true)
  })
  test('a small gain, a long hold or a token earlier price does not count', () => {
    expect(isRenovatedSale({ ...sold, before: { price: 200_000, date: '2025-08-01' } })).toBe(false)
    expect(isRenovatedSale({ ...sold, before: { price: 80_000, date: '2020-08-01' } })).toBe(false)
    expect(isRenovatedSale({ ...sold, before: { price: 10, date: '2025-08-01' } })).toBe(false)
    expect(isRenovatedSale({ ...sold, before: null })).toBe(false)
  })
  test('a City permit to rehab a vacant building before the sale counts', () => {
    expect(isRenovatedSale({ ...sold, before: null, permits: ['2025-01-15'] })).toBe(true)
    expect(isRenovatedSale({ ...sold, before: null, permits: ['2021-01-15'] })).toBe(false)
  })
})

describe('rent, taxes and renovation', () => {
  test("rent starts from HUD's figure for the ZIP code, less utilities the tenant pays", () => {
    // 3 bedrooms: 80%, 90% and 100% of $2,280, less $250.
    expect(rentFromHud(2_280, 3)).toEqual({ low: 1_574, middle: 1_802, high: 2_030 })
  })
  test('taxes are the yearly rate per $100, split over twelve months', () => {
    expect(monthlyTax(120_000, 'baltimore_city')).toBeCloseTo((120_000 / 100) * 2.36 / 12, 6)
    expect(monthlyTax(120_000, 'baltimore_county')).toBeCloseTo((120_000 / 100) * 1.212 / 12, 6)
  })
  test('renovation is the size times the cost per square foot, to the nearest $500', () => {
    expect(renovationCost(1_190, 60)).toBe(71_500)
  })
  test('bedrooms are guessed from the size only when nobody says', () => {
    expect([800, 1_200, 1_900].map(bedroomsFromSize)).toEqual([2, 3, 4])
  })
})
