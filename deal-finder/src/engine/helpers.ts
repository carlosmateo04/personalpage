export interface Range {
  low: number | null
  middle: number | null
  high: number | null
}

/** Decisions use the low or middle figure. The high one is only ever shown. */
export type DecisionBasis = 'low' | 'middle'

export function decisionValue(range: Range, basis: DecisionBasis): number | null {
  return range[basis]
}

export interface Timeline {
  renovation: number | null
  licensing: number | null
  tenant: number | null
  /** Months of ownership the refinance lender requires before it lends on the new value. */
  waitingPeriod: number | null
}

export function monthsUntilRefinance(t: Timeline): number | null {
  if (t.renovation === null || t.licensing === null || t.tenant === null || t.waitingPeriod === null) return null
  return Math.max(t.renovation + t.licensing + t.tenant, t.waitingPeriod)
}
