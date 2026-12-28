import {
  assess,
  decisionValue,
  isKnown,
  monthsUntilRefinance,
  type Assessment,
  type DecisionBasis,
  type DraftInputs,
  type LenderPermission,
  type PlanInputs,
  type SecondLoanKind,
} from '@/engine'
import { CHECKS, type CheckId, type CheckStatus } from './checks'
import type { Settings } from './settings'

// --- Figures and where they come from ----------------------------------------

export const FIGURES = [
  'price',
  'arvLow',
  'arvMiddle',
  'arvHigh',
  'rentLow',
  'rentMiddle',
  'rentHigh',
  'taxesMonthly',
  'insuranceMonthly',
  'otherMonthly',
  'vacancyPct',
  'maintenancePct',
  'reservesPct',
  'managementPct',
  'renovation',
  'contingencyPct',
  'monthsRenovation',
  'monthsLicensing',
  'monthsTenant',
  'monthsWaiting',
  'holdingMonthly',
  'closingCostPct',
  'firstPctOfPrice',
  'firstPctOfRenovation',
  'firstMaxPctOfArv',
  'firstRate',
  'firstPointsPct',
  'firstFees',
  'firstExtensionPct',
  'secondRate',
  'secondFeePct',
  'refiMaxLtv',
  'refiRate',
  'refiYears',
  'refiCostPct',
  'refiMinCoverage',
  'sellCostPct',
] as const

export type FigureKey = (typeof FIGURES)[number]

export type Confidence = 'confirmed' | 'estimate' | 'default' | 'unconfirmed'

/** Every source a figure can have, and how far it can be trusted. */
export const SOURCES = {
  asking: 'confirmed',
  my_offer: 'confirmed',
  appraisal: 'confirmed',
  renovated_sales: 'estimate',
  agent: 'estimate',
  signed_lease: 'confirmed',
  comparable_rentals: 'estimate',
  voucher: 'estimate',
  signed_bid: 'confirmed',
  past_jobs: 'estimate',
  contractor: 'estimate',
  outside_estimate: 'estimate',
  tax_record: 'confirmed',
  quote: 'confirmed',
  bills: 'estimate',
  default: 'default',
  guess: 'unconfirmed',
  what_if: 'unconfirmed',
} as const satisfies Record<string, Confidence>

export type SourceId = keyof typeof SOURCES

export interface Figure {
  /** `null` means not known. Never store zero for "I don't know". */
  value: number | null
  source: SourceId
  date: string
}

export type LoanId = 'first' | 'second' | 'refinance'
export type TermStatus = 'published' | 'quoted' | 'unverified'

/** Loan terms share one source: the lender that published or quoted them. */
export interface LoanTerms {
  lender: string
  status: TermStatus
  date: string
}

const LOAN_OF_FIGURE: Partial<Record<FigureKey, LoanId>> = {
  firstPctOfPrice: 'first',
  firstPctOfRenovation: 'first',
  firstMaxPctOfArv: 'first',
  firstRate: 'first',
  firstPointsPct: 'first',
  firstFees: 'first',
  firstExtensionPct: 'first',
  secondRate: 'second',
  secondFeePct: 'second',
  refiMaxLtv: 'refinance',
  refiRate: 'refinance',
  refiYears: 'refinance',
  refiCostPct: 'refinance',
  refiMinCoverage: 'refinance',
  monthsWaiting: 'refinance',
}

// --- The deal ------------------------------------------------------------------

export const AREAS = ['baltimore_city', 'baltimore_county'] as const
export type Area = (typeof AREAS)[number]

export type StepId = 'value' | 'rent' | 'repairs' | 'funding' | 'refinance' | 'checks' | 'decision'
export const STEPS: StepId[] = ['value', 'rent', 'repairs', 'funding', 'refinance', 'checks', 'decision']

export interface CheckResult {
  status: CheckStatus
  note: string
  date: string
}

export interface Decision {
  choice: 'pursue' | 'walk_away'
  verdict: string
  date: string
}

