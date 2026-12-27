import { loanForPayment, monthlyPayment } from './plan'
import type { PlanInputs, PlanResult } from './types'

/** Figures the app can open to show how they were worked out. */
export const EXPLAINED = [
  'firstLoan',
  'secondLoan',
  'payoff',
  'carryMonthly',
  'reserveNeeded',
  'totalUses',
  'myCash',
  'incomeBeforeReserves',
  'valueLimit',
  'coverageLimit',
  'cashFlowLimit',
  'newLoan',
  'refinanceCash',
  'totalToPayBack',
  'leftOver',
  'loanNeeded',
  'newPayment',
  'monthlyProfit',
  'coverage',
  'profitAtValueLimit',
] as const satisfies readonly (keyof PlanResult)[]

export type ExplainedKey = (typeof EXPLAINED)[number]

export interface Term {
  op: '+' | '-' | '×' | '÷' | 'min' | 'max'
  label: string
  value: number
  /** How to print `value`. */
  as: 'money' | 'percent' | 'number'
  /** The share or rate behind a money amount, for example 85% of the price. */
  pct?: number
  /** Another explained figure this step comes from. */
  result?: ExplainedKey
  /** The inputs this step comes from, each with its own source and date. */
  inputs?: (keyof PlanInputs)[]
}

export interface Explanation {
  key: ExplainedKey
  value: number | null
  terms: Term[]
}

/** Runs the steps in order, starting from zero. Used to prove that what is shown is what was calculated. */
export function replay(terms: Term[]): number {
  return terms.reduce((total, t) => {
    switch (t.op) {
      case '+':
        return total + t.value
      case '-':
        return total - t.value
      case '×':
        return total * t.value
      case '÷':
        return total / t.value
      case 'min':
        return Math.min(total, t.value)
      case 'max':
        return Math.max(total, t.value)
    }
  }, 0)
}

type Extra = Pick<Term, 'pct' | 'result' | 'inputs'>
const plus = (label: string, value: number, extra: Extra): Term => ({ op: '+', label, value, as: 'money', ...extra })
const minus = (label: string, value: number, extra: Extra): Term => ({ op: '-', label, value, as: 'money', ...extra })

export function explain(key: ExplainedKey, i: PlanInputs, r: PlanResult): Explanation {
  return { key, value: r[key], terms: termsFor(key, i, r) }
}

