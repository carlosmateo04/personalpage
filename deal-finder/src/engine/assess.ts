import { evaluatePlan } from './plan'
import {
  delayedRefinance,
  sellInstead,
  stressTest,
  type DelayResult,
  type SaleResult,
  type StressResult,
} from './scenarios'
import type { DraftInputs, PlanInputs, PlanResult, SecondLoanKind } from './types'

export interface Limits {
  /** The most I will ever pay per month. */
  monthlyFromMe: number
  /** The most I will ever put into one deal. */
  totalFromMe: number
  /** The largest shortfall I could cover if the stress test came true. */
  stressReserve: number
  /** Offers below this share of the asking price are not realistic. */
  lowestOfferPct: number
}

export type LenderPermission = 'yes' | 'no' | 'not_confirmed'
export type Verdict = 'go' | 'negotiate' | 'check_first' | 'pass'

export type Failure =
  | 'lender_forbids_second'
  | 'rent_cannot_carry'
  | 'short_at_refinance'
  | 'over_monthly_limit'
  | 'over_total_limit'
  | 'over_stress_reserve'

export interface Fix {
  price: number
  secondKind: SecondLoanKind
  secondHoldsReserve: boolean
  /** True when the funding plan must change too, not only the price. */
  changesPlan: boolean
}

export interface AssessRequest {
  inputs: DraftInputs
  /** What the seller asks. The lowest realistic offer is measured from this, not from my own offer. */
  askingPrice?: number | null
  limits: Limits
  /** Does the first lender allow the borrowed down payment? */
  permission: LenderPermission
  /** Names of facts that are not confirmed, or checks that are not clear. */
  open: string[]
}

export interface CompleteAssessment {
  status: 'complete'
  verdict: Verdict
  failures: Failure[]
  permissionOpen: boolean
  open: string[]
  inputs: PlanInputs
  expected: PlanResult
  stress: StressResult
  delay: DelayResult
  sale: SaleResult
  /** Highest price at which the expected case pays everything back, whatever my limits are. */
  highestPriceReturningCash: number | null
  /** The highest realistic price at which every test passes, and the plan that allows it. Set only when the deal fails as it stands. */
  best: Fix | null
  /** What to change now: `best`, but never above the price being tested. */
  fix: Fix | null
}

export type Assessment = CompleteAssessment | { status: 'incomplete'; missing: (keyof PlanInputs)[] }

const OPTIONAL = new Set<keyof PlanInputs>(['firstMaxPctOfArv', 'firstExtensionPct', 'otherMonthly'])
const MUST_BE_POSITIVE = new Set<keyof PlanInputs>([
  'price',
  'arv',
  'rent',
  'monthsToRefinance',
  'refiMaxLtv',
  'refiYears',
  'refiMinCoverage',
])

/** Whether a figure holds a usable answer. A price, value or rent of $0 is not one. */
export function isKnown(key: keyof PlanInputs, value: DraftInputs[keyof PlanInputs]): boolean {
  if (typeof value !== 'number') return value !== null
  if (!Number.isFinite(value) || value < 0) return false
  return value > 0 || !MUST_BE_POSITIVE.has(key)
}

/** Fills in what a plan without a second loan does not need, then names what is still unknown. */
function complete(draft: DraftInputs): { inputs: PlanInputs } | { missing: (keyof PlanInputs)[] } {
  const inputs: DraftInputs =
    draft.secondKind === 'none' ? { ...draft, secondRate: 0, secondFeePct: 0, secondHoldsReserve: false } : draft
  const missing = (Object.keys(inputs) as (keyof PlanInputs)[]).filter((key) => {
    if (OPTIONAL.has(key) && inputs[key] === null) return false
    return !isKnown(key, inputs[key])
  })
  return missing.length > 0 ? { missing } : { inputs: inputs as PlanInputs }
}

function findFailures(expected: PlanResult, stress: StressResult, limits: Limits): Failure[] {
  const failures: Failure[] = []
  if (expected.newLoan === 0) failures.push('rent_cannot_carry')
  if (expected.leftOver < 0) failures.push('short_at_refinance')
  if (exceeds(expected.myMonthly, limits.monthlyFromMe)) failures.push('over_monthly_limit')
  if (exceeds(expected.myCash, limits.totalFromMe)) failures.push('over_total_limit')
  if (exceeds(stress.shortfall, limits.stressReserve)) failures.push('over_stress_reserve')
  return failures
}

/** Compares whole dollars, as shown on screen, so hidden cents never decide. */
export function exceeds(amount: number, limit: number): boolean {
  return Math.round(amount) > Math.round(limit)
}

function numbersWork(inputs: PlanInputs, limits: Limits): boolean {
  const expected = evaluatePlan(inputs)
  return findFailures(expected, stressTest(inputs, expected), limits).length === 0
}