export interface Deal {
  id: string
  /** The house the app found this one from, or empty when I added it myself. */
  foundId: string
  address: string
  area: Area
  link: string
  isDemo: boolean
  createdOn: string
  photoIds: string[]
  /** What the seller asks. Kept when I plan with a lower offer. */
  askingPrice: number | null
  figures: Record<FigureKey, Figure>
  arvBasis: DecisionBasis
  rentBasis: DecisionBasis
  secondKind: SecondLoanKind
  secondHoldsReserve: boolean
  lenderPermission: LenderPermission
  loans: Record<LoanId, LoanTerms>
  checks: Record<CheckId, CheckResult>
  /** Steps made of planning defaults that I have looked through. */
  reviewed: StepId[]
  decision: Decision | null
}

export function newDeal(
  basics: { id: string; address: string; area: Area; link?: string },
  settings: Settings,
  today: string,
): Deal {
  const figures = Object.fromEntries(
    FIGURES.map((key) => [key, { value: settings.defaults[key] ?? null, source: 'default', date: today }]),
  ) as Record<FigureKey, Figure>
  const unverified: LoanTerms = { lender: '', status: 'unverified', date: today }
  return {
    id: basics.id,
    foundId: '',
    address: basics.address,
    area: basics.area,
    link: basics.link ?? '',
    isDemo: false,
    createdOn: today,
    photoIds: [],
    askingPrice: null,
    figures,
    arvBasis: 'middle',
    rentBasis: 'middle',
    secondKind: 'gap',
    // My limits start at $0, so the plan starts by borrowing the payments and contingency too.
    secondHoldsReserve: true,
    lenderPermission: 'not_confirmed',
    loans: { first: unverified, second: unverified, refinance: unverified },
    checks: Object.fromEntries(
      CHECKS.map((c) => [c.id, { status: 'not_checked', note: '', date: today }]),
    ) as Record<CheckId, CheckResult>,
    reviewed: [],
    decision: null,
  }
}

export function setFigure(deal: Deal, key: FigureKey, value: number | null, source: SourceId, date: string): Deal {
  return {
    ...deal,
    figures: { ...deal.figures, [key]: { value, source, date } },
    askingPrice: key === 'price' && source === 'asking' ? value : deal.askingPrice,
  }
}

/**
 * Saves a number as it is typed. A new number never keeps the source of the one it replaces, and a
 * new loan term is no longer the lender's quote. `settled` is the figure as it was when its source
 * was last chosen: typing that number again brings the source and date back. `agreed` is the deal as
 * it was when the loan's status was last chosen: once all its terms are back, so is the quote.
 */
export function typeFigure(
  deal: Deal,
  key: FigureKey,
  value: number | null,
  today: string,
  settled: Figure,
  agreed: Deal | null = null,
): Deal {
  const before = deal.figures[key]
  if (value === before.value) return deal
  const back = value !== null && value === settled.value
  const replaced = settled.value !== null || before.source === 'default' || before.source === 'what_if'
  const next = back
    ? setFigure(deal, key, value, settled.source, settled.date)
    : setFigure(deal, key, value, replaced ? (key === 'price' ? 'my_offer' : 'guess') : before.source, today)
  const loan = LOAN_OF_FIGURE[key]
  if (!loan) return next
  const terms = deal.loans[loan]
  if (agreed && ['', terms.lender].includes(agreed.loans[loan].lender.trim()) && sameTerms(next, agreed, loan))
    return { ...next, loans: { ...deal.loans, [loan]: { ...agreed.loans[loan], lender: terms.lender } } }
  if (terms.status === 'unverified') return next
  return { ...next, loans: { ...deal.loans, [loan]: { ...terms, status: 'unverified', date: today } } }
}

/** Whether two versions of a deal have the same numbers for a loan. */
export function sameTerms(a: Deal, b: Deal, loan: LoanId): boolean {
  return FIGURES.every((key) => LOAN_OF_FIGURE[key] !== loan || a.figures[key].value === b.figures[key].value)
}

/** Sources that are a list of examples, so the low, middle and high figure can all come from them. */
const LISTS: SourceId[] = ['renovated_sales', 'comparable_rentals']
/** Sources a list may replace, because nobody has looked anything up for them. */
const WEAK: SourceId[] = ['guess', 'default', 'what_if']

/**
 * Says where a figure comes from. A list of examples also covers the figures beside it, unless they have
 * a better source. `opened` is the deal as it was when I started choosing, so that correcting a wrong tap
 * leaves nothing behind.
 */
