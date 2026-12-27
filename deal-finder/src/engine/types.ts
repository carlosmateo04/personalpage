/**
 * Everything the calculator needs to know about one house and one funding plan.
 *
 * Percentages are fractions (0.15 means 15%). Money is in dollars, unrounded.
 * `null` means "not known yet". It is never treated as zero.
 */
export type SecondLoanKind = 'none' | 'gap' | 'seller' | 'private' | 'equity_line' | 'business_credit'

export interface PlanInputs {
  price: number
  renovation: number
  contingencyPct: number
  /** After-repair value used for decisions: the low or middle figure, never the high one. */
  arv: number
  /** Monthly rent used for decisions. */
  rent: number
  monthsToRefinance: number
  closingCostPct: number
  /** Taxes, insurance and utilities per month while the house is being renovated. */
  holdingMonthly: number

  firstPctOfPrice: number
  firstPctOfRenovation: number
  /** The first lender's cap as a share of after-repair value, if it has one. */
  firstMaxPctOfArv: number | null
  firstRate: number
  firstPointsPct: number
  firstFees: number
  firstExtensionPct: number | null

  secondKind: SecondLoanKind
  secondRate: number
  secondFeePct: number
  /** True when the second loan also holds the money for monthly payments and contingency. */
  secondHoldsReserve: boolean

  taxesMonthly: number
  insuranceMonthly: number
  /** Ground rent, HOA and similar. Optional: `null` is left out and reported, not treated as zero. */
  otherMonthly: number | null
  vacancyPct: number
  maintenancePct: number
  reservesPct: number
  /** Share of collected rent. */
  managementPct: number

  refiMaxLtv: number
  refiRate: number
  refiYears: number
  refiCostPct: number
  refiMinCoverage: number
  minMonthlyProfit: number

  sellCostPct: number
}

/** The same inputs before everything has been filled in. */
export type DraftInputs = { [K in keyof PlanInputs]: PlanInputs[K] | null }

export type LimitName = 'value' | 'coverage' | 'cashFlow'

export interface PlanResult {
  // Buying and renovating
  downPayment: number
  closingCosts: number
  contingency: number
  firstLoan: number
  firstPoints: number
  firstFees: number
  secondLoan: number
  secondFee: number
  payoff: number
  firstInterestMonthly: number
  secondInterestMonthly: number
  carryMonthly: number
  /** Every monthly payment until the refinance, plus contingency. */
  reserveNeeded: number
  totalUses: number
  /** Purchase, renovation and closing money that neither loan covers. */
  myCashAtClosing: number
  /** Payments and contingency that neither loan covers. */
  myCashDuringRenovation: number
  myCash: number
  myMonthly: number
  /** True when the second loan was asked to hold the reserve but its own cost makes that impossible. */
  reserveCannotBeBorrowed: boolean

  // Refinancing into one loan
  valueLimit: number
  coverageLimit: number
  cashFlowLimit: number
  newLoan: number
  bindingLimit: LimitName
  refinanceCosts: number
  refinanceCash: number
  totalToPayBack: number
  /** True when the refinance clears every loan, whether or not my own cash comes back too. */
  paysOffLoans: boolean
  leftOver: number
  /** The single new loan that would pay back everything, including its own costs. */
  loanNeeded: number

  // Renting
  collectedRent: number
  management: number
  maintenance: number
  operatingCosts: number
  incomeBeforeReserves: number
  reservesMonthly: number
  newPayment: number
  monthlyProfit: number
  coverage: number | null
  /** What the rent would make or lose each month if the bank lent the full value limit. */
  profitAtValueLimit: number
}
