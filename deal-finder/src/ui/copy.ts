/** Every word the app uses for a calculator result. Kept in one place so Spanish can be added beside it. */
import type { ExplainedKey, Failure, LimitName, PlanInputs, SecondLoanKind, Verdict } from '@/engine'
import type { Area, Confidence, FactId, FigureKey, SourceId, StepId, TermStatus } from '@/data/deal'
import type { CheckId, CheckStatus } from '@/data/checks'

export const APP_NAME = 'Stoop'

export const VERDICTS: Record<Verdict, { name: string; line: string }> = {
  go: { name: 'Go', line: 'One loan pays back everything, and the rent carries it.' },
  negotiate: { name: 'Negotiate', line: 'It does not work as it stands. It can at a lower price or with a changed plan.' },
  check_first: { name: 'Check first', line: 'The numbers work. Some important facts are not confirmed yet.' },
  pass: { name: 'Pass', line: 'No realistic price or funding plan makes this work.' },
}

export const FAILURES: Record<Failure, string> = {
  lender_forbids_second: 'The first lender does not allow the second loan, so this plan is off the table.',
  rent_cannot_carry: 'After expenses, the rent leaves nothing to carry a loan.',
  short_at_refinance: 'The refinance does not pay back everything.',
  over_monthly_limit: 'It needs more from you each month than your limit.',
  over_total_limit: 'It needs more of your own cash than your limit.',
  over_stress_reserve: 'If things go wrong, the shortfall is more than you said you could cover.',
}

export const LIMITS: Record<LimitName, { name: string; why: string }> = {
  value: { name: 'Value limit', why: 'The most a bank will lend on what the house is worth.' },
  coverage: { name: 'Coverage limit', why: 'The most the bank allows for this much rental income.' },
  cashFlow: { name: 'Cash flow limit', why: 'The most that still leaves your minimum monthly profit.' },
}

export const STEP_NAMES: Record<StepId, string> = {
  value: 'Value',
  rent: 'Rent',
  repairs: 'Repairs',
  funding: 'Funding',
  refinance: 'Refinance',
  checks: 'Checks',
  decision: 'Decision',
}

export const AREA_NAMES: Record<Area, string> = {
  baltimore_city: 'Baltimore City',
  baltimore_county: 'Baltimore County',
}

export const SOURCE_NAMES: Record<SourceId | TermStatus, string> = {
  asking: 'Asking price',
  my_offer: 'My offer',
  appraisal: 'Appraisal',
  renovated_sales: 'Renovated sales nearby',
  agent: "Agent's opinion",
  signed_lease: 'Signed lease',
  comparable_rentals: 'Similar rentals nearby',
  voucher: 'Voucher payment standard',
  signed_bid: 'Signed contractor bid',
  past_jobs: 'My past job prices',
  contractor: "Contractor's rough price",
  outside_estimate: 'Outside estimate',
  tax_record: 'Tax bill or state record',
  quote: 'Written quote',
  bills: 'Added up from bills and quotes',
  default: 'Planning default',
  guess: 'My guess',
  what_if: 'What-if slider',
  published: 'Published by the lender',
  quoted: 'Quoted to me',
  unverified: 'Not verified',
}

export const CONFIDENCE_NAMES: Record<Confidence, string> = {
  confirmed: 'Confirmed',
  estimate: 'Estimate',
  default: 'Planning default',
  unconfirmed: 'Not confirmed',
}

export const SECOND_KINDS: Record<SecondLoanKind, { name: string; note: string }> = {
  gap: { name: 'Gap lender', note: 'A short loan for the down payment and closing costs, paid off at the refinance.' },
  seller: { name: 'Seller financing', note: 'The seller carries part of the price as a second loan.' },
  private: { name: 'Private lender', note: 'A person you know, with a written note and an agreed payoff.' },
  equity_line: {
    name: 'Credit line on another rental',
    note: 'Keeps this house free of a second lien, but puts the other property at risk.',
  },
  business_credit: { name: 'Business credit', note: 'Last resort. Enter the rate after any promotion ends.' },
  none: { name: 'No second loan', note: 'The down payment and closing costs come from your own cash.' },
}

export const INPUT_NAMES: Record<keyof PlanInputs, string> = {
  price: 'Purchase price',
  renovation: 'Renovation cost',
  contingencyPct: 'Contingency',
  arv: 'Value after renovation',
  rent: 'Monthly rent',
  monthsToRefinance: 'Months until refinance',
  closingCostPct: 'Closing costs',
  holdingMonthly: 'Monthly costs while renovating',
  firstPctOfPrice: 'Share of price the first lender covers',
  firstPctOfRenovation: 'Share of renovation the first lender covers',
  firstMaxPctOfArv: "First lender's cap on after-repair value",
  firstRate: 'First loan rate',
  firstPointsPct: 'First loan points',
  firstFees: 'First loan flat fees',
  firstExtensionPct: 'Extension fee',
  secondKind: 'Second loan type',
  secondRate: 'Second loan rate',
  secondFeePct: 'Second loan fee',
  secondHoldsReserve: 'Second loan holds the reserve',
  taxesMonthly: 'Property taxes per month',
  insuranceMonthly: 'Insurance per month',
  otherMonthly: 'Ground rent or HOA per month',
  vacancyPct: 'Vacancy',
  maintenancePct: 'Maintenance',
  reservesPct: 'Reserves for big repairs',
  managementPct: 'Management',
  refiMaxLtv: 'Share of value the bank lends',
  refiRate: 'Refinance rate',
  refiYears: 'Years on the new loan',
  refiCostPct: 'Refinance costs',
  refiMinCoverage: 'Income needed per $1 of payment',
  minMonthlyProfit: 'My minimum monthly profit',
  sellCostPct: 'Costs to sell',
}

