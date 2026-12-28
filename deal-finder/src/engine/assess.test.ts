import { describe, expect, test } from 'vitest'
import { workedExample } from './fixtures'
import { assess, highestPassingPrice, highestRenovation, type AssessRequest, type CompleteAssessment, type Limits } from './assess'
import type { DraftInputs, PlanInputs } from './types'

const roomy: Limits = { monthlyFromMe: 3_000, totalFromMe: 40_000, stressReserve: 40_000, lowestOfferPct: 0.25 }
const zero: Limits = { monthlyFromMe: 0, totalFromMe: 0, stressReserve: 0, lowestOfferPct: 0.25 }

function run(inputs: DraftInputs, over: Partial<AssessRequest> = {}): CompleteAssessment {
  const a = assess({ inputs, limits: roomy, permission: 'yes', open: [], ...over })
  if (a.status !== 'complete') throw new Error(`incomplete: ${a.missing.join(', ')}`)
  return a
}

describe('verdicts on the worked example', () => {
  test('$150,000 is Negotiate, and the highest price that returns all cash is about $82,480', () => {
    const a = run(workedExample(150_000))
    expect(a.verdict).toBe('negotiate')
    expect(a.failures).toContain('short_at_refinance')
    expect(a.highestPriceReturningCash).toBe(82_483)
  })

  test('$80,000 passes the expected case', () => {
    const a = run(workedExample(80_000))
    expect(a.failures).toEqual([])
    expect(a.expected.leftOver).toBeGreaterThan(0)
  })

  test('$80,000 is Go when I can absorb the stress shortfall and everything is confirmed', () => {
    expect(run(workedExample(80_000)).verdict).toBe('go')
  })

  test('$80,000 is not Go with a $0 reserve limit, and shows the $38,089 shortfall', () => {
    const a = run(workedExample(80_000), { limits: { ...roomy, stressReserve: 0 } })
    expect(a.verdict).not.toBe('go')
    expect(a.failures).toEqual(['over_stress_reserve'])
    expect(Math.round(a.stress.shortfall)).toBe(38_089)
  })

  test('the negotiation price itself passes every test, and one dollar more does not', () => {
    const limits = { ...roomy, stressReserve: 0 }
    const a = run(workedExample(150_000), { limits })
    const price = a.fix!.price
    expect(price).toBe(46_905)
    expect(run({ ...workedExample(150_000), price }, { limits }).failures).toEqual([])
    expect(run({ ...workedExample(150_000), price: price + 1 }, { limits }).failures).not.toEqual([])
  })

  test('is Pass when the only price that works is below the lowest offer I would make', () => {
    const a = run(workedExample(150_000), { limits: { ...roomy, stressReserve: 0, lowestOfferPct: 0.4 }, askingPrice: 150_000 })
    expect(a.verdict).toBe('pass')
    expect(a.fix).toBeNull()
  })

  test('is Pass when no price works', () => {
    const a = run(workedExample(80_000, { rent: 700 }))
    expect(a.verdict).toBe('pass')
    expect(a.failures).toContain('rent_cannot_carry')
    expect(a.highestPriceReturningCash).toBeNull()
  })
})

describe('paying off the loans and getting my cash back are two questions', () => {
  test('at $90,000 the refinance clears both loans but does not return all of my cash', () => {
    const { expected } = run(workedExample(90_000))
    expect(expected.paysOffLoans).toBe(true)
    expect(Math.round(expected.leftOver)).toBe(-8_406)
  })

  test('at $150,000 it does not clear the loans', () => {
    expect(run(workedExample(150_000)).expected.paysOffLoans).toBe(false)
  })
})

describe('the two price ceilings', () => {
  test('the hopeful price is never below the one that also survives bad luck', () => {
    const limits = { ...roomy, monthlyFromMe: 2_500, totalFromMe: 25_000, stressReserve: 45_000 }
    const a = run(workedExample(100_000, { secondHoldsReserve: true }), { limits })
    expect(a.fix!.price).toBe(82_483)
    expect(a.highestPriceReturningCash).toBeGreaterThanOrEqual(a.fix!.price)
  })
})

