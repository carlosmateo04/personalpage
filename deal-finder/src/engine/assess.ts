import { evaluatePlan } from './plan'
import {
  delayedRefinance,
  sellInstead,
  stressTest,
  type DelayResult,
  type SaleResult,
  type StressResult,
} from './scenarios'
import type { DraftInputs, PlanInputs, PlanResult } from './types'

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
  secondHoldsReserve: boolean
  /** True when the plan must change who holds the reserve, not only the price. */
  changesPlan: boolean
}

export interface AssessRequest {
  inputs: DraftInputs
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
  /** Highest realistic price, up to asking, at which every test passes. Set only when the deal fails as it stands. */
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

function isKnown(key: keyof PlanInputs, value: DraftInputs[keyof PlanInputs]): boolean {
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
  if (stress.shortfall > limits.stressReserve) failures.push('over_stress_reserve')
  return failures
}

/** Ignores rounding dust far below one cent. */
function exceeds(amount: number, limit: number): boolean {
  return amount - limit > 1e-6
}

function numbersWork(inputs: PlanInputs, limits: Limits): boolean {
  const expected = evaluatePlan(inputs)
  return findFailures(expected, stressTest(inputs, expected), limits).length === 0
}

/** Largest whole-dollar price up to `ceiling` that passes. Every test gets easier as the price falls. */
function highestPrice(passes: (price: number) => boolean, ceiling: number): number | null {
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

function findFix(inputs: PlanInputs, limits: Limits): Fix | null {
  const lowest = inputs.price * limits.lowestOfferPct
  const arrangements = inputs.secondKind === 'none' ? [false] : [inputs.secondHoldsReserve, !inputs.secondHoldsReserve]
  let best: Fix | null = null
  for (const secondHoldsReserve of arrangements) {
    const price = highestPrice((p) => numbersWork({ ...inputs, price: p, secondHoldsReserve }, limits), inputs.price)
    if (price === null || price < lowest) continue
    if (best === null || price > best.price)
      best = { price, secondHoldsReserve, changesPlan: secondHoldsReserve !== inputs.secondHoldsReserve }
  }
  return best
}

export function assess({ inputs: draft, limits, permission, open }: AssessRequest): Assessment {
  const checked = complete(draft)
  if ('missing' in checked) return { status: 'incomplete', missing: checked.missing }
  const { inputs } = checked

  const expected = evaluatePlan(inputs)
  const stress = stressTest(inputs, expected)
  const failures = findFailures(expected, stress, limits)
  const borrowsDownPayment = inputs.secondKind !== 'none'
  const forbidden = borrowsDownPayment && permission === 'no'
  const permissionOpen = borrowsDownPayment && permission === 'not_confirmed'
  const fix = forbidden || failures.length === 0 ? null : findFix(inputs, limits)

  let verdict: Verdict
  if (forbidden) verdict = 'pass'
  else if (failures.length > 0) verdict = fix ? 'negotiate' : 'pass'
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
    highestPriceReturningCash: highestPrice(
      (price) => evaluatePlan({ ...inputs, price }).leftOver >= 0,
      Math.max(inputs.price, inputs.arv * 2),
    ),
    fix,
  }
}
