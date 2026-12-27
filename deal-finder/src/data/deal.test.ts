import { describe, expect, test } from 'vitest'
import { assess } from '@/engine'
import {
  FIGURES,
  applyWhatIf,
  assessDeal,
  changeFunding,
  changeLender,
  keepLender,
  chooseSource,
  figureOrigin,
  newDeal,
  openFacts,
  ownAssumptions,
  setFigure,
  stepDone,
  toDraftInputs,
  typeFigure,
  type Deal,
  type SourceId,
} from './deal'
import { demoDeal } from './demo'
import { defaultSettings } from './settings'

const today = '2026-12-27'
const later = '2027-01-15'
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
  d = setFigure(d, 'otherMonthly', 0, 'guess', today)
  d = setFigure(d, 'holdingMonthly', 400, 'bills', today)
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
    ['holding', (d: Deal): Deal => setFigure(d, 'holdingMonthly', 400, 'guess', today)],
    ['other', (d: Deal): Deal => setFigure(d, 'otherMonthly', null, 'default', today)],
    ['value', (d: Deal): Deal => setFigure(d, 'arvHigh', 260_000, 'renovated_sales', today)],
    ['rent', (d: Deal): Deal => setFigure(d, 'rentLow', 2_400, 'comparable_rentals', today)],
    ['first_loan_terms', (d: Deal): Deal => ({ ...d, loans: { ...d.loans, first: { ...d.loans.first, status: 'unverified' } } })],
    ['second_loan_terms', (d: Deal): Deal => ({ ...d, loans: { ...d.loans, second: { ...d.loans.second, status: 'unverified' } } })],
    ['refinance_terms', (d: Deal): Deal => ({ ...d, loans: { ...d.loans, refinance: { ...d.loans.refinance, status: 'unverified' } } })],
    ['check:ground_rent', (d: Deal): Deal => ({ ...d, checks: { ...d.checks, ground_rent: { status: 'not_checked', note: '', date: today } } })],
    [
      'check:refinance_lender',
      (d: Deal): Deal => ({ ...d, checks: { ...d.checks, refinance_lender: { status: 'not_checked', note: '', date: today } } }),
    ],
    ['check:lead', (d: Deal): Deal => ({ ...d, checks: { ...d.checks, lead: { status: 'needs_person', note: '', date: today } } })],
    ['problem:lead', (d: Deal): Deal => ({ ...d, checks: { ...d.checks, lead: { status: 'problem', note: '', date: today } } })],
    [
      'problem:title_search',
      (d: Deal): Deal => ({ ...d, checks: { ...d.checks, title_search: { status: 'problem', note: '', date: today } } }),
    ],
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

  test('an invented rent never shows Go on the strength of the lease it replaced', () => {
    const roomy = { ...settings, limits: { ...settings.limits, monthlyFromMe: 2_000, totalFromMe: 20_000, stressReserve: 40_000 } }
    const live = (moves: Parameters<typeof applyWhatIf>[1]) => {
      const a = assessDeal(applyWhatIf(confirmed(), moves, today), roomy)
      return a.status === 'complete' && a.verdict
    }
    expect(live({})).toBe('go')
    expect(live({ price: 78_000 })).toBe('go')
    expect(live({ rent: 3_300 })).toBe('check_first')
    expect(live({ refiRate: 0.06 })).toBe('check_first')
  })

  test('can change what the down payment loan covers', () => {
    expect(applyWhatIf(confirmed(), { secondHoldsReserve: true }, today).secondHoldsReserve).toBe(true)
    const without = applyWhatIf(confirmed(), { secondKind: 'none' }, today)
    expect(without.secondKind).toBe('none')
    expect(without.lenderPermission).toBe('not_confirmed')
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

describe('typing over a number', () => {

  test('a confirmed source does not carry over to the new number', () => {
    const before = confirmed()
    const d = typeFigure(before, 'renovation', 30_000, later, before.figures.renovation)
    expect(d.figures.renovation).toEqual({ value: 30_000, source: 'guess', date: later })
    expect(openFacts(d)).toEqual(['renovation'])
  })

  test('typing the old number again brings its source and date back', () => {
    const before = confirmed()
    const settled = before.figures.renovation
    const d = typeFigure(typeFigure(before, 'renovation', 4_500, later, settled), 'renovation', 45_000, later, settled)
    expect(d.figures.renovation).toEqual(settled)
  })

  test('a source picked while the box was empty stays for the number typed next', () => {
    const empty = setFigure(blank(), 'renovation', null, 'signed_bid', today)
    let d = typeFigure(empty, 'renovation', 4, today, empty.figures.renovation)
    d = typeFigure(d, 'renovation', 45_000, today, empty.figures.renovation)
    expect(d.figures.renovation.source).toBe('signed_bid')
  })

  test('a planning default I type over becomes my guess', () => {
    const d = typeFigure(blank(), 'vacancyPct', 0.05, today, blank().figures.vacancyPct)
    expect(d.figures.vacancyPct.source).toBe('guess')
  })

  test("a new loan term is not the lender's quote any more", () => {
    const before = confirmed()
    const d = typeFigure(before, 'refiRate', 0.05, later, before.figures.refiRate)
    expect(d.loans.refinance).toEqual({ lender: 'A lender', status: 'unverified', date: later })
    expect(d.loans.first).toEqual(before.loans.first)
  })

  test('typing a loan term back brings the quote back, unless the lender or another term changed', () => {
    const agreed = confirmed()
    const type = (d: Deal, key: 'refiRate' | 'refiMaxLtv', value: number) =>
      typeFigure(d, key, value, later, agreed.figures[key], agreed)
    const changed = type(agreed, 'refiRate', 0.08)
    expect(changed.loans.refinance.status).toBe('unverified')
    expect(type(changed, 'refiRate', 0.07).loans).toEqual(agreed.loans)
    expect(type(type(changed, 'refiMaxLtv', 0.7), 'refiRate', 0.07).loans.refinance.status).toBe('unverified')
    const elsewhere = changeLender(changed, 'refinance', 'NewBank', later)
    expect(type(elsewhere, 'refiRate', 0.07).loans.refinance.status).toBe('unverified')
  })

  test('the same number changes nothing', () => {
    const before = confirmed()
    expect(typeFigure(before, 'refiRate', 0.07, later, before.figures.refiRate)).toBe(before)
  })
})

describe('the asking price', () => {
  test('is kept when I plan with a lower offer', () => {
    let d = setFigure(blank(), 'price', 150_000, 'asking', today)
    d = typeFigure(d, 'price', 44_000, today, d.figures.price)
    expect(d.figures.price).toEqual({ value: 44_000, source: 'my_offer', date: today })
    expect(d.askingPrice).toBe(150_000)
    expect(applyWhatIf(d, { price: 40_000 }, today).askingPrice).toBe(150_000)
  })

  test('stays when I enter it, go back to my offer and then type my offer', () => {
    let d = typeFigure(blank(), 'price', 200_000, today, blank().figures.price)
    d = chooseSource(d, 'price', [], 'asking', today, blank())
    d = chooseSource(d, 'price', [], 'my_offer', today, blank())
    d = typeFigure(d, 'price', 120_000, today, d.figures.price)
    expect(d.askingPrice).toBe(200_000)
    expect(d.figures.price).toMatchObject({ value: 120_000, source: 'my_offer' })
  })

  test('is forgotten when my own offer was only marked as it by mistake', () => {
    const before = setFigure(blank(), 'price', 60_000, 'my_offer', today)
    const wrong = chooseSource(before, 'price', [], 'asking', today, before)
    expect(chooseSource(wrong, 'price', [], 'my_offer', today, before).askingPrice).toBeNull()
  })

  test('comes back when I tapped "Asking price" by mistake', () => {
    const asked = setFigure(blank(), 'price', 200_000, 'asking', today)
    const before = typeFigure(asked, 'price', 60_000, today, asked.figures.price)
    const wrong = chooseSource(before, 'price', [], 'asking', later, before)
    expect(wrong.askingPrice).toBe(60_000)
    const fixed = chooseSource(wrong, 'price', [], 'my_offer', later, before)
    expect(fixed.askingPrice).toBe(200_000)
    expect(fixed.figures.price).toMatchObject({ value: 60_000, source: 'my_offer' })
  })

  test('sets the floor for a realistic offer', () => {
    const strict = { ...settings, limits: { ...settings.limits, lowestOfferPct: 0.4 } }
    const at = (d: Deal) => {
      const a = assessDeal({ ...d, secondHoldsReserve: true }, strict)
      return a.status === 'complete' && a.verdict
    }
    const asking = setFigure(confirmed(), 'price', 100_000, 'asking', today)
    expect(at(asking)).toBe('negotiate')
    expect(at({ ...asking, askingPrice: 150_000 })).toBe('pass')
  })
})

describe('changing where the down payment comes from', () => {
  test('starts the new loan unverified, unnamed and not yet allowed', () => {
    const before = { ...confirmed(), checks: { ...confirmed().checks } }
    before.checks.lender_approval = { status: 'clear', note: 'Letter of Dec 3', date: today }
    const d = changeFunding(before, { secondKind: 'private' }, today)
    expect(d.secondKind).toBe('private')
    expect(d.loans.second).toEqual({ lender: '', status: 'unverified', date: today })
    expect(d.lenderPermission).toBe('not_confirmed')
    expect(d.checks.lender_approval).toEqual({ status: 'not_checked', note: 'Letter of Dec 3', date: today })
    expect(d.checks.refinance_lender.status).toBe('not_checked')
    expect(d.loans.first).toEqual(before.loans.first)
  })

  test('picking the same one again changes nothing', () => {
    const before = confirmed()
    expect(changeFunding(before, { secondKind: 'gap' }, today)).toBe(before)
  })

  test('tapping another one and back brings everything back', () => {
    const before = { ...confirmed(), lenderPermission: 'no' as const }
    const away = changeFunding(before, { secondKind: 'seller' }, today, before)
    expect(away.lenderPermission).toBe('not_confirmed')
    expect(changeFunding(away, { secondKind: 'gap' }, today, before)).toEqual(before)
  })

  test('never wipes a refusal that was written down', () => {
    const before = confirmed()
    before.checks = { ...before.checks, lender_approval: { status: 'problem', note: 'Refused in writing', date: today } }
    const d = changeFunding(before, { secondKind: 'seller' }, today)
    expect(d.checks.lender_approval).toEqual(before.checks.lender_approval)
  })

  test('without a second loan there is nobody to ask again about what it covers', () => {
    const before = { ...confirmed(), secondKind: 'none' as const, secondHoldsReserve: true }
    before.checks = { ...before.checks, lender_approval: { status: 'clear', note: '', date: today } }
    const d = applyWhatIf(before, { price: 70_000, secondKind: 'none', secondHoldsReserve: false }, today)
    expect(d.figures.price.value).toBe(70_000)
    expect(d.checks).toEqual(before.checks)
  })

  test('asks the lenders again when the second loan starts to cover the monthly payments', () => {
    const before = confirmed()
    before.checks = { ...before.checks, lender_approval: { status: 'clear', note: '', date: today } }
    for (const d of [
      changeFunding(before, { secondHoldsReserve: true }, today),
      applyWhatIf(before, { secondHoldsReserve: true }, today),
    ]) {
      expect(d.checks.lender_approval.status).toBe('not_checked')
      expect(d.checks.refinance_lender.status).toBe('not_checked')
      expect(d.lenderPermission).toBe('yes')
      expect(d.loans.second).toEqual(before.loans.second)
    }
  })
})

describe('a different lender', () => {
  const approved = () => {
    const d = confirmed()
    return { ...d, checks: { ...d.checks, lender_approval: { status: 'clear' as const, note: '', date: today } } }
  }

  test('for the first loan has not said yes to anything', () => {
    const d = changeLender(approved(), 'first', 'OtherCo', today)
    expect(d.loans.first).toEqual({ lender: 'OtherCo', status: 'unverified', date: today })
    expect(d.lenderPermission).toBe('not_confirmed')
    expect(d.checks.lender_approval.status).toBe('not_checked')
    expect(d.checks.refinance_lender.status).toBe('clear')
  })

  test('for the refinance must be asked about this house', () => {
    const d = changeLender(approved(), 'refinance', 'NewBank', today)
    expect(d.loans.refinance.status).toBe('unverified')
    expect(d.checks.refinance_lender.status).toBe('not_checked')
    expect(d.lenderPermission).toBe('yes')
  })

  test('is not assumed when I put the old name back', () => {
    const before = approved()
    const typo = changeLender(before, 'first', 'A lenderx', later)
    expect(keepLender(typo, before, 'first', 'A lender')).toEqual(before)
    // Terms I changed in between are not this lender's quote.
    const changed = typeFigure(typo, 'firstRate', 0.13, later, typo.figures.firstRate)
    const back = keepLender(changed, before, 'first', 'A lender')
    expect(back.loans.first).toEqual({ lender: 'A lender', status: 'unverified', date: later })
    expect(back.lenderPermission).toBe('yes')
    expect(back.checks).toEqual(before.checks)
  })

  test('is not assumed when I name a lender for the first time', () => {
    const d = approved()
    const unnamed = { ...d, loans: { ...d.loans, first: { ...d.loans.first, lender: '' } } }
    const named = changeLender(unnamed, 'first', 'HardCo', today)
    expect(named.loans.first).toEqual({ ...d.loans.first, lender: 'HardCo' })
    expect(named.lenderPermission).toBe('yes')
    // Terms typed back after that are still the ones this lender quoted.
    const changed = typeFigure(named, 'firstRate', 0.13, later, unnamed.figures.firstRate, unnamed)
    expect(changed.loans.first.status).toBe('unverified')
    const back = typeFigure(changed, 'firstRate', unnamed.figures.firstRate.value, later, unnamed.figures.firstRate, unnamed)
    expect(back.loans.first).toEqual(named.loans.first)
  })
})

describe('where a range of figures comes from', () => {
  const others = ['arvLow', 'arvHigh'] as const
  const range = (low: SourceId) => {
    const d = setFigure(setFigure(confirmed(), 'arvMiddle', 290_000, 'guess', today), 'arvLow', 270_000, low, today)
    return setFigure(d, 'arvHigh', null, 'default', today)
  }

  test('a list of sales covers the low and high figure too', () => {
    const before = range('guess')
    const d = chooseSource(before, 'arvMiddle', others, 'renovated_sales', later, before)
    expect(d.figures.arvLow).toEqual({ value: 270_000, source: 'renovated_sales', date: later })
    // A high figure typed next comes from the same list.
    expect(typeFigure(d, 'arvHigh', 310_000, later, d.figures.arvHigh).figures.arvHigh.source).toBe('renovated_sales')
  })

  test('correcting it back to a guess turns none of them into sales', () => {
    const before = range('guess')
    const wrong = chooseSource(before, 'arvMiddle', others, 'renovated_sales', later, before)
    expect(chooseSource(wrong, 'arvMiddle', others, 'guess', later, before).figures).toEqual({
      ...before.figures,
      arvMiddle: { value: 290_000, source: 'guess', date: later },
    })
    // The same on a later visit, when the list was already saved.
    expect(chooseSource(wrong, 'arvMiddle', others, 'guess', later, wrong).figures.arvLow.source).toBe('guess')
  })

  test('never replaces a better source', () => {
    const before = range('appraisal')
    const d = chooseSource(before, 'arvMiddle', others, 'renovated_sales', later, before)
    expect(d.figures.arvLow).toEqual(before.figures.arvLow)
  })

  test('a number typed after the list was chosen is a guess once the list is gone', () => {
    const before = range('guess')
    let d = chooseSource(before, 'arvMiddle', others, 'renovated_sales', later, before)
    d = typeFigure(d, 'arvHigh', 310_000, later, d.figures.arvHigh)
    expect(chooseSource(d, 'arvMiddle', others, 'agent', later, before).figures.arvHigh.source).toBe('guess')
  })
})

describe('planning numbers I chose myself', () => {
  test('are named next to the starting number they replaced', () => {
    const d = typeFigure(confirmed(), 'vacancyPct', 0.05, today, confirmed().figures.vacancyPct)
    expect(openFacts(d)).toEqual([])
    expect(ownAssumptions(d, settings)).toEqual([{ figure: 'vacancyPct', value: 0.05, usual: 0.08 }])
    expect(ownAssumptions(confirmed(), settings)).toEqual([])
  })

  test('are the ones I changed on this house, whatever my starting numbers are now', () => {
    const now = { ...settings, defaults: { ...settings.defaults, vacancyPct: 0.05 } }
    expect(ownAssumptions(confirmed(), now)).toEqual([])
    const d = typeFigure(confirmed(), 'vacancyPct', 0.05, today, confirmed().figures.vacancyPct)
    expect(ownAssumptions(d, now)).toEqual([{ figure: 'vacancyPct', value: 0.05, usual: 0.05 }])
  })
})

describe('steps on the path', () => {
  test('a price of $0 is not an answer', () => {
    let d = setFigure(blank(), 'price', 0, 'asking', today)
    d = setFigure(d, 'arvMiddle', 270_000, 'renovated_sales', today)
    expect(stepDone(d, 'value', settings)).toBe(false)
  })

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

describe('starting values', () => {
  test('a new house starts from a refinance rate lenders were quoting, not the 7% of the worked example', () => {
    const d = newDeal({ id: 'a1', address: '1 Main St', area: 'baltimore_city' }, settings, today)
    expect(d.figures.refiRate.value).toBe(0.079)
    expect(demoDeal(80_000, today).figures.refiRate.value).toBe(0.07)
  })
})