describe('the highest price inside my limits', () => {
  test.each([25_000, 40_000, 60_000, 80_000])('does not depend on the $%i I am testing', (price) => {
    const a = run(workedExample(price), { limits: { ...zero, lowestOfferPct: 0 } })
    expect(a.best).toMatchObject({ price: 44_059, secondHoldsReserve: true })
    expect(a.fix!.price).toBe(Math.min(price, 44_059))
    expect(a.highestPriceReturningCash).toBeGreaterThanOrEqual(a.best!.price)
  })
})

describe('the lowest offer I would make', () => {
  test('is a share of the asking price, even after I plan with less', () => {
    const limits = { ...zero, lowestOfferPct: 0.4 }
    const inputs = workedExample(100_000, { secondHoldsReserve: true })
    expect(run(inputs, { limits }).fix?.price).toBe(44_059)
    expect(run(inputs, { limits, askingPrice: 150_000 }).fix).toBeNull()
    expect(run(inputs, { limits, askingPrice: 150_000 }).verdict).toBe('pass')
  })

  test('is unknown while the asking price is, so it rules out nothing', () => {
    for (const price of [60_000, 110_000, 200_000]) {
      const a = run(workedExample(price, { secondHoldsReserve: true }), { limits: zero })
      expect(a.best?.price, `at ${price}`).toBe(44_059)
      expect(a.verdict).toBe('negotiate')
    }
  })
})

describe('salary limits', () => {
  test('a limit set to the amount the app shows is not exceeded by hidden cents', () => {
    const { expected, stress } = run(workedExample(80_000))
    const limits = {
      ...roomy,
      monthlyFromMe: Math.round(expected.myMonthly),
      totalFromMe: Math.round(expected.myCash),
      stressReserve: Math.round(stress.shortfall),
    }
    expect(run(workedExample(80_000), { limits }).failures).toEqual([])
    expect(run(workedExample(80_000), { limits: { ...limits, totalFromMe: limits.totalFromMe - 1 } }).failures).toEqual([
      'over_total_limit',
    ])
  })

  test('a plan that needs my cash cannot pass while my limits are $0', () => {
    const a = run(workedExample(80_000), { limits: { ...roomy, monthlyFromMe: 0, totalFromMe: 0 } })
    expect(a.failures).toEqual(['over_monthly_limit', 'over_total_limit'])
    expect(a.verdict).not.toBe('go')
  })

  test('points to letting the second loan hold the reserve when that keeps me at $0', () => {
    const a = run(workedExample(60_000), { limits: { ...roomy, monthlyFromMe: 0, totalFromMe: 0 } })
    expect(a.verdict).toBe('negotiate')
    expect(a.fix).toEqual({ price: 60_000, secondKind: 'gap', secondHoldsReserve: true, changesPlan: true })
  })

  test('the suggested plan really does pass', () => {
    const limits = { ...roomy, monthlyFromMe: 0, totalFromMe: 0 }
    const a = run(workedExample(60_000), { limits })
    const again = run(workedExample(a.fix!.price, { secondHoldsReserve: a.fix!.secondHoldsReserve }), { limits })
    expect(again.failures).toEqual([])
  })

  test('offers no such change when there is no second loan to hold it', () => {
    const a = run(workedExample(80_000, { secondKind: 'none' }), { limits: zero })
    expect(a.verdict).toBe('pass')
    expect(a.fix).toBeNull()
  })
})

