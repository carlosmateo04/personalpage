import { describe, expect, test } from 'vitest'
import { EXPLAINED, explain, replay, shownTerms } from './explain'
import { workedExample } from './fixtures'
import { evaluatePlan } from './plan'
import { delayedRefinance, sellInstead, stressTest } from './scenarios'
import type { PlanInputs } from './types'

const cases: [string, PlanInputs][] = [
  ['$150,000', workedExample(150_000)],
  ['$80,000', workedExample(80_000)],
  ['second loan holds the reserve', workedExample(80_000, { secondHoldsReserve: true })],
  ['no second loan', workedExample(80_000, { secondKind: 'none' })],
  ['first loan capped by value', workedExample(80_000, { firstMaxPctOfArv: 0.4, firstFees: 1_200 })],
  ['value limit decides', workedExample(80_000, { arv: 120_000, otherMonthly: 12 })],
  ['rent too low for any loan', workedExample(80_000, { rent: 500 })],
]

describe.each(cases)('explanations with %s', (_name, inputs) => {
  const result = evaluatePlan(inputs)

  test.each(EXPLAINED)('the steps shown for %s really produce it', (key) => {
    const e = explain(key, inputs, result)
    if (key in result) expect(e.value).toBe(result[key as keyof typeof result])
    expect(replay(e.terms)).toBeCloseTo(e.value ?? 0, 4)
  })

  test.each(EXPLAINED)('every step of %s leads to another explained figure or to an input with a source', (key) => {
    for (const term of explain(key, inputs, result).terms) {
      // Fixed rules of the calculator, the same for every house, have no source.
      if (term.label === 'neverBelowZero' || term.label === 'delayMonths') continue
      expect(term.result !== undefined || (term.inputs?.length ?? 0) > 0).toBe(true)
    }
  })
})

describe('explanations of what could go wrong', () => {
  const inputs = workedExample(80_000, { firstExtensionPct: 0.01 })
  const result = evaluatePlan(inputs)

  test('match the results shown on the cards', () => {
    const delay = delayedRefinance(inputs, result)
    const sale = sellInstead(inputs, result)
    expect(explain('delayPayments', inputs, result).value).toBe(delay.payments)
    expect(explain('extensionFee', inputs, result).value).toBe(delay.extensionFee)
    expect(explain('delayTotal', inputs, result).value).toBe(delay.total)
    expect(explain('saleAfterCosts', inputs, result).value).toBe(sale.price - sale.sellingCosts)
    expect(explain('saleAfterPayoff', inputs, result).value).toBe(sale.afterPayoff)
    expect(explain('saleProfit', inputs, result).value).toBe(sale.profit)
    expect(explain('stressExtraCash', inputs, result).value).toBe(stressTest(inputs, result).extraFromMe)
  })
})

describe('the steps on screen', () => {
  test.each([2_300, 600])('still add up to the result at a rent of $%i', (rent) => {
    const inputs = workedExample(80_000, { rent, secondHoldsReserve: true })
    const result = evaluatePlan(inputs)
    for (const key of EXPLAINED) {
      const e = explain(key, inputs, result)
      expect(replay(shownTerms(e)), key).toBeCloseTo(e.value ?? 0, 4)
      expect(shownTerms(e)[0], key).toEqual(e.terms[0])
    }
  })

  test('refinance costs open to the loan they are a share of', () => {
    const inputs = workedExample(150_000)
    const result = evaluatePlan(inputs)
    const e = explain('loanNeededCosts', inputs, result)
    expect(Math.round(e.value!)).toBe(6_977)
    expect(e.value).toBeCloseTo(result.loanNeeded - result.totalToPayBack, 6)
  })
})

describe('what an explanation leaves out', () => {
  test('is named instead of read as zero', () => {
    const inputs = workedExample(80_000)
    const result = evaluatePlan(inputs)
    expect(explain('incomeBeforeReserves', inputs, result).leftOut).toEqual(['otherMonthly'])
    expect(explain('firstLoan', inputs, result).leftOut).toEqual(['firstMaxPctOfArv'])
    expect(explain('delayTotal', inputs, result).leftOut).toEqual(['firstExtensionPct'])
    expect(explain('payoff', inputs, result).leftOut).toEqual([])
  })
})