/** Largest whole-dollar amount up to `ceiling` that passes. Every test gets easier as a price or cost falls. */
function highestPrice(passes: (amount: number) => boolean, ceiling: number): number | null {
  if (!passes(1)) return null
  let works = 1
  let fails = Math.floor(ceiling) + 1
  while (fails - works > 1) {
    const middle = Math.floor((works + fails) / 2)
    if (passes(middle)) works = middle
    else fails = middle
  }
  return works
}

/** The highest price at which every test passes, however low that is. `null` when no price is low enough. */
export function highestPassingPrice(inputs: PlanInputs, limits: Limits): number | null {
  return findBest(inputs, arrangementsToTry(inputs), limits, 0)?.price ?? null
}

/**
 * The most the renovation can cost with every test still passing at this price, funded in the best of the
 * ways this plan can be. `null` when the price is too high even for a house that needs no work.
 */
export function highestRenovation(inputs: PlanInputs, limits: Limits): number | null {
  const most = arrangementsToTry(inputs).map((plan) =>
    highestPrice((renovation) => numbersWork({ ...inputs, ...plan, renovation }, limits), inputs.arv * 2),
  )
  const found = most.filter((m) => m !== null)
  return found.length > 0 ? Math.max(...found) : null
}

type Arrangement = Pick<PlanInputs, 'secondKind' | 'secondHoldsReserve'>

/** Searches past the price being tested, so the answer is the same whatever I offer. */
const searchUpTo = (inputs: PlanInputs) => Math.max(inputs.price, inputs.arv * 2)

function findBest(inputs: PlanInputs, arrangements: Arrangement[], limits: Limits, lowestOffer: number): Fix | null {
  let best: Fix | null = null
  for (const arrangement of arrangements) {
    const price = highestPrice((p) => numbersWork({ ...inputs, ...arrangement, price: p }, limits), searchUpTo(inputs))
    if (price === null || price < lowestOffer) continue
    if (best === null || price > best.price) best = { price, ...arrangement, changesPlan: arrangement !== arrangements[0] }
  }
  return best
}

/** The current plan first, then the ways it could be changed without naming a new lender. */
function arrangementsToTry({ secondKind, secondHoldsReserve }: PlanInputs): Arrangement[] {
  const current = { secondKind, secondHoldsReserve }
  return secondKind === 'none' ? [current] : [current, { secondKind, secondHoldsReserve: !secondHoldsReserve }]
}

/** The first lender said no, so the only plan left without finding a new source is paying the down payment myself. */
function bestWithoutSecondLoan(inputs: PlanInputs, limits: Limits, lowestOffer: number): Fix | null {
  const best = findBest(inputs, [{ secondKind: 'none', secondHoldsReserve: false }], limits, lowestOffer)
  return best && { ...best, changesPlan: true }
}

function highestPriceReturningCash(inputs: PlanInputs, best: Fix | null): number | null {
  const search = (plan: PlanInputs) =>
    highestPrice((price) => evaluatePlan({ ...plan, price }).leftOver >= 0, searchUpTo(inputs))
  const current = search(inputs)
  // The suggested plan can allow a higher price than the current one. Then this price belongs to that plan too.
  return best && (current === null || best.price > current) ? search({ ...inputs, secondHoldsReserve: best.secondHoldsReserve }) : current
}

export function assess({ inputs: draft, askingPrice, limits, permission, open }: AssessRequest): Assessment {
  const checked = complete(draft)
  if ('missing' in checked) return { status: 'incomplete', missing: checked.missing }
  const { inputs } = checked

  const expected = evaluatePlan(inputs)
  const stress = stressTest(inputs, expected)
  const failures = findFailures(expected, stress, limits)
  const borrowsDownPayment = inputs.secondKind !== 'none'
  const forbidden = borrowsDownPayment && permission === 'no'
  const permissionOpen = borrowsDownPayment && permission === 'not_confirmed'
  // Without an asking price there is nothing to call an offer too low against.
  const lowestOffer = (askingPrice ?? 0) * limits.lowestOfferPct
  const best = forbidden
    ? bestWithoutSecondLoan(inputs, limits, lowestOffer)
    : failures.length > 0
      ? findBest(inputs, arrangementsToTry(inputs), limits, lowestOffer)
      : null
  const fix = best && { ...best, price: Math.min(best.price, inputs.price) }

  let verdict: Verdict
  if (forbidden || failures.length > 0) verdict = fix ? 'negotiate' : 'pass'
  else if (permissionOpen || open.length > 0) verdict = 'check_first'
  else verdict = 'go'

  return {
    status: 'complete',
    verdict,
    failures: forbidden ? ['lender_forbids_second', ...failures] : failures,
    permissionOpen,
    open,
    inputs,
    expected,
    stress,
    delay: delayedRefinance(inputs, expected),
    sale: sellInstead(inputs, expected),
    highestPriceReturningCash: highestPriceReturningCash(inputs, forbidden ? null : best),
    best,
    fix,
  }
}