describe('permission for the second loan', () => {
  test('a second loan the first lender does not allow never reaches Go, at any price or limit', () => {
    for (const price of [1_000, 20_000, 80_000, 150_000]) {
      const a = run(workedExample(price), { permission: 'no' })
      expect(['pass', 'negotiate']).toContain(a.verdict)
      expect(a.failures).toContain('lender_forbids_second')
      // The only way on is a plan without that loan.
      if (a.fix) expect(a.fix.secondKind).toBe('none')
    }
  })

  test('a refused second loan is Pass when I cannot fund the down payment myself', () => {
    const a = run(workedExample(40_000), { permission: 'no', limits: zero })
    expect(a.verdict).toBe('pass')
    expect(a.fix).toBeNull()
  })

  test('a refused second loan points to paying the down payment myself when that passes', () => {
    const a = run(workedExample(80_000), { permission: 'no' })
    expect(a.verdict).toBe('negotiate')
    const { price, secondKind, secondHoldsReserve } = a.fix!
    expect(secondKind).toBe('none')
    expect(run(workedExample(price, { secondKind, secondHoldsReserve })).verdict).toBe('go')
  })

  test('is Check first until the lender has confirmed', () => {
    const a = run(workedExample(80_000), { permission: 'not_confirmed' })
    expect(a.verdict).toBe('check_first')
    expect(a.permissionOpen).toBe(true)
  })

  test('is not asked for when nothing else is borrowed', () => {
    const inputs = workedExample(80_000, { secondKind: 'none' })
    const a = run(inputs, { permission: 'no' })
    expect(a.failures).not.toContain('lender_forbids_second')
    expect(a.permissionOpen).toBe(false)
  })
})

describe('unconfirmed facts', () => {
  test('hold a working deal at Check first', () => {
    const a = run(workedExample(80_000), { open: ['photos'] })
    expect(a.verdict).toBe('check_first')
    expect(a.open).toEqual(['photos'])
  })

  test('do not hide that the numbers fail', () => {
    expect(run(workedExample(150_000), { open: ['photos'] }).verdict).toBe('negotiate')
  })
})

describe('missing values', () => {
  test('stay missing and are named, never read as zero', () => {
    const inputs: DraftInputs = { ...workedExample(80_000), rent: null, taxesMonthly: null }
    expect(assess({ inputs, limits: roomy, permission: 'yes', open: [] })).toEqual({
      status: 'incomplete',
      missing: ['rent', 'taxesMonthly'],
    })
  })

  test.each(['price', 'arv', 'rent', 'monthsToRefinance'] as (keyof PlanInputs)[])('%s of 0 counts as missing', (key) => {
    const a = assess({ inputs: { ...workedExample(80_000), [key]: 0 }, limits: roomy, permission: 'yes', open: [] })
    expect(a).toEqual({ status: 'incomplete', missing: [key] })
  })

  test('a renovation of $0 is a real answer', () => {
    expect(run(workedExample(80_000, { renovation: 0 })).status).toBe('complete')
  })

  test.each([NaN, Infinity, -5])('%s is never calculated with', (bad) => {
    const a = assess({ inputs: { ...workedExample(80_000), renovation: bad }, limits: roomy, permission: 'yes', open: [] })
    expect(a).toEqual({ status: 'incomplete', missing: ['renovation'] })
  })

  test('second loan terms are not needed when there is no second loan', () => {
    const inputs: DraftInputs = { ...workedExample(80_000), secondKind: 'none', secondRate: null, secondFeePct: null }
    expect(run(inputs).status).toBe('complete')
  })

  test('optional figures may stay unknown', () => {
    const inputs: DraftInputs = {
      ...workedExample(80_000),
      otherMonthly: null,
      firstExtensionPct: null,
      firstMaxPctOfArv: null,
    }
    expect(run(inputs).status).toBe('complete')
  })
})

describe('stress test', () => {
  const a = run(workedExample(80_000))

  test('shows the cash I would need if neither loan grows to cover the overrun', () => {
    expect(Math.round(a.stress.myCashIfLoansStayFixed)).toBe(32_673)
    expect(Math.round(a.stress.extraFromMe)).toBe(32_673 - 17_132)
  })
})

