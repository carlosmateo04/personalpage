import { describe, expect, test } from 'vitest'
import { decisionValue, monthsUntilRefinance } from './helpers'

describe('value used for decisions', () => {
  const range = { low: 240_000, middle: 270_000, high: 300_000 }
  test('is the middle or the low figure', () => {
    expect(decisionValue(range, 'middle')).toBe(270_000)
    expect(decisionValue(range, 'low')).toBe(240_000)
  })
  test('is never replaced by another figure when the chosen one is missing', () => {
    expect(decisionValue({ ...range, low: null }, 'low')).toBeNull()
    expect(decisionValue({ low: null, middle: null, high: 300_000 }, 'middle')).toBeNull()
  })
})

describe('months until refinance', () => {
  test('adds renovation, licensing and finding a tenant', () => {
    expect(monthsUntilRefinance({ renovation: 5, licensing: 1, tenant: 1, waitingPeriod: 6 })).toBe(7)
  })
  test("is never shorter than the lender's waiting period", () => {
    expect(monthsUntilRefinance({ renovation: 3, licensing: 1, tenant: 1, waitingPeriod: 6 })).toBe(6)
  })
  test('is unknown while any part is unknown', () => {
    expect(monthsUntilRefinance({ renovation: 3, licensing: null, tenant: 1, waitingPeriod: 6 })).toBeNull()
  })
})
