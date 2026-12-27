import { evaluatePlan } from './plan'
import type { PlanInputs, PlanResult } from './types'

export const STRESS = {
  renovationOver: 0.2,
  timeOver: 0.5,
  rentDown: 0.05,
  valueDown: 0.05,
  rateUp: 0.01,
} as const

/** Everything going somewhat wrong at once. */
export function stressed(i: PlanInputs): PlanInputs {
  return {
    ...i,
    renovation: i.renovation * (1 + STRESS.renovationOver),
    monthsToRefinance: i.monthsToRefinance * (1 + STRESS.timeOver),
    rent: i.rent * (1 - STRESS.rentDown),
    arv: i.arv * (1 - STRESS.valueDown),
    refiRate: i.refiRate + STRESS.rateUp,
  }
}

export interface StressResult {
  inputs: PlanInputs
  result: PlanResult
  /** How far short the refinance falls. The loans are resized for the higher cost, as in the plan. */
  shortfall: number
  /** Lenders rarely raise a loan after closing. This is my cash if neither one does. */
  myCashIfLoansStayFixed: number
  extraFromMe: number
}

export function stressTest(i: PlanInputs, expected: PlanResult): StressResult {
  const inputs = stressed(i)
  const result = evaluatePlan(inputs)
  const fixed = evaluatePlan(inputs, { first: expected.firstLoan, second: expected.secondLoan })
  return {
    inputs,
    result,
    shortfall: Math.max(0, -result.leftOver),
    myCashIfLoansStayFixed: fixed.myCash,
    extraFromMe: fixed.myCash - expected.myCash,
  }
}

export const DELAY_MONTHS = 6

export interface DelayResult {
  /** Counts no rent, because a delay often means there is no tenant yet. */
  payments: number
  /** `null` when the first lender has not said what an extension costs. */
  extensionFee: number | null
  /** What falls on me: no loan was sized to cover these months. */
  total: number
  leftOver: number
}

export function delayedRefinance(i: PlanInputs, expected: PlanResult): DelayResult {
  const payments = expected.carryMonthly * DELAY_MONTHS
  const extensionFee = i.firstExtensionPct === null ? null : expected.firstLoan * i.firstExtensionPct
  const total = payments + (extensionFee ?? 0)
  return { payments, extensionFee, total, leftOver: expected.leftOver - total }
}

export interface SaleResult {
  price: number
  sellingCosts: number
  afterPayoff: number
  bringToClosing: number
  profit: number
}

export function sellInstead(i: PlanInputs, expected: PlanResult): SaleResult {
  const sellingCosts = i.arv * i.sellCostPct
  const afterPayoff = i.arv - sellingCosts - expected.payoff
  return {
    price: i.arv,
    sellingCosts,
    afterPayoff,
    bringToClosing: Math.max(0, -afterPayoff),
    profit: afterPayoff - expected.myCash,
  }
}