describe('refinance delayed six months', () => {
  test('costs six more monthly payments, plus the extension fee when it is known', () => {
    const a = run(workedExample(80_000, { firstExtensionPct: 0.01 }))
    expect(Math.round(a.delay.payments)).toBe(Math.round(1_730.378 * 6))
    expect(a.delay.extensionFee).toBeCloseTo(1_130, 6)
    expect(a.delay.leftOver).toBeCloseTo(a.expected.leftOver - a.delay.payments - 1_130, 6)
  })

  test('says the fee is unknown instead of calling it zero', () => {
    expect(run(workedExample(80_000)).delay.extensionFee).toBeNull()
  })
})

describe('refinance refused, so the house is sold', () => {
  test('pays selling costs and both loans first, then my cash', () => {
    const a = run(workedExample(80_000))
    // 270,000 - 8% selling costs - 130,175.26 owed = 118,224.74, then - 17,132.27 of my cash
    expect(Math.round(a.sale.afterPayoff)).toBe(118_225)
    expect(Math.round(a.sale.profit)).toBe(101_092)
    expect(a.sale.bringToClosing).toBe(0)
  })

  test('says what I must bring when the sale does not cover the loans', () => {
    const a = run(workedExample(150_000, { arv: 200_000 }))
    expect(a.sale.bringToClosing).toBeCloseTo(-a.sale.afterPayoff, 6)
    expect(a.sale.bringToClosing).toBeGreaterThan(0)
  })
})

describe('price search', () => {
  test('is safe because lowering the price never turns a passing plan into a failing one', () => {
    let seed = 7
    const random = (from: number, to: number) => {
      seed = (seed * 16_807) % 2_147_483_647
      return from + (seed / 2_147_483_647) * (to - from)
    }
    let passing = 0
    for (let n = 0; n < 400; n++) {
      const plan = workedExample(random(10_000, 200_000), {
        renovation: random(0, 90_000),
        arv: random(90_000, 350_000),
        rent: random(1_200, 3_200),
        monthsToRefinance: random(3, 14),
        firstPctOfPrice: random(0.6, 1),
        firstMaxPctOfArv: n % 3 === 0 ? random(0.4, 0.75) : null,
        firstFees: random(0, 3_000),
        secondHoldsReserve: n % 2 === 0,
        secondKind: n % 5 === 0 ? 'none' : 'gap',
      })
      if (run(plan).failures.length > 0) continue
      passing++
      for (const share of [0.9, 0.5, 0.1]) {
        expect(run({ ...plan, price: plan.price * share }).failures).toEqual([])
      }
    }
    expect(passing).toBeGreaterThan(30)
  })
})

describe('the most the repairs can cost', () => {
  const limits = { monthlyFromMe: 1_000, totalFromMe: 100_000, stressReserve: 100_000, lowestOfferPct: 0.25 }
  test('is the highest cost at which every test still passes at this price', () => {
    const inputs = workedExample(80_000)
    const most = highestRenovation(inputs, limits)!
    // At this price, as planned or with the second loan holding the payments.
    const works = (renovation: number) => {
      const a = run({ ...inputs, renovation }, { limits })
      return a.failures.length === 0 || a.best?.price! >= inputs.price
    }
    expect(works(most)).toBe(true)
    expect(works(most + 1)).toBe(false)
  })
  test('is unknown when the price is too high even for a house that needs nothing', () => {
    expect(highestRenovation(workedExample(400_000), limits)).toBeNull()
  })
})

describe('the most to pay', () => {
  test('is the highest price that passes every test, whether or not the price asked is lower', () => {
    const most = highestPassingPrice(workedExample(80_000), roomy)!
    expect(run(workedExample(most)).best?.price ?? most).toBe(most)
    expect(highestPassingPrice(workedExample(200_000), roomy)).toBe(most)
    expect(run(workedExample(most + 1)).best?.price).toBe(most)
  })
  test('is unknown when no price works', () => {
    expect(highestPassingPrice(workedExample(80_000, { rent: 700 }), roomy)).toBeNull()
  })
})
