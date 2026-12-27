import { describe, expect, test } from 'vitest'
import { assess, type Limits } from '@/engine'
import { workedExample } from '@/engine/fixtures'
import { checksLine, explainedMeans, failureText, limitWhy, passLine } from './copy'

const limits: Limits = { monthlyFromMe: 0, totalFromMe: 0, stressReserve: 0, lowestOfferPct: 0.25 }
function run(price: number, over: Parameters<typeof workedExample>[1]) {
  const a = assess({ inputs: workedExample(price, over), limits, permission: 'yes', open: [] })
  if (a.status !== 'complete') throw new Error('incomplete')
  return a
}

describe('why a house fails', () => {
  test('does not say the rent leaves nothing when it leaves less than my minimum', () => {
    const a = run(44_059, { rent: 1_400, minMonthlyProfit: 600 })
    expect(a.expected.newLoan).toBe(0)
    expect(failureText('rent_cannot_carry', a)).toMatch(/^Even with no loan, the rent leaves \$\d+ a month\. Your minimum is \$600\.$/)
    expect(passLine(a)).toMatch(/minimum profit/)
    expect(limitWhy('cashFlow', a.expected.cashFlowLimit)).toMatch(/No loan/)
  })

  test('says the rent leaves nothing when it does', () => {
    expect(failureText('rent_cannot_carry', run(44_059, { rent: 400 }))).toBe('After expenses, the rent leaves nothing to carry a loan.')
  })

  test('blames the rent, not the missing second loan, when no price can work', () => {
    for (const secondKind of ['none', 'gap'] as const) expect(passLine(run(44_059, { rent: 600, secondKind }))).toMatch(/rent/)
    expect(passLine(run(60_000, { secondKind: 'none' }))).toMatch(/second loan/)
    expect(passLine(run(60_000, { arv: 60_000 }))).not.toMatch(/rent/)
  })
})

test('the second loan is only said to cover the payments when it does', () => {
  const holds = run(44_059, { secondHoldsReserve: true })
  expect(explainedMeans('secondLoan', holds.inputs, holds.expected)).toMatch(/monthly payments/)
  const cannot = run(44_059, { secondHoldsReserve: true, secondRate: 0.6, monthsToRefinance: 24 })
  expect(cannot.expected.reserveCannotBeBorrowed).toBe(true)
  expect(explainedMeans('secondLoan', cannot.inputs, cannot.expected)).not.toMatch(/monthly payments/)
})

test('clear checks never promise an offer on a house whose numbers fail', () => {
  const [good, bad] = [run(44_059, { secondHoldsReserve: true }), run(200_000, { rent: 400 })]
  expect([good.verdict, bad.verdict]).toEqual(['go', 'pass'])
  expect(checksLine(0, 2, good)).toEqual({ title: 'Ready for an offer', line: '2 more to finish before you close.' })
  expect(checksLine(0, 2, bad)).toEqual({ title: 'Clear so far', line: 'But the numbers say Pass, so this is not ready for an offer.' })
  expect(checksLine(0, 0, bad)).toEqual({ title: 'Every check is clear', line: 'But the numbers say Pass, so this is not ready for an offer.' })
  expect(checksLine(3, 2, good).title).toBe('3 still open')
})