export function chooseSource(
  deal: Deal,
  key: FigureKey,
  beside: readonly FigureKey[],
  source: SourceId,
  today: string,
  opened: Deal,
): Deal {
  const wrongList = source === 'guess' && LISTS.includes(deal.figures[key].source) ? deal.figures[key].source : null
  const figures = { ...deal.figures }
  for (const other of beside) {
    const now = figures[other]
    const first = opened.figures[other]
    const own = !LISTS.includes(now.source) ? now : now.value === first.value ? first : { ...now, source: 'guess' as const, date: today }
    const kept = own.source === wrongList ? { ...own, source: 'guess' as const, date: today } : own
    figures[other] =
      LISTS.includes(source) && (kept.value === null || WEAK.includes(kept.source)) ? { value: kept.value, source, date: today } : kept
  }
  // Only a number that was here before can have been marked as the asking price by mistake.
  const typed = deal.figures[key].value !== opened.figures[key].value
  const askingPrice = key !== 'price' || (typed && opened.askingPrice === null) ? deal.askingPrice : opened.askingPrice
  return setFigure({ ...deal, figures, askingPrice }, key, deal.figures[key].value, source, today)
}

// --- What a change of plan or lender undoes -----------------------------------------------------

/** Asks again what was cleared for the old plan. A problem someone found stays on record. */
function askAgain(deal: Deal, ids: CheckId[], today: string): Deal['checks'] {
  const checks = { ...deal.checks }
  for (const id of ids) if (checks[id].status === 'clear') checks[id] = { ...checks[id], status: 'not_checked', date: today }
  return checks
}

type FundingPlan = Pick<Deal, 'secondKind' | 'secondHoldsReserve'>

/**
 * Changes where the down payment comes from or what that loan covers. Lenders approved the old plan, so
 * they must be asked again, and a different source is a different lender. `opened` is the deal as it was
 * when I started choosing: picking its plan again brings everything back.
 */
export function changeFunding(deal: Deal, change: Partial<FundingPlan>, today: string, opened: Deal = deal): Deal {
  const plan: FundingPlan = { secondKind: deal.secondKind, secondHoldsReserve: deal.secondHoldsReserve, ...change }
  // What the second loan covers says nothing when there is no second loan.
  const isPlanOf = (d: Deal) =>
    plan.secondKind === d.secondKind && (plan.secondKind === 'none' || plan.secondHoldsReserve === d.secondHoldsReserve)
  if (isPlanOf(deal)) return deal
  if (isPlanOf(opened)) {
    const { refinance_lender, lender_approval } = opened.checks
    return {
      ...deal,
      ...plan,
      lenderPermission: opened.lenderPermission,
      loans: { ...deal.loans, second: opened.loans.second },
      checks: { ...deal.checks, refinance_lender, lender_approval },
    }
  }
  const next = { ...deal, ...plan, checks: askAgain(deal, ['refinance_lender', 'lender_approval'], today) }
  if (plan.secondKind === deal.secondKind) return next
  return {
    ...next,
    lenderPermission: 'not_confirmed',
    loans: { ...deal.loans, second: { lender: '', status: 'unverified', date: today } },
  }
}

/** A different lender has not quoted, allowed or approved anything yet. Naming one for the first time is no change. */
export function changeLender(deal: Deal, loan: LoanId, lender: string, today: string): Deal {
  const terms = deal.loans[loan]
  if (terms.lender.trim() === '') return { ...deal, loans: { ...deal.loans, [loan]: { ...terms, lender } } }
  return {
    ...deal,
    lenderPermission: loan === 'refinance' ? deal.lenderPermission : 'not_confirmed',
    loans: { ...deal.loans, [loan]: { lender, status: 'unverified', date: today } },
    checks: askAgain(deal, loan === 'first' ? ['lender_approval'] : ['refinance_lender', 'lender_approval'], today),
  }
}

/** The name on a loan was only corrected: the deal gets back what this lender said `before`. */
export function keepLender(deal: Deal, before: Deal, loan: LoanId, lender: string): Deal {
  const quote = sameTerms(deal, before, loan) ? before.loans[loan] : deal.loans[loan]
  return {
    ...deal,
    lenderPermission: before.lenderPermission,
    checks: before.checks,
    loans: { ...deal.loans, [loan]: { ...quote, lender } },
  }
}

export interface Origin {
  source: SourceId | TermStatus
  confidence: Confidence
  date: string
  lender?: string
}