function termsFor(key: ExplainedKey, i: PlanInputs, r: PlanResult): Term[] {
  const refiTerms: (keyof PlanInputs)[] = ['refiRate', 'refiYears']
  const loanPerDollar: Term = {
    op: '×',
    label: 'loanPerDollarOfPayment',
    value: loanForPayment(1, i.refiRate, i.refiYears),
    as: 'number',
    inputs: refiTerms,
  }

  switch (key) {
    case 'firstLoan': {
      const terms = [
        plus('shareOfPrice', i.price * i.firstPctOfPrice, { pct: i.firstPctOfPrice, inputs: ['price', 'firstPctOfPrice'] }),
        plus('shareOfRenovation', i.renovation * i.firstPctOfRenovation, {
          pct: i.firstPctOfRenovation,
          inputs: ['renovation', 'firstPctOfRenovation'],
        }),
      ]
      if (i.firstMaxPctOfArv !== null)
        terms.push({
          op: 'min',
          label: 'firstLenderCap',
          value: i.arv * i.firstMaxPctOfArv,
          as: 'money',
          pct: i.firstMaxPctOfArv,
          inputs: ['arv', 'firstMaxPctOfArv'],
        })
      return terms
    }

    case 'secondLoan': {
      if (i.secondKind === 'none') return []
      const terms = [
        plus('downPayment', r.downPayment, { inputs: ['price', 'renovation'], result: 'firstLoan' }),
        plus('closingCosts', r.closingCosts, { pct: i.closingCostPct, inputs: ['price', 'closingCostPct'] }),
        plus('firstPoints', r.firstPoints, { pct: i.firstPointsPct, result: 'firstLoan', inputs: ['firstPointsPct'] }),
        plus('firstFees', r.firstFees, { inputs: ['firstFees'] }),
      ]
      let kept = 1 - i.secondFeePct
      const keptInputs: (keyof PlanInputs)[] = ['secondFeePct']
      if (i.secondHoldsReserve && !r.reserveCannotBeBorrowed) {
        terms.push(
          plus('firstInterestUntilRefinance', i.monthsToRefinance * r.firstInterestMonthly, {
            pct: i.firstRate,
            result: 'firstLoan',
            inputs: ['firstRate', 'monthsToRefinance'],
          }),
          plus('holdingUntilRefinance', i.monthsToRefinance * i.holdingMonthly, {
            inputs: ['holdingMonthly', 'monthsToRefinance'],
          }),
          plus('contingency', r.contingency, { pct: i.contingencyPct, inputs: ['renovation', 'contingencyPct'] }),
        )
        kept -= (i.monthsToRefinance * i.secondRate) / 12
        keptInputs.push('secondRate', 'monthsToRefinance')
      }
      terms.push({ op: '÷', label: 'shareLeftAfterOwnCosts', value: kept, as: 'percent', inputs: keptInputs })
      return terms
    }

    case 'payoff':
      return [
        plus('firstLoan', r.firstLoan, { result: 'firstLoan' }),
        plus('secondLoan', r.secondLoan, { result: 'secondLoan' }),
      ]

    case 'carryMonthly':
      return [
        plus('firstInterestMonthly', r.firstInterestMonthly, { pct: i.firstRate, result: 'firstLoan', inputs: ['firstRate'] }),
        plus('secondInterestMonthly', r.secondInterestMonthly, {
          pct: i.secondRate,
          result: 'secondLoan',
          inputs: ['secondRate'],
        }),
        plus('holdingMonthly', i.holdingMonthly, { inputs: ['holdingMonthly'] }),
      ]

    case 'reserveNeeded':
      return [
        plus('carryMonthly', r.carryMonthly, { result: 'carryMonthly' }),
        { op: '×', label: 'monthsToRefinance', value: i.monthsToRefinance, as: 'number', inputs: ['monthsToRefinance'] },
        plus('contingency', r.contingency, { pct: i.contingencyPct, inputs: ['renovation', 'contingencyPct'] }),
      ]

    case 'totalUses':
      return [
        plus('price', i.price, { inputs: ['price'] }),
        plus('renovation', i.renovation, { inputs: ['renovation'] }),
        plus('closingCosts', r.closingCosts, { pct: i.closingCostPct, inputs: ['price', 'closingCostPct'] }),
        plus('firstPoints', r.firstPoints, { pct: i.firstPointsPct, result: 'firstLoan', inputs: ['firstPointsPct'] }),
        plus('firstFees', r.firstFees, { inputs: ['firstFees'] }),
        plus('secondFee', r.secondFee, { pct: i.secondFeePct, result: 'secondLoan', inputs: ['secondFeePct'] }),
        plus('reserveNeeded', r.reserveNeeded, { result: 'reserveNeeded' }),
      ]

    case 'myCash':
      return [
        plus('totalUses', r.totalUses, { result: 'totalUses' }),
        minus('firstLoan', r.firstLoan, { result: 'firstLoan' }),
        minus('secondLoan', r.secondLoan, { result: 'secondLoan' }),
      ]

    case 'incomeBeforeReserves': {
      const terms = [
        plus('rent', i.rent, { inputs: ['rent'] }),
        minus('vacancy', i.rent - r.collectedRent, { pct: i.vacancyPct, inputs: ['vacancyPct'] }),
        minus('management', r.management, { pct: i.managementPct, inputs: ['managementPct'] }),
        minus('maintenance', r.maintenance, { pct: i.maintenancePct, inputs: ['maintenancePct'] }),
        minus('taxesMonthly', i.taxesMonthly, { inputs: ['taxesMonthly'] }),
        minus('insuranceMonthly', i.insuranceMonthly, { inputs: ['insuranceMonthly'] }),
      ]
      if (i.otherMonthly !== null) terms.push(minus('otherMonthly', i.otherMonthly, { inputs: ['otherMonthly'] }))
      return terms
    }

    case 'valueLimit':
      return [
        plus('arv', i.arv, { inputs: ['arv'] }),
        { op: '×', label: 'refiMaxLtv', value: i.refiMaxLtv, as: 'percent', inputs: ['refiMaxLtv'] },
      ]

    case 'coverageLimit':
      return [
        plus('incomeBeforeReserves', r.incomeBeforeReserves, { result: 'incomeBeforeReserves' }),
        { op: '÷', label: 'refiMinCoverage', value: i.refiMinCoverage, as: 'number', inputs: ['refiMinCoverage'] },
        loanPerDollar,
      ]

    case 'cashFlowLimit':
      return [
        plus('incomeBeforeReserves', r.incomeBeforeReserves, { result: 'incomeBeforeReserves' }),
        minus('reservesMonthly', r.reservesMonthly, { pct: i.reservesPct, inputs: ['rent', 'reservesPct'] }),
        minus('minMonthlyProfit', i.minMonthlyProfit, { inputs: ['minMonthlyProfit'] }),
        loanPerDollar,
      ]

    case 'newLoan':
      return [
        plus('cashFlowLimit', r.cashFlowLimit, { result: 'cashFlowLimit' }),
        { op: 'min', label: 'coverageLimit', value: r.coverageLimit, as: 'money', result: 'coverageLimit' },
        { op: 'min', label: 'valueLimit', value: r.valueLimit, as: 'money', result: 'valueLimit' },
        { op: 'max', label: 'neverBelowZero', value: 0, as: 'money' },
      ]

    case 'refinanceCash':
      return [
        plus('newLoan', r.newLoan, { result: 'newLoan' }),
        minus('refinanceCosts', r.refinanceCosts, { pct: i.refiCostPct, inputs: ['refiCostPct'] }),
      ]

    case 'totalToPayBack':
      return [
        plus('firstLoan', r.firstLoan, { result: 'firstLoan' }),
        plus('secondLoan', r.secondLoan, { result: 'secondLoan' }),
        plus('myCash', r.myCash, { result: 'myCash' }),
      ]

    case 'leftOver':
      return [
        plus('refinanceCash', r.refinanceCash, { result: 'refinanceCash' }),
        minus('totalToPayBack', r.totalToPayBack, { result: 'totalToPayBack' }),
      ]

    case 'loanNeeded':
      return [
        plus('totalToPayBack', r.totalToPayBack, { result: 'totalToPayBack' }),
        { op: '÷', label: 'shareLeftAfterRefinanceCosts', value: 1 - i.refiCostPct, as: 'percent', inputs: ['refiCostPct'] },
      ]

    case 'newPayment':
      return [
        plus('newLoan', r.newLoan, { result: 'newLoan' }),
        { ...loanPerDollar, op: '÷' },
      ]

    case 'monthlyProfit':
      return [
        plus('incomeBeforeReserves', r.incomeBeforeReserves, { result: 'incomeBeforeReserves' }),
        minus('reservesMonthly', r.reservesMonthly, { pct: i.reservesPct, inputs: ['rent', 'reservesPct'] }),
        minus('newPayment', r.newPayment, { result: 'newPayment' }),
      ]

    case 'coverage':
      if (r.coverage === null) return []
      return [
        plus('incomeBeforeReserves', r.incomeBeforeReserves, { result: 'incomeBeforeReserves' }),
        { op: '÷', label: 'newPayment', value: r.newPayment, as: 'money', result: 'newPayment' },
      ]

    case 'profitAtValueLimit':
      return [
        plus('incomeBeforeReserves', r.incomeBeforeReserves, { result: 'incomeBeforeReserves' }),
        minus('reservesMonthly', r.reservesMonthly, { pct: i.reservesPct, inputs: ['rent', 'reservesPct'] }),
        minus('paymentAtValueLimit', monthlyPayment(r.valueLimit, i.refiRate, i.refiYears), {
          result: 'valueLimit',
          inputs: refiTerms,
        }),
      ]
  }
}
