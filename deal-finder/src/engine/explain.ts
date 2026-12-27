import { loanForPayment, monthlyPayment } from './plan'
import { DELAY_MONTHS, STRESS, delayedRefinance, sellInstead, stressTest } from './scenarios'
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
  'loanNeededCosts',
  'newPayment',
  'monthlyProfit',
  'coverage',
  'profitAtValueLimit',
  'stressExtraCash',
  'delayPayments',
  'extensionFee',
  'delayTotal',
  'saleAfterCosts',
  'saleAfterPayoff',
  'saleProfit',
] as const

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
  /** Optional figures that are not known. They are left out of `value`, never counted as zero in silence. */
  leftOut: (keyof PlanInputs)[]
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

const OPTIONAL_IN: Partial<Record<ExplainedKey, keyof PlanInputs>> = {
  firstLoan: 'firstMaxPctOfArv',
  incomeBeforeReserves: 'otherMonthly',
  extensionFee: 'firstExtensionPct',
  delayTotal: 'firstExtensionPct',
}

export function explain(key: ExplainedKey, i: PlanInputs, r: PlanResult): Explanation {
  const optional = OPTIONAL_IN[key]
  return {
    key,
    value: valueOf(key, i, r),
    terms: termsFor(key, i, r),
    leftOut: optional && i[optional] === null ? [optional] : [],
  }
}

function valueOf(key: ExplainedKey, i: PlanInputs, r: PlanResult): number | null {
  switch (key) {
    case 'loanNeededCosts':
      return r.loanNeeded * i.refiCostPct
    case 'stressExtraCash':
      return stressTest(i, r).extraFromMe
    case 'delayPayments':
      return delayedRefinance(i, r).payments
    case 'extensionFee':
      return delayedRefinance(i, r).extensionFee
    case 'delayTotal':
      return delayedRefinance(i, r).total
    case 'saleAfterCosts':
      return i.arv - sellInstead(i, r).sellingCosts
    case 'saleAfterPayoff':
      return sellInstead(i, r).afterPayoff
    case 'saleProfit':
      return sellInstead(i, r).profit
    default:
      return r[key]
  }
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
  const neverBelowZero: Term = { op: 'max', label: 'neverBelowZero', value: 0, as: 'money' }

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
        ...(i.secondKind === 'none' ? [] : [minus('secondLoan', r.secondLoan, { result: 'secondLoan' })]),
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
        neverBelowZero,
      ]

    case 'cashFlowLimit':
      return [
        plus('incomeBeforeReserves', r.incomeBeforeReserves, { result: 'incomeBeforeReserves' }),
        minus('reservesMonthly', r.reservesMonthly, { pct: i.reservesPct, inputs: ['rent', 'reservesPct'] }),
        minus('minMonthlyProfit', i.minMonthlyProfit, { inputs: ['minMonthlyProfit'] }),
        loanPerDollar,
        neverBelowZero,
      ]

    case 'newLoan':
      return [
        plus('cashFlowLimit', r.cashFlowLimit, { result: 'cashFlowLimit' }),
        { op: 'min', label: 'coverageLimit', value: r.coverageLimit, as: 'money', result: 'coverageLimit' },
        { op: 'min', label: 'valueLimit', value: r.valueLimit, as: 'money', result: 'valueLimit' },
      ]

    case 'refinanceCash':
      return [
        plus('newLoan', r.newLoan, { result: 'newLoan' }),
        minus('loanNeededCosts', r.refinanceCosts, { pct: i.refiCostPct, inputs: ['refiCostPct'] }),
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

    case 'loanNeededCosts':
      return [
        plus('loanNeeded', r.loanNeeded, { result: 'loanNeeded' }),
        { op: '×', label: 'refiCostPct', value: i.refiCostPct, as: 'percent', inputs: ['refiCostPct'] },
      ]

    case 'stressExtraCash': {
      const extraRenovation = i.renovation * STRESS.renovationOver
      return [
        plus('extraRenovation', extraRenovation, { pct: STRESS.renovationOver, inputs: ['renovation'] }),
        plus('contingency', extraRenovation * i.contingencyPct, { pct: i.contingencyPct, inputs: ['contingencyPct'] }),
        plus('extraMonths', r.carryMonthly * i.monthsToRefinance * STRESS.timeOver, {
          result: 'carryMonthly',
          inputs: ['monthsToRefinance'],
        }),
      ]
    }

    case 'delayPayments':
      return [
        plus('carryMonthly', r.carryMonthly, { result: 'carryMonthly' }),
        { op: '×', label: 'delayMonths', value: DELAY_MONTHS, as: 'number' },
      ]

    case 'extensionFee':
      if (i.firstExtensionPct === null) return []
      return [
        plus('firstLoan', r.firstLoan, { result: 'firstLoan' }),
        { op: '×', label: 'firstExtensionPct', value: i.firstExtensionPct, as: 'percent', inputs: ['firstExtensionPct'] },
      ]

    case 'delayTotal': {
      const { payments, extensionFee } = delayedRefinance(i, r)
      const terms = [plus('delayPayments', payments, { result: 'delayPayments' })]
      if (extensionFee !== null) terms.push(plus('extensionFee', extensionFee, { result: 'extensionFee' }))
      return terms
    }

    case 'saleAfterCosts':
      return [
        plus('arv', i.arv, { inputs: ['arv'] }),
        minus('sellingCosts', i.arv * i.sellCostPct, { pct: i.sellCostPct, inputs: ['sellCostPct'] }),
      ]

    case 'saleAfterPayoff':
      return [
        plus('saleAfterCosts', i.arv - i.arv * i.sellCostPct, { result: 'saleAfterCosts' }),
        minus('payoff', r.payoff, { result: 'payoff' }),
      ]

    case 'saleProfit':
      return [
        plus('saleAfterPayoff', sellInstead(i, r).afterPayoff, { result: 'saleAfterPayoff' }),
        minus('myCash', r.myCash, { result: 'myCash' }),
      ]
  }
}

/**
 * The steps worth showing. A floor or an amount of $0 only matters when it changes the result, but the
 * first step always stays, because the others start from it.
 */
export function shownTerms({ terms, value }: Explanation): Term[] {
  return terms.filter((t, at) => at === 0 || (t.op === 'max' ? t.value === value : t.op !== '+' || t.value !== 0))
}