export function figureOrigin(deal: Deal, key: FigureKey): Origin {
  const loan = LOAN_OF_FIGURE[key]
  if (loan) {
    const terms = deal.loans[loan]
    return {
      source: terms.status,
      confidence: terms.status === 'unverified' ? 'unconfirmed' : 'confirmed',
      date: terms.date,
      ...(terms.lender ? { lender: terms.lender } : {}),
    }
  }
  const { source, date } = deal.figures[key]
  return { source, confidence: SOURCES[source], date }
}

// --- Asking the calculator -------------------------------------------------------

const arvKey = (d: Deal): FigureKey => (d.arvBasis === 'low' ? 'arvLow' : 'arvMiddle')
const rentKey = (d: Deal): FigureKey => (d.rentBasis === 'low' ? 'rentLow' : 'rentMiddle')

export function toDraftInputs(deal: Deal, settings: Settings): DraftInputs {
  const v = (key: FigureKey) => deal.figures[key].value
  return {
    price: v('price'),
    renovation: v('renovation'),
    contingencyPct: v('contingencyPct'),
    arv: decisionValue({ low: v('arvLow'), middle: v('arvMiddle'), high: v('arvHigh') }, deal.arvBasis),
    rent: decisionValue({ low: v('rentLow'), middle: v('rentMiddle'), high: v('rentHigh') }, deal.rentBasis),
    monthsToRefinance: monthsUntilRefinance({
      renovation: v('monthsRenovation'),
      licensing: v('monthsLicensing'),
      tenant: v('monthsTenant'),
      waitingPeriod: v('monthsWaiting'),
    }),
    closingCostPct: v('closingCostPct'),
    holdingMonthly: v('holdingMonthly'),
    firstPctOfPrice: v('firstPctOfPrice'),
    firstPctOfRenovation: v('firstPctOfRenovation'),
    firstMaxPctOfArv: v('firstMaxPctOfArv'),
    firstRate: v('firstRate'),
    firstPointsPct: v('firstPointsPct'),
    firstFees: v('firstFees'),
    firstExtensionPct: v('firstExtensionPct'),
    secondKind: deal.secondKind,
    secondRate: v('secondRate'),
    secondFeePct: v('secondFeePct'),
    secondHoldsReserve: deal.secondHoldsReserve,
    taxesMonthly: v('taxesMonthly'),
    insuranceMonthly: v('insuranceMonthly'),
    otherMonthly: v('otherMonthly'),
    vacancyPct: v('vacancyPct'),
    maintenancePct: v('maintenancePct'),
    reservesPct: v('reservesPct'),
    managementPct: v('managementPct'),
    refiMaxLtv: v('refiMaxLtv'),
    refiRate: v('refiRate'),
    refiYears: v('refiYears'),
    refiCostPct: v('refiCostPct'),
    refiMinCoverage: v('refiMinCoverage'),
    minMonthlyProfit: settings.minMonthlyProfit,
    sellCostPct: v('sellCostPct'),
  }
}

export function assessDeal(deal: Deal, settings: Settings): Assessment {
  return assess({
    inputs: toDraftInputs(deal, settings),
    askingPrice: deal.askingPrice,
    limits: settings.limits,
    permission: deal.lenderPermission,
    open: openFacts(deal),
  })
}

// --- What still needs confirming ---------------------------------------------------

export type FactId =
  | 'photos'
  | 'value'
  | 'rent'
  | 'renovation'
  | 'taxes'
  | 'insurance'
  | 'other'
  | 'holding'
  | 'first_loan_terms'
  | 'second_loan_terms'
  | 'refinance_terms'
  /** Not looked into yet, or waiting for someone. */
  | `check:${CheckId}`
  /** Looked into, and something is wrong. */
  | `problem:${CheckId}`

/** False when a low, middle or high figure is on the wrong side of another one. */
export function inOrder(deal: Deal, ...keys: [low: FigureKey, middle: FigureKey, high: FigureKey]): boolean {
  const known = keys.map((k) => deal.figures[k].value).filter((v) => v !== null)
  return known.every((v, i) => i === 0 || v >= known[i - 1]!)
}

