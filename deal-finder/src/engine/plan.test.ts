import { describe, expect, test } from 'vitest'
import { workedExample } from './fixtures'
import { evaluatePlan, loanForPayment, monthlyPayment } from './plan'
import { stressed } from './scenarios'

const dollars = (n: number) => Math.round(n)

describe('worked example at $150,000', () => {
  const r = evaluatePlan(workedExample(150_000))

  test.each([
    ['hard money loan', r.firstLoan, 172_500],
    ['down payment loan', r.secondLoan, 31_392],
    ['total payoff of both loans', r.payoff, 203_892],
    ['monthly carrying cost during renovation', r.carryMonthly, 2_491],
    ['payments plus contingency to fund', r.reserveNeeded, 21_697],
    ['loan allowed by value', r.valueLimit, 202_500],
    ['loan the rent can support', r.newLoan, 154_727],
    ['cash from refinance after costs', r.refinanceCash, 150_085],
    ['left over or short', r.leftOver, -75_504],
    ['monthly profit after reserves', r.monthlyProfit, 150],
    ['monthly loss if the full 75% of value were borrowed', r.profitAtValueLimit, -168],
  ])('%s', (_name, actual, expected) => {
    expect(dollars(actual)).toBe(expected)
  })
})

describe('worked example at $80,000', () => {
  const r = evaluatePlan(workedExample(80_000))

  test.each([
    ['hard money loan', r.firstLoan, 113_000],
    ['down payment loan', r.secondLoan, 17_175],
    ['total payoff of both loans', r.payoff, 130_175],
    ['monthly carrying cost during renovation', r.carryMonthly, 1_730],
    ['payments plus contingency to fund', r.reserveNeeded, 17_132],
    ['loan allowed by value', r.valueLimit, 202_500],
    ['loan the rent can support', r.newLoan, 154_727],
    ['cash from refinance after costs', r.refinanceCash, 150_085],
    ['left over or short', r.leftOver, 2_777],
    ['monthly profit after reserves', r.monthlyProfit, 150],
  ])('%s', (_name, actual, expected) => {
    expect(dollars(actual)).toBe(expected)
  })

  test('the payments and contingency that no loan covers are my cash', () => {
    expect(dollars(r.myCash)).toBe(17_132)
    expect(r.myCashAtClosing).toBeCloseTo(0, 6)
    expect(dollars(r.myMonthly)).toBe(1_730)
  })
})

describe('worked example under stress at $80,000', () => {
  const inputs = stressed(workedExample(80_000))
  const r = evaluatePlan(inputs)

  test('moves the five inputs the way the plan asks', () => {
    expect(inputs.renovation).toBeCloseTo(54_000, 6)
    expect(inputs.monthsToRefinance).toBeCloseTo(9, 6)
    expect(inputs.rent).toBeCloseTo(2_185, 6)
    expect(inputs.arv).toBeCloseTo(256_500, 6)
    expect(inputs.refiRate).toBeCloseTo(0.08, 6)
  })

  test('supports a loan of $129,664', () => expect(dollars(r.newLoan)).toBe(129_664))
  test('is short $38,089', () => expect(dollars(r.leftOver)).toBe(-38_089))
})

describe('which limit decides the new loan', () => {
  test('cash flow, in the worked example', () => {
    expect(evaluatePlan(workedExample(80_000)).bindingLimit).toBe('cashFlow')
  })

  test('value, when the house is worth little compared with its rent', () => {
    const r = evaluatePlan(workedExample(80_000, { arv: 120_000 }))
    expect(r.bindingLimit).toBe('value')
    expect(r.newLoan).toBeCloseTo(90_000, 6)
    expect(r.monthlyProfit).toBeGreaterThan(150)
  })

  test('coverage, when the lender wants more income than my own minimum does', () => {
    const r = evaluatePlan(workedExample(80_000, { minMonthlyProfit: 0, refiMinCoverage: 1.4 }))
    expect(r.bindingLimit).toBe('coverage')
    expect(r.coverage).toBeCloseTo(1.4, 6)
  })

  test('no loan at all when the rent cannot even reach my minimum profit', () => {
    const r = evaluatePlan(workedExample(80_000, { rent: 500 }))
    expect(r.newLoan).toBe(0)
    expect(r.newPayment).toBe(0)
    expect(r.coverage).toBeNull()
    expect(r.monthlyProfit).toBeLessThan(150)
    expect(r.refinanceCash).toBe(0)
  })
})

