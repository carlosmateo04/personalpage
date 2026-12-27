import { describe, expect, test } from 'vitest'
import { assess } from '@/engine'
import {
  FIGURES,
  applyWhatIf,
  assessDeal,
  figureOrigin,
  newDeal,
  openFacts,
  setFigure,
  stepDone,
  toDraftInputs,
  type Deal,
} from './deal'
import { demoDeal } from './demo'
import { defaultSettings } from './settings'

const today = '2026-12-27'
const settings = defaultSettings()
const blank = () => newDeal({ id: 'abc', address: '1 Test St', area: 'baltimore_city' }, settings, today)

/** A deal with every fact confirmed, so single facts can be taken away one at a time. */
function confirmed(): Deal {
  let d: Deal = { ...demoDeal(80_000, today), isDemo: false, photoIds: ['p1'], lenderPermission: 'yes' }
  d = setFigure(d, 'arvMiddle', 270_000, 'renovated_sales', today)
  d = setFigure(d, 'rentMiddle', 2_300, 'comparable_rentals', today)
  d = setFigure(d, 'renovation', 45_000, 'signed_bid', today)
  d = setFigure(d, 'taxesMonthly', 270, 'tax_record', today)
  d = setFigure(d, 'insuranceMonthly', 110, 'quote', today)
  const quoted = { lender: 'A lender', status: 'quoted' as const, date: today }
  d = { ...d, loans: { first: quoted, second: quoted, refinance: quoted } }
  const checks = Object.fromEntries(
    Object.keys(d.checks).map((id) => [id, { status: 'clear' as const, note: '', date: today }]),
  ) as Deal['checks']
  return { ...d, checks }
}

describe('a new deal', () => {
  test('starts with unknown facts missing, not zero', () => {
    const d = blank()
    for (const key of ['price', 'arvMiddle', 'rentMiddle', 'renovation', 'taxesMonthly', 'insuranceMonthly'] as const)
      expect(d.figures[key].value).toBeNull()
    const a = assessDeal(d, settings)
    expect(a.status).toBe('incomplete')
  })

  test('labels planning defaults as defaults, with a date', () => {
    const f = blank().figures.contingencyPct
    expect(f).toEqual({ value: 0.15, source: 'default', date: today })
    expect(figureOrigin(blank(), 'contingencyPct').confidence).toBe('default')
  })

  test('has every figure the app knows about', () => {
    expect(Object.keys(blank().figures).sort()).toEqual([...FIGURES].sort())
  })
})

describe('the demo deals', () => {
  test('are labelled demo and reproduce the worked example', () => {
    const d = demoDeal(80_000, today)
    expect(d.isDemo).toBe(true)
    const a = assessDeal(d, settings)
    if (a.status !== 'complete') throw new Error(a.missing.join())
    expect(Math.round(a.expected.leftOver)).toBe(2_777)
    expect(Math.round(a.stress.shortfall)).toBe(38_089)
  })
})

describe('turning a deal into calculator inputs', () => {
  test('uses the low value when I choose to decide with it', () => {
    let d = setFigure(demoDeal(80_000, today), 'arvLow', 240_000, 'renovated_sales', today)
    d = { ...d, arvBasis: 'low' }
    expect(toDraftInputs(d, settings).arv).toBe(240_000)
  })

  test('never falls back to the high value', () => {
    let d = setFigure(blank(), 'arvHigh', 300_000, 'renovated_sales', today)
    expect(toDraftInputs(d, settings).arv).toBeNull()
    d = setFigure(d, 'rentHigh', 3_000, 'comparable_rentals', today)
    expect(toDraftInputs(d, settings).rent).toBeNull()
  })

  test("adds up the timeline and respects the lender's waiting period", () => {
    let d = blank()
    d = setFigure(d, 'monthsRenovation', 8, 'contractor', today)
    d = setFigure(d, 'monthsLicensing', 1, 'default', today)
    d = setFigure(d, 'monthsTenant', 1, 'default', today)
    d = setFigure(d, 'monthsWaiting', 6, 'default', today)
    expect(toDraftInputs(d, settings).monthsToRefinance).toBe(10)
  })

  test('takes the minimum profit from my settings', () => {
    expect(toDraftInputs(blank(), { ...settings, minMonthlyProfit: 200 }).minMonthlyProfit).toBe(200)
  })
})