/** Facts that hold a deal at "Check first". The lender's permission is tracked by the calculator itself. */
export function openFacts(deal: Deal): FactId[] {
  const shaky = (key: FigureKey) => {
    const { confidence } = figureOrigin(deal, key)
    return confidence === 'unconfirmed' || confidence === 'default'
  }
  const open: FactId[] = []
  if (deal.photoIds.length === 0) open.push('photos')
  if (shaky(arvKey(deal)) || !inOrder(deal, 'arvLow', 'arvMiddle', 'arvHigh')) open.push('value')
  if (shaky(rentKey(deal)) || !inOrder(deal, 'rentLow', 'rentMiddle', 'rentHigh')) open.push('rent')
  if (shaky('renovation')) open.push('renovation')
  if (shaky('taxesMonthly')) open.push('taxes')
  if (shaky('insuranceMonthly')) open.push('insurance')
  // $0 is a fine answer here. A blank one is left out of the numbers, so it must not pass unnoticed.
  if (deal.figures.otherMonthly.value === null) open.push('other')
  if (shaky('holdingMonthly')) open.push('holding')
  if (deal.loans.first.status === 'unverified') open.push('first_loan_terms')
  if (deal.secondKind !== 'none' && deal.loans.second.status === 'unverified') open.push('second_loan_terms')
  if (deal.loans.refinance.status === 'unverified') open.push('refinance_terms')
  for (const { id, when } of CHECKS) {
    const { status } = deal.checks[id]
    if (status === 'problem') open.push(`problem:${id}`)
    else if (when === 'before_offer' && status !== 'clear') open.push(`check:${id}`)
  }
  return open
}

/** Planning numbers nobody can confirm in advance. They never hold back a Go, so they must be easy to see. */
const ASSUMPTIONS = [
  'vacancyPct',
  'maintenancePct',
  'reservesPct',
  'managementPct',
  'contingencyPct',
  'closingCostPct',
  'monthsRenovation',
  'monthsLicensing',
  'monthsTenant',
] as const satisfies FigureKey[]
export type Assumption = (typeof ASSUMPTIONS)[number]

/** The planning numbers I replaced with my own, next to the number I normally start from. */
export function ownAssumptions(deal: Deal, settings: Settings): { figure: Assumption; value: number; usual: number | null }[] {
  return ASSUMPTIONS.flatMap((figure) => {
    const { value, source } = deal.figures[figure]
    return value === null || source === 'default' ? [] : [{ figure, value, usual: settings.defaults[figure] ?? null }]
  })
}

// --- What-if ---------------------------------------------------------------------------

export interface WhatIf {
  price: number
  renovation: number
  rent: number
  refiRate: number
  secondKind: SecondLoanKind
  secondHoldsReserve: boolean
}

/** The deal with slider values in it. They never inherit the source of the number they replace. */
export function applyWhatIf(deal: Deal, w: Partial<WhatIf>, today: string): Deal {
  const { secondKind = deal.secondKind, secondHoldsReserve = deal.secondHoldsReserve } = w
  deal = changeFunding(deal, { secondKind, secondHoldsReserve }, today)
  const changed = (key: FigureKey, value: number | undefined): value is number =>
    value !== undefined && deal.figures[key].value !== value
  let next = deal
  if (changed('price', w.price)) next = setFigure(next, 'price', w.price, 'my_offer', today)
  if (changed('renovation', w.renovation)) next = setFigure(next, 'renovation', w.renovation, 'what_if', today)
  if (changed(rentKey(deal), w.rent)) next = setFigure(next, rentKey(deal), w.rent, 'what_if', today)
  if (changed('refiRate', w.refiRate)) {
    next = setFigure(next, 'refiRate', w.refiRate, 'what_if', today)
    next = { ...next, loans: { ...next.loans, refinance: { ...next.loans.refinance, status: 'unverified', date: today } } }
  }
  return next
}

// --- Progress on the path ----------------------------------------------------------------

export function stepDone(deal: Deal, step: StepId, settings: Settings): boolean {
  const i = toDraftInputs(deal, settings)
  const known = (...keys: (keyof PlanInputs)[]) => keys.every((key) => isKnown(key, i[key]))
  switch (step) {
    case 'value':
      return known('price', 'arv')
    case 'rent':
      return known('rent', 'taxesMonthly', 'insuranceMonthly')
    case 'repairs':
      return known('renovation', 'contingencyPct', 'monthsToRefinance', 'holdingMonthly')
    case 'funding':
    case 'refinance':
      return deal.reviewed.includes(step)
    case 'checks':
      return openFacts(deal).length === 0 && (deal.secondKind === 'none' || deal.lenderPermission === 'yes')
    case 'decision':
      return deal.decision !== null
  }
}