/** The step where each missing input is entered. */
export const INPUT_STEP: Partial<Record<keyof PlanInputs, StepId>> = {
  price: 'value',
  arv: 'value',
  rent: 'rent',
  taxesMonthly: 'rent',
  insuranceMonthly: 'rent',
  vacancyPct: 'rent',
  maintenancePct: 'rent',
  reservesPct: 'rent',
  managementPct: 'rent',
  renovation: 'repairs',
  contingencyPct: 'repairs',
  monthsToRefinance: 'repairs',
  holdingMonthly: 'repairs',
  closingCostPct: 'funding',
  firstPctOfPrice: 'funding',
  firstPctOfRenovation: 'funding',
  firstRate: 'funding',
  firstPointsPct: 'funding',
  firstFees: 'funding',
  secondRate: 'funding',
  secondFeePct: 'funding',
  refiMaxLtv: 'refinance',
  refiRate: 'refinance',
  refiYears: 'refinance',
  refiCostPct: 'refinance',
  refiMinCoverage: 'refinance',
  sellCostPct: 'refinance',
}

export const FIGURE_NAMES: Record<FigureKey, string> = {
  price: 'Purchase price',
  arvLow: 'Low value',
  arvMiddle: 'Middle value',
  arvHigh: 'High value',
  rentLow: 'Low rent',
  rentMiddle: 'Middle rent',
  rentHigh: 'High rent',
  taxesMonthly: INPUT_NAMES.taxesMonthly,
  insuranceMonthly: INPUT_NAMES.insuranceMonthly,
  otherMonthly: INPUT_NAMES.otherMonthly,
  vacancyPct: 'Vacancy, share of rent',
  maintenancePct: 'Maintenance, share of rent',
  reservesPct: 'Reserves, share of rent',
  managementPct: 'Management, share of collected rent',
  renovation: INPUT_NAMES.renovation,
  contingencyPct: INPUT_NAMES.contingencyPct,
  monthsRenovation: 'Months to renovate',
  monthsLicensing: 'Months for the rental license',
  monthsTenant: 'Months to find a tenant',
  monthsWaiting: 'Months you must own it first',
  holdingMonthly: INPUT_NAMES.holdingMonthly,
  closingCostPct: 'Closing costs, share of price',
  firstPctOfPrice: 'Covers this share of the price',
  firstPctOfRenovation: 'Covers this share of the renovation',
  firstMaxPctOfArv: 'Never more than this share of after-repair value',
  firstRate: 'Yearly rate',
  firstPointsPct: 'Points',
  firstFees: 'Flat fees',
  firstExtensionPct: 'Fee to extend the loan',
  secondRate: 'Yearly rate',
  secondFeePct: 'Fee',
  refiMaxLtv: 'Lends this share of the value',
  refiRate: 'Yearly rate',
  refiYears: 'Years to repay',
  refiCostPct: 'Refinance costs, share of the loan',
  refiMinCoverage: 'Income needed per $1 of payment',
  sellCostPct: 'Costs if you sell instead',
}

export const FACTS: Record<Exclude<FactId, `check:${string}`>, { name: string; next: string; step: StepId | 'photos' }> = {
  photos: { name: 'Photos', next: 'Add photos of the house', step: 'photos' },
  value: { name: 'Value after renovation', next: 'Find renovated sales nearby', step: 'value' },
  rent: { name: 'Rent', next: 'Find similar rentals nearby', step: 'rent' },
  renovation: { name: 'Renovation cost', next: 'Price it from a bid or past jobs', step: 'repairs' },
  taxes: { name: 'Property taxes', next: 'Look up the tax record', step: 'rent' },
  insurance: { name: 'Insurance', next: 'Get a written quote', step: 'rent' },
  first_loan_terms: { name: 'First loan terms', next: 'Get a quote or published terms', step: 'funding' },
  second_loan_terms: { name: 'Second loan terms', next: 'Get a quote or published terms', step: 'funding' },
  refinance_terms: { name: 'Refinance terms', next: 'Get a quote or published terms', step: 'refinance' },
}

export const CHECK_STATUS_NAMES: Record<CheckStatus, string> = {
  not_checked: 'Not checked',
  clear: 'Clear',
  problem: 'Problem',
  needs_person: 'Needs a person',
}