describe('facts that still need confirming', () => {
  test('none when everything is confirmed, and the deal can reach Go', () => {
    const d = confirmed()
    expect(openFacts(d)).toEqual([])
    const roomy = {
      ...settings,
      limits: { ...settings.limits, monthlyFromMe: 2_000, totalFromMe: 20_000, stressReserve: 40_000 },
    }
    const a = assessDeal(d, roomy)
    expect(a.status === 'complete' && a.verdict).toBe('go')
  })

  test.each([
    ['photos', (d: Deal): Deal => ({ ...d, photoIds: [] })],
    ['value', (d: Deal): Deal => setFigure(d, 'arvMiddle', 270_000, 'guess', today)],
    ['rent', (d: Deal): Deal => setFigure(d, 'rentMiddle', 2_300, 'what_if', today)],
    ['renovation', (d: Deal): Deal => setFigure(d, 'renovation', 45_000, 'guess', today)],
    ['taxes', (d: Deal): Deal => setFigure(d, 'taxesMonthly', 270, 'guess', today)],
    ['insurance', (d: Deal): Deal => setFigure(d, 'insuranceMonthly', 110, 'guess', today)],
    ['first_loan_terms', (d: Deal): Deal => ({ ...d, loans: { ...d.loans, first: { ...d.loans.first, status: 'unverified' } } })],
    ['second_loan_terms', (d: Deal): Deal => ({ ...d, loans: { ...d.loans, second: { ...d.loans.second, status: 'unverified' } } })],
    ['refinance_terms', (d: Deal): Deal => ({ ...d, loans: { ...d.loans, refinance: { ...d.loans.refinance, status: 'unverified' } } })],
    ['check:ground_rent', (d: Deal): Deal => ({ ...d, checks: { ...d.checks, ground_rent: { status: 'not_checked', note: '', date: today } } })],
    ['check:lead', (d: Deal): Deal => ({ ...d, checks: { ...d.checks, lead: { status: 'needs_person', note: '', date: today } } })],
    ['check:lead', (d: Deal): Deal => ({ ...d, checks: { ...d.checks, lead: { status: 'problem', note: '', date: today } } })],
  ])('%s is named when it is not confirmed', (fact, change) => {
    expect(openFacts(change(confirmed()))).toEqual([fact])
  })

  test('title search, inspection and lender approval do not block an offer', () => {
    const d = confirmed()
    const checks = { ...d.checks, title_search: { status: 'not_checked' as const, note: '', date: today } }
    expect(openFacts({ ...d, checks })).toEqual([])
  })

  test('second loan terms are not asked for when there is no second loan', () => {
    const d = confirmed()
    const loans = { ...d.loans, second: { ...d.loans.second, status: 'unverified' as const } }
    expect(openFacts({ ...d, secondKind: 'none', loans })).toEqual([])
  })
})

describe('where a figure came from', () => {
  test('is its own source for facts about the house', () => {
    const d = setFigure(blank(), 'renovation', 45_000, 'signed_bid', '2026-11-02')
    expect(figureOrigin(d, 'renovation')).toEqual({ source: 'signed_bid', confidence: 'confirmed', date: '2026-11-02' })
  })

  test("is the lender's quote for loan terms", () => {
    const d = blank()
    const first = { lender: 'Harbor Lending', status: 'quoted' as const, date: '2026-12-01' }
    expect(figureOrigin({ ...d, loans: { ...d.loans, first } }, 'firstRate')).toEqual({
      source: 'quoted',
      confidence: 'confirmed',
      date: '2026-12-01',
      lender: 'Harbor Lending',
    })
  })
})

describe('what-if sliders', () => {
  test('change the answer without changing the deal', () => {
    const d = demoDeal(150_000, today)
    const inputs = { ...toDraftInputs(d, settings), ...{ price: 80_000 } }
    const a = assess({ inputs, limits: settings.limits, permission: 'yes', open: [] })
    expect(a.status === 'complete' && Math.round(a.expected.leftOver)).toBe(2_777)
    expect(d.figures.price.value).toBe(150_000)
  })

  test('kept numbers are saved as my offer or as what-ifs, never as confirmed facts', () => {
    const d = applyWhatIf(confirmed(), { price: 78_000, renovation: 50_000, rent: 2_250, refiRate: 0.075 }, today)
    expect(d.figures.price).toEqual({ value: 78_000, source: 'my_offer', date: today })
    expect(d.figures.renovation).toEqual({ value: 50_000, source: 'what_if', date: today })
    expect(d.figures.rentMiddle).toEqual({ value: 2_250, source: 'what_if', date: today })
    expect(d.figures.refiRate.value).toBe(0.075)
    expect(d.loans.refinance.status).toBe('unverified')
    expect(openFacts(d).sort()).toEqual(['refinance_terms', 'renovation', 'rent'])
  })

  test('leaves untouched numbers and their sources alone', () => {
    const before = confirmed()
    const d = applyWhatIf(before, { price: 78_000, renovation: 45_000, rent: 2_300, refiRate: 0.07 }, today)
    expect(d.figures.renovation).toEqual(before.figures.renovation)
    expect(d.loans).toEqual(before.loans)
  })

  test('changes the low figure when that is the one deciding', () => {
    let d = setFigure(confirmed(), 'rentLow', 2_100, 'comparable_rentals', today)
    d = applyWhatIf({ ...d, rentBasis: 'low' }, { price: 80_000, renovation: 45_000, rent: 2_050, refiRate: 0.07 }, today)
    expect(d.figures.rentLow.value).toBe(2_050)
    expect(d.figures.rentMiddle.value).toBe(2_300)
  })
})

describe('steps on the path', () => {
  test('fill in when their figures are known', () => {
    let d = blank()
    expect(stepDone(d, 'value', settings)).toBe(false)
    d = setFigure(d, 'price', 80_000, 'asking', today)
    d = setFigure(d, 'arvMiddle', 270_000, 'renovated_sales', today)
    expect(stepDone(d, 'value', settings)).toBe(true)
  })

  test('that only hold planning defaults wait until I have looked at them', () => {
    const d = blank()
    expect(stepDone(d, 'funding', settings)).toBe(false)
    expect(stepDone({ ...d, reviewed: ['funding'] }, 'funding', settings)).toBe(true)
  })

  test('checks are done only when nothing is open', () => {
    expect(stepDone(confirmed(), 'checks', settings)).toBe(true)
    expect(stepDone({ ...confirmed(), photoIds: [] }, 'checks', settings)).toBe(false)
  })

  test('checks stay open while the lender has not allowed the second loan', () => {
    expect(stepDone({ ...confirmed(), lenderPermission: 'not_confirmed' }, 'checks', settings)).toBe(false)
  })
})
