import type { LimitName, PlanInputs, PlanResult } from './types'

/** Monthly payment per dollar borrowed on a fully amortising loan. */
function paymentFactor(annualRate: number, years: number): number {
  const months = years * 12
  const monthlyRate = annualRate / 12
  if (monthlyRate === 0) return 1 / months
  return monthlyRate / (1 - (1 + monthlyRate) ** -months)
}

export function monthlyPayment(loan: number, annualRate: number, years: number): number {
  return loan * paymentFactor(annualRate, years)
}

export function loanForPayment(payment: number, annualRate: number, years: number): number {
  return payment / paymentFactor(annualRate, years)
}

/** Loan sizes already agreed, used to see who pays when costs run over after closing. */
export interface FixedLoans {
  first: number
  second: number
}

export function evaluatePlan(i: PlanInputs, fixedLoans?: FixedLoans): PlanResult {
  const months = i.monthsToRefinance

  // --- Buying and renovating -------------------------------------------------
  const closingCosts = i.price * i.closingCostPct
  const contingency = i.renovation * i.contingencyPct

  const firstWanted = i.price * i.firstPctOfPrice + i.renovation * i.firstPctOfRenovation
  const firstCap = i.firstMaxPctOfArv === null ? Infinity : i.arv * i.firstMaxPctOfArv
  const firstLoan = fixedLoans?.first ?? Math.min(firstWanted, firstCap)
  const firstPoints = firstLoan * i.firstPointsPct
  const firstInterestMonthly = (firstLoan * i.firstRate) / 12
  const downPayment = i.price + i.renovation - firstLoan

  // What the second loan must cover before its own fee and interest.
  const gap = Math.max(0, downPayment + closingCosts + firstPoints + i.firstFees)
  const reserveBeforeSecond = months * (firstInterestMonthly + i.holdingMonthly) + contingency

  const hasSecond = i.secondKind !== 'none'
  const secondMonthlyRate = i.secondRate / 12
  // Each dollar of the second loan loses its own fee, and its own interest too when it holds the reserve.
  const keptIfHoldingReserve = 1 - i.secondFeePct - months * secondMonthlyRate
  const reserveCannotBeBorrowed = hasSecond && i.secondHoldsReserve && keptIfHoldingReserve <= 0

  let secondLoan = 0
  if (fixedLoans) secondLoan = fixedLoans.second
  else if (hasSecond && i.secondHoldsReserve && !reserveCannotBeBorrowed)
    secondLoan = (gap + reserveBeforeSecond) / keptIfHoldingReserve
  else if (hasSecond) secondLoan = gap / (1 - i.secondFeePct)

  const secondFee = secondLoan * i.secondFeePct
  const secondInterestMonthly = secondLoan * secondMonthlyRate
  const carryMonthly = firstInterestMonthly + secondInterestMonthly + i.holdingMonthly
  const reserveNeeded = months * carryMonthly + contingency
  const payoff = firstLoan + secondLoan

  const costsAtClosing = i.price + i.renovation + closingCosts + firstPoints + i.firstFees + secondFee
  const totalUses = costsAtClosing + reserveNeeded
  const myCashAtClosing = Math.max(0, costsAtClosing - payoff)
  const heldForReserve = Math.max(0, payoff - costsAtClosing)
  const myCashDuringRenovation = Math.max(0, reserveNeeded - heldForReserve)
  const myCash = myCashAtClosing + myCashDuringRenovation
  const myMonthly = months > 0 ? Math.min(carryMonthly, myCashDuringRenovation / months) : 0

  // --- Renting ---------------------------------------------------------------
  const collectedRent = i.rent * (1 - i.vacancyPct)
  const management = collectedRent * i.managementPct
  const maintenance = i.rent * i.maintenancePct
  const operatingCosts =
    management + maintenance + i.taxesMonthly + i.insuranceMonthly + (i.otherMonthly ?? 0)
  const incomeBeforeReserves = collectedRent - operatingCosts
  const reservesMonthly = i.rent * i.reservesPct
  const incomeAfterReserves = incomeBeforeReserves - reservesMonthly

  // --- Refinancing into one loan ---------------------------------------------
  const valueLimit = i.arv * i.refiMaxLtv
  const largestLoan = (payment: number) => Math.max(0, loanForPayment(payment, i.refiRate, i.refiYears))
  const coverageLimit = largestLoan(incomeBeforeReserves / i.refiMinCoverage)
  const cashFlowLimit = largestLoan(incomeAfterReserves - i.minMonthlyProfit)
  const limits: [LimitName, number][] = [
    ['cashFlow', cashFlowLimit],
    ['coverage', coverageLimit],
    ['value', valueLimit],
  ]
  const [bindingLimit, newLoan] = limits.reduce((a, b) => (b[1] < a[1] ? b : a))
  const newPayment = monthlyPayment(newLoan, i.refiRate, i.refiYears)
  const refinanceCosts = newLoan * i.refiCostPct
  const refinanceCash = newLoan - refinanceCosts
  const totalToPayBack = payoff + myCash

  return {
    downPayment,
    closingCosts,
    contingency,
    firstLoan,
    firstPoints,
    firstFees: i.firstFees,
    secondLoan,
    secondFee,
    payoff,
    firstInterestMonthly,
    secondInterestMonthly,
    carryMonthly,
    reserveNeeded,
    totalUses,
    myCashAtClosing,
    myCashDuringRenovation,
    myCash,
    myMonthly,
    reserveCannotBeBorrowed,

    valueLimit,
    coverageLimit,
    cashFlowLimit,
    newLoan,
    bindingLimit,
    refinanceCosts,
    refinanceCash,
    totalToPayBack,
    paysOffLoans: refinanceCash >= payoff,
    leftOver: refinanceCash - totalToPayBack,
    loanNeeded: totalToPayBack / (1 - i.refiCostPct),

    collectedRent,
    management,
    maintenance,
    operatingCosts,
    incomeBeforeReserves,
    reservesMonthly,
    newPayment,
    monthlyProfit: incomeAfterReserves - newPayment,
    coverage: newPayment > 0 ? incomeBeforeReserves / newPayment : null,
    profitAtValueLimit: incomeAfterReserves - monthlyPayment(valueLimit, i.refiRate, i.refiYears),
  }
}