export const CHECK_TEXT: Record<CheckId, { name: string; ask: string }> = {
  ownership: {
    name: 'Owner, sales and taxes',
    ask: 'Who owns it, when did it last sell, and are the taxes and water bill paid?',
  },
  ground_rent: { name: 'Ground rent', ask: 'Is there ground rent? How much, who holds it, and can it be bought out?' },
  violations: {
    name: 'Violations and tax sale',
    ask: 'Any open violations, vacant building notice, condemnation or tax sale?',
  },
  permits: { name: 'Permits and zoning', ask: 'Do permits, zoning and the legal number of units match the plan?' },
  flood: { name: 'Flood zone and historic district', ask: 'Is it in a flood zone or a historic district?' },
  lead: {
    name: 'Lead paint',
    ask: 'Built before 1978? Then plan for lead registration and an inspection at each new tenant, unless it is certified lead-free.',
  },
  rental_license: { name: 'Rental license', ask: 'What does it take to register, inspect and license this house as a rental?' },
  occupant: { name: 'Occupant and lease', ask: 'Is anyone living there, and on what lease?' },
  vacant_insurance: {
    name: 'Insurance while vacant',
    ask: 'Do you have a quote that covers a vacant house under renovation?',
  },
  title_search: { name: 'Title search', ask: 'A title company must search for liens and unpaid bills.' },
  inspection: { name: 'Physical inspection', ask: 'Someone must inspect the roof, sewer line, wiring, structure and moisture.' },
  lender_approval: { name: 'Written lender approval', ask: 'Both lenders must approve the plan in writing.' },
}

export const EXPLAINED_NAMES: Record<ExplainedKey, { name: string; means: string }> = {
  firstLoan: { name: 'Hard money loan', means: 'What the first lender puts in.' },
  secondLoan: { name: 'Second loan', means: 'Borrowed for the down payment, closing costs, points and its own fee.' },
  payoff: { name: 'Payoff of both loans', means: 'What the refinance must pay the lenders.' },
  carryMonthly: { name: 'Monthly cost while renovating', means: 'Interest on both loans, plus taxes, insurance and utilities.' },
  reserveNeeded: {
    name: 'Payments plus contingency',
    means: 'Every monthly payment until the refinance, plus money for surprises.',
  },
  totalUses: { name: 'Everything the plan costs', means: 'From the purchase to the refinance.' },
  myCash: { name: 'My cash needed', means: 'What no loan covers, so you do.' },
  incomeBeforeReserves: { name: 'Income after expenses', means: 'Monthly rent after vacancy and running costs, before reserves.' },
  valueLimit: { name: LIMITS.value.name, means: LIMITS.value.why },
  coverageLimit: { name: LIMITS.coverage.name, means: LIMITS.coverage.why },
  cashFlowLimit: { name: LIMITS.cashFlow.name, means: LIMITS.cashFlow.why },
  newLoan: { name: 'Loan the rent supports', means: 'The smallest of the three limits.' },
  refinanceCash: { name: 'Cash from the refinance', means: 'The new loan after its own costs.' },
  totalToPayBack: { name: 'Everything to pay back', means: 'Both loans, plus the cash you put in.' },
  leftOver: { name: 'Left over or short', means: 'Refinance cash minus everything to pay back.' },
  loanNeeded: { name: 'One loan you need', means: 'The single loan that would pay back everything, including its own costs.' },
  newPayment: { name: 'Payment on the new loan', means: 'Principal and interest each month.' },
  monthlyProfit: { name: 'Monthly profit after refinance', means: 'What is left each month after every cost and reserve.' },
  coverage: { name: 'Coverage', means: 'Income for every $1 of loan payment.' },
  profitAtValueLimit: {
    name: 'Profit if you borrowed the full value limit',
    means: 'Many calculators stop at the value limit. This is what it would do to your month.',
  },
}

const TERMS: Record<string, string> = {
  shareOfPrice: 'Share of the price',
  shareOfRenovation: 'Share of the renovation',
  firstLenderCap: "No more than the lender's cap",
  downPayment: 'Price and renovation the first loan leaves',
  closingCosts: 'Closing costs',
  firstPoints: 'First loan points',
  firstFees: 'First loan flat fees',
  firstInterestUntilRefinance: 'First loan interest until the refinance',
  holdingUntilRefinance: 'Taxes, insurance and utilities until the refinance',
  contingency: 'Contingency',
  shareLeftAfterOwnCosts: 'Share left after its own costs',
  firstInterestMonthly: 'First loan interest',
  secondInterestMonthly: 'Second loan interest',
  secondFee: 'Second loan fee',
  vacancy: 'Empty months',
  management: 'Management',
  maintenance: 'Maintenance',
  reservesMonthly: 'Reserves for big repairs',
  loanPerDollarOfPayment: 'Loan for each $1 of monthly payment',
  refinanceCosts: 'Refinance costs',
  shareLeftAfterRefinanceCosts: 'Share left after refinance costs',
  paymentAtValueLimit: 'Payment on the full value limit',
  neverBelowZero: 'Never below zero',
}

export function termName(label: string): string {
  return TERMS[label] ?? EXPLAINED_NAMES[label as ExplainedKey]?.name ?? INPUT_NAMES[label as keyof PlanInputs] ?? label
}
