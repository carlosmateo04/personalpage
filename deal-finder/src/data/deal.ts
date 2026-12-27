import {
  assess,
  decisionValue,
  monthsUntilRefinance,
  type Assessment,
  type DecisionBasis,
  type DraftInputs,
  type LenderPermission,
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
  address: string
  area: Area
  link: string
  isDemo: boolean
  createdOn: string
  photoIds: string[]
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
    address: basics.address,
    area: basics.area,
    link: basics.link ?? '',
    isDemo: false,
    createdOn: today,
    photoIds: [],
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
  return { ...deal, figures: { ...deal.figures, [key]: { value, source, date } } }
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
  | 'first_loan_terms'
  | 'second_loan_terms'
  | 'refinance_terms'
  | `check:${CheckId}`

/** Facts that hold a deal at "Check first". The lender's permission is tracked by the calculator itself. */
export function openFacts(deal: Deal): FactId[] {
  const shaky = (key: FigureKey) => {
    const { confidence } = figureOrigin(deal, key)
    return confidence === 'unconfirmed' || confidence === 'default'
  }
  const open: FactId[] = []
  if (deal.photoIds.length === 0) open.push('photos')
  if (shaky(arvKey(deal))) open.push('value')
  if (shaky(rentKey(deal))) open.push('rent')
  if (shaky('renovation')) open.push('renovation')
  if (shaky('taxesMonthly')) open.push('taxes')
  if (shaky('insuranceMonthly')) open.push('insurance')
  if (deal.loans.first.status === 'unverified') open.push('first_loan_terms')
  if (deal.secondKind !== 'none' && deal.loans.second.status === 'unverified') open.push('second_loan_terms')
  if (deal.loans.refinance.status === 'unverified') open.push('refinance_terms')
  for (const c of CHECKS)
    if (c.when === 'before_offer' && deal.checks[c.id].status !== 'clear') open.push(`check:${c.id}`)
  return open
}

// --- What-if ---------------------------------------------------------------------------

export interface WhatIf {
  price: number
  renovation: number
  rent: number
  refiRate: number
}

/** Saves slider values. They never inherit the source of the number they replace. */
export function applyWhatIf(deal: Deal, w: WhatIf, today: string): Deal {
  const changed = (key: FigureKey, value: number) => deal.figures[key].value !== value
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
  const known = (...values: (number | null)[]) => values.every((v) => v !== null)
  switch (step) {
    case 'value':
      return known(i.price, i.arv)
    case 'rent':
      return known(i.rent, i.taxesMonthly, i.insuranceMonthly)
    case 'repairs':
      return known(i.renovation, i.contingencyPct, i.monthsToRefinance, i.holdingMonthly)
    case 'funding':
    case 'refinance':
      return deal.reviewed.includes(step)
    case 'checks':
      return openFacts(deal).length === 0 && (deal.secondKind === 'none' || deal.lenderPermission === 'yes')
    case 'decision':
      return deal.decision !== null
  }
}