describe('who funds the plan', () => {
  test('sources equal uses in every arrangement', () => {
    const arrangements = [
      {},
      { secondHoldsReserve: true },
      { secondKind: 'none' as const },
      { firstPctOfPrice: 1 },
      { firstPctOfRenovation: 0.5 },
      { firstMaxPctOfArv: 0.4 },
      { firstFees: 1_500 },
    ]
    for (const a of arrangements) {
      const r = evaluatePlan(workedExample(80_000, a))
      expect(r.firstLoan + r.secondLoan + r.myCash).toBeCloseTo(r.totalUses, 4)
    }
  })

  test('a second loan that holds the reserve leaves nothing for me to pay', () => {
    const r = evaluatePlan(workedExample(80_000, { secondHoldsReserve: true }))
    expect(r.myCash).toBeCloseTo(0, 6)
    expect(r.myMonthly).toBeCloseTo(0, 6)
    // 16,660 to close + 6 months x (1,130 + 400) + 6,750 contingency = 32,590,
    // divided by (1 - 3% fee - 6 months of 14% interest) = 0.90
    expect(dollars(r.secondLoan)).toBe(dollars(32_590 / 0.9))
  })

  test('says so when the second loan is too expensive to hold its own reserve', () => {
    const r = evaluatePlan(
      workedExample(80_000, { secondHoldsReserve: true, secondRate: 0.6, secondFeePct: 0.1, monthsToRefinance: 24 }),
    )
    expect(r.reserveCannotBeBorrowed).toBe(true)
    expect(r.myCashDuringRenovation).toBeGreaterThan(0)
    expect(Number.isFinite(r.secondLoan)).toBe(true)
  })

  test('without a second loan, the down payment and closing costs are my cash', () => {
    const r = evaluatePlan(workedExample(80_000, { secondKind: 'none' }))
    expect(r.secondLoan).toBe(0)
    expect(r.secondFee).toBe(0)
    // 12,000 down + 2,400 closing + 2,260 points
    expect(dollars(r.myCashAtClosing)).toBe(16_660)
    expect(r.myCash).toBeCloseTo(16_660 + r.reserveNeeded, 6)
  })

  test("the first lender's cap on after-repair value moves the gap to the second loan", () => {
    const r = evaluatePlan(workedExample(80_000, { firstMaxPctOfArv: 0.4 }))
    expect(r.firstLoan).toBeCloseTo(108_000, 6)
    expect(r.downPayment).toBeCloseTo(17_000, 6)
  })

  test('keeps the loans fixed when asked, so an overrun lands on me', () => {
    const base = evaluatePlan(workedExample(80_000))
    const r = evaluatePlan(stressed(workedExample(80_000)), { first: base.firstLoan, second: base.secondLoan })
    expect(r.firstLoan).toBe(base.firstLoan)
    expect(r.secondLoan).toBe(base.secondLoan)
    // 9,000 overrun + 8,100 contingency + 9 months x 1,730.38
    expect(dollars(r.myCash)).toBe(32_673)
  })
})

describe('the one loan I need', () => {
  test('pays back everything once its own costs are taken out', () => {
    const r = evaluatePlan(workedExample(150_000))
    expect(r.loanNeeded * (1 - 0.03)).toBeCloseTo(r.totalToPayBack, 6)
    expect(r.loanNeeded).toBeGreaterThan(r.newLoan)
  })
})

describe('other monthly costs', () => {
  test('ground rent lowers the loan the rent can support', () => {
    const without = evaluatePlan(workedExample(80_000))
    const withGroundRent = evaluatePlan(workedExample(80_000, { otherMonthly: 10 }))
    expect(without.newLoan - withGroundRent.newLoan).toBeCloseTo(loanForPayment(10, 0.07, 30), 4)
  })
})

describe('loan payments', () => {
  test('a $100,000 loan at 7% for 30 years costs $665.30 a month', () => {
    expect(monthlyPayment(100_000, 0.07, 30)).toBeCloseTo(665.3, 2)
  })
  test('works at a 0% rate', () => {
    expect(monthlyPayment(36_000, 0, 30)).toBeCloseTo(100, 6)
    expect(loanForPayment(100, 0, 30)).toBeCloseTo(36_000, 6)
  })
  test('payment and loan size are inverses', () => {
    expect(loanForPayment(monthlyPayment(123_456, 0.0825, 30), 0.0825, 30)).toBeCloseTo(123_456, 4)
  })
})

describe('when the rent cannot carry any loan', () => {
  test('the limits stop at zero instead of going negative', () => {
    const r = evaluatePlan(workedExample(80_000, { rent: 500 }))
    expect(r.coverageLimit).toBe(0)
    expect(r.cashFlowLimit).toBe(0)
    expect(r.newLoan).toBe(0)
  })
})
