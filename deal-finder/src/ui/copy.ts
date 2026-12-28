/** Every word the app uses for a calculator result. Kept in one place so Spanish can be added beside it. */
import {
  DELAY_MONTHS,
  STRESS,
  type Assessment,
  type CompleteAssessment,
  type ExplainedKey,
  type Failure,
  type LenderPermission,
  type LimitName,
  type PlanInputs,
  type PlanResult,
  type SecondLoanKind,
  type Verdict,
} from '@/engine'
import { money, moneyUnder, percent } from '@/format'
import type { Area, Confidence, FactId, FigureKey, SourceId, StepId, TermStatus } from '@/data/deal'
import type { CheckId, CheckStatus } from '@/data/checks'
import type { LeftOut, Pick, WorkClue } from '@/data/recommend'
import type { TurnedDown, Work } from '@/data/settings'
import type { SourceId as FinderSource } from '@/finder/hunt'

export const APP_NAME = 'Stoop'

export const VERDICTS: Record<Verdict, { name: string; line: string }> = {
  go: { name: 'Go', line: 'One loan pays back everything, and the rent carries it.' },
  negotiate: { name: 'Negotiate', line: 'It does not work as it stands. It can at a lower price or with a changed plan.' },
  check_first: { name: 'Check first', line: 'The numbers work. Some important facts are not confirmed yet.' },
  pass: { name: 'Pass', line: 'No realistic price makes this work with this funding plan.' },
}

const FAILURES: Record<Failure, string> = {
  lender_forbids_second: 'The first lender does not allow the second loan, so this plan is off the table.',
  rent_cannot_carry: 'After expenses, the rent leaves nothing to carry a loan.',
  short_at_refinance: 'The refinance does not pay back everything.',
  over_monthly_limit: 'It needs more from you each month than your limit.',
  over_total_limit: 'It needs more of your own cash than your limit.',
  over_stress_reserve: 'If things go wrong, the shortfall is more than you said you could cover.',
}

export function failureText(failure: Failure, { expected, inputs }: CompleteAssessment): string {
  return failure === 'rent_cannot_carry' && expected.monthlyProfit > 0
    ? `Even with no loan, the rent leaves ${money(expected.monthlyProfit)} a month. Your minimum is ${money(inputs.minMonthlyProfit)}.`
    : FAILURES[failure]
}

/** Why no price works. The missing second loan is only to blame when some price would pay everything back. */
export function passLine(a: CompleteAssessment): string {
  if (a.failures.includes('lender_forbids_second')) return FAILURES.lender_forbids_second
  if (a.highestPriceReturningCash === null)
    return a.expected.newLoan > 0
      ? 'No price is low enough for one loan to pay this back.'
      : a.expected.monthlyProfit > 0
        ? 'The rent cannot carry a loan and still leave your minimum profit, whatever the price.'
        : 'The rent cannot carry a loan, whatever the price.'
  return a.inputs.secondKind === 'none' ? 'No realistic price makes this work without a second loan.' : VERDICTS.pass.line
}

/** What the checks add up to. They can all be clear on a house whose numbers fail. */
export function checksLine(open: number, forClosing: number, a: Assessment): { title: string; line: string } {
  if (open > 0) return { title: `${open} still open`, line: 'A house reaches Go only when all of these are clear.' }
  const go = a.status === 'complete' && a.verdict === 'go'
  const title = forClosing === 0 ? 'Every check is clear' : go ? 'Ready for an offer' : 'Clear so far'
  if (a.status !== 'complete') return { title, line: 'Some numbers are still missing.' }
  if (!go) return { title, line: `But the numbers say ${VERDICTS[a.verdict].name}, so this is not ready for an offer.` }
  return { title, line: forClosing === 0 ? 'Nice work. You asked the hard questions first.' : `${forClosing} more to finish before you close.` }
}

export const LIMITS: Record<LimitName, { name: string; why: string }> = {
  value: { name: 'Value limit', why: 'The most a bank will lend on what the house is worth.' },
  coverage: { name: 'Coverage limit', why: 'The most the bank allows for this much rental income.' },
  cashFlow: { name: 'Cash flow limit', why: 'The most that still leaves your minimum monthly profit.' },
}

export function limitWhy(limit: LimitName, value: number): string {
  if (value > 0) return LIMITS[limit].why
  if (limit === 'cashFlow') return 'No loan of any size leaves your minimum monthly profit.'
  return limit === 'coverage' ? 'The rent leaves no income for a bank to lend on.' : 'The house has no value to lend on.'
}

/** The new loan is only "what the rent supports" when the rent is what holds it back. */
export function newLoanName(r: PlanResult): string {
  return r.bindingLimit === 'value' ? 'Loan the value allows' : 'Loan the rent supports'
}

/** What `leftOver` means. Clearing the loans and getting my own cash back are two different things. */
export function leftOverName(r: PlanResult): string {
  if (r.leftOver >= 0) return 'left after paying everything back'
  return r.paysOffLoans ? 'of my cash not returned' : 'short of paying everything back'
}

export const RESERVE_COSTS_TOO_MUCH = 'The second loan costs too much to cover its own payments for this long.'

export const paysOffName = (kind: SecondLoanKind) => (kind === 'none' ? 'Pays off the loan' : 'Pays off both loans')

export const PERMISSION_NAMES: Record<LenderPermission, string> = { yes: 'Yes', no: 'No', not_confirmed: 'Not confirmed' }

/** Where the stress test's changed numbers come from. */
export const STRESS_NOTES: Partial<Record<keyof PlanInputs, string>> = {
  renovation: `Stress test, ${percent(STRESS.renovationOver)} over`,
  monthsToRefinance: `Stress test, ${percent(STRESS.timeOver)} longer`,
  rent: `Stress test, ${percent(STRESS.rentDown)} lower`,
  arv: `Stress test, ${percent(STRESS.valueDown)} lower`,
  refiRate: 'Stress test, 1 point higher',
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
  refiCostPct: 'Refinance costs, share of the loan',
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

/** Each open fact leads to the question that settles it. */
export const FACTS: Record<
  Exclude<FactId, `check:${string}` | `problem:${string}`>,
  { name: string; next: string; at: { step: StepId; question: string } | 'photos' }
> = {
  photos: { name: 'Photos', next: 'Add photos of the house', at: 'photos' },
  value: { name: 'Value after renovation', next: 'Find renovated sales nearby, low to high', at: { step: 'value', question: 'arv' } },
  rent: { name: 'Rent', next: 'Find similar rentals nearby, low to high', at: { step: 'rent', question: 'rent' } },
  taxes: { name: 'Property taxes', next: 'Look up the tax record', at: { step: 'rent', question: 'taxes' } },
  insurance: { name: 'Insurance', next: 'Get a written quote', at: { step: 'rent', question: 'insurance' } },
  other: { name: 'Ground rent or HOA', next: 'Enter it, or 0 if there is none', at: { step: 'rent', question: 'insurance' } },
  renovation: { name: 'Renovation cost', next: 'Price it from a bid or past jobs', at: { step: 'repairs', question: 'cost' } },
  holding: { name: 'Cost of the empty house', next: 'Add up the bills and quotes', at: { step: 'repairs', question: 'holding' } },
  first_loan_terms: { name: 'First loan terms', next: 'Get a quote or published terms', at: { step: 'funding', question: 'first' } },
  second_loan_terms: { name: 'Second loan terms', next: 'Get a quote or published terms', at: { step: 'funding', question: 'cost' } },
  refinance_terms: { name: 'Refinance terms', next: 'Get a quote or published terms', at: { step: 'refinance', question: 'terms' } },
}

export const CHECK_STATUS_NAMES: Record<CheckStatus, string> = {
  not_checked: 'Not checked',
  clear: 'Clear',
  problem: 'Problem',
  needs_person: 'Needs a person',
}

export const CHECK_TEXT: Record<CheckId, { name: string; ask: string }> = {
  refinance_lender: {
    name: 'A refinance lender for this house',
    ask: 'Has a lender told you in writing that it refinances houses at this address, at this loan size, and will pay off every loan on it? Several rental lenders do not lend in Baltimore City. Ask how long you must own it first, and what changes if a second loan paid for more than the purchase.',
  },
  ownership: {
    name: 'Owner, sales and taxes',
    ask: 'Who owns it, when did it last sell, and are the taxes and water bill paid?',
  },
  ground_rent: {
    name: 'Ground rent',
    ask: 'Is there ground rent? How much, who holds it, and can it be bought out? Some lenders will not refinance a house that has it.',
  },
  violations: {
    name: 'Violations and tax sale',
    ask: 'Any open violations, vacant building notice, condemnation or tax sale? In Baltimore City, a vacant building notice blocks the rental license until it is cleared, and can raise the property tax.',
  },
  permits: { name: 'Permits and zoning', ask: 'Do permits, zoning and the legal number of units match the plan?' },
  flood: { name: 'Flood zone and historic district', ask: 'Is it in a flood zone or a historic district?' },
  lead: {
    name: 'Lead paint',
    ask: 'Built before 1978? Then register it with the state and pass a lead inspection before each new tenant, unless it is certified lead-free.',
  },
  rental_license: {
    name: 'Rental license',
    ask: 'What does it take to register, inspect and license this house? In Baltimore City the license must be in place before you offer it for rent.',
  },
  occupant: {
    name: 'Occupant and lease',
    ask: 'Is anyone living there, and on what lease? A tenant may have the right to match your offer first, which adds about a month.',
  },
  vacant_insurance: {
    name: 'Insurance while vacant',
    ask: 'Do you have a quote that covers a vacant house under renovation?',
  },
  title_search: { name: 'Title search', ask: 'A title company must search for liens and unpaid bills.' },
  inspection: { name: 'Physical inspection', ask: 'Someone must inspect the roof, sewer line, wiring, structure and moisture.' },
  lender_approval: { name: 'Written lender approval', ask: 'Every lender must approve this plan in writing. If the price or a loan changes, ask again.' },
}

export const EXPLAINED_NAMES: Record<ExplainedKey, { name: string; means: string }> = {
  firstLoan: { name: 'Hard money loan', means: 'What the first lender puts in.' },
  secondLoan: { name: 'Second loan', means: 'Borrowed for the down payment, closing costs, points and its own fee.' },
  payoff: { name: 'Loans to pay off', means: 'What the refinance must pay the lenders.' },
  carryMonthly: { name: 'Monthly cost while renovating', means: 'Interest on what you borrowed, plus taxes, insurance and utilities.' },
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
  newLoan: { name: 'New loan', means: 'The largest loan that stays inside all three limits.' },
  refinanceCash: { name: 'Cash from the refinance', means: 'The new loan after its own costs.' },
  totalToPayBack: { name: 'Everything to pay back', means: 'What you borrowed, plus the cash you put in.' },
  leftOver: { name: 'Left over or short', means: 'Refinance cash minus everything to pay back.' },
  loanNeeded: { name: 'One loan you need', means: 'The single loan that would pay back everything, including its own costs.' },
  loanNeededCosts: { name: 'Refinance costs', means: 'What that one loan would cost to take out.' },
  newPayment: { name: 'Payment on the new loan', means: 'Principal and interest each month.' },
  monthlyProfit: { name: 'Monthly profit after refinance', means: 'What is left each month after every cost and reserve.' },
  coverage: { name: 'Coverage', means: 'Income for every $1 of loan payment.' },
  profitAtValueLimit: {
    name: 'Profit if you borrowed the full value limit',
    means: 'Many calculators stop at the value limit. This is what it would do to your month.',
  },
  stressExtraCash: {
    name: 'Extra cash if no lender lends more',
    means: 'What the overrun and the extra months would ask of you, on top of the plan.',
  },
  delayPayments: { name: `${DELAY_MONTHS} more monthly payments`, means: 'With no rent coming in.' },
  extensionFee: { name: 'Fee to extend the first loan', means: 'What the first lender charges for more time.' },
  delayTotal: { name: 'What a late refinance costs you', means: 'No loan was sized to cover these months.' },
  saleAfterCosts: { name: 'Sale price after selling costs', means: 'What the sale brings in before any loan is paid.' },
  saleAfterPayoff: { name: 'After paying off what you borrowed', means: 'What is left of the sale once the lenders are paid.' },
  saleProfit: { name: 'Ahead or behind if you sell', means: 'What is left once the lenders are paid and your own cash is back.' },
}

export function explainedMeans(key: ExplainedKey, i: PlanInputs, r: PlanResult): string {
  if (key === 'valueLimit') return limitWhy('value', r.valueLimit)
  if (key === 'coverageLimit') return limitWhy('coverage', r.coverageLimit)
  if (key === 'cashFlowLimit') return limitWhy('cashFlow', r.cashFlowLimit)
  return key === 'secondLoan' && i.secondHoldsReserve && !r.reserveCannotBeBorrowed
    ? 'Borrowed for the down payment, closing costs, points and its own fee, and for the monthly payments and contingency until the refinance.'
    : EXPLAINED_NAMES[key].means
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
  extraRenovation: 'Extra renovation',
  extraMonths: 'Payments for the extra months',
  delayMonths: 'Months late',
  sellingCosts: 'Costs to sell',
}

export function termName(label: string): string {
  return TERMS[label] ?? EXPLAINED_NAMES[label as ExplainedKey]?.name ?? INPUT_NAMES[label as keyof PlanInputs] ?? label
}

// --- Finding houses ---------------------------------------------------------------------------------

export const WORK_NAMES: Record<Work, { name: string; most: string; what: string }> = {
  light: { name: 'Light', most: 'Light work only', what: 'Paint, floors and fixtures' },
  medium: { name: 'Medium', most: 'Up to medium work', what: 'New kitchen and baths, some wiring or pipes' },
  full: { name: 'Full', most: 'Anything', what: 'Down to the studs, with everything new' },
}

/** Why the app expects this much work in a house nobody has seen yet. */
export const WORK_CLUES: Record<WorkClue, string> = {
  vacant_notice: 'The City has an open vacant building notice on it, so expect a full renovation.',
  city_owned: 'The City sells it vacant, so expect a full renovation.',
  far_below: 'It costs far less than renovated houses nearby, so expect a full renovation.',
  below: 'It costs less than renovated houses nearby, so expect medium work.',
  close_to: 'It costs almost as much as renovated houses nearby, so light work may do.',
  no_clue: 'Nothing says how much work it needs.',
}

export const LEFT_OUT: Record<LeftOut, string> = {
  area: 'not in your area',
  price: 'above your highest price',
  work: 'need more work than you want',
  beds: 'have too few bedrooms',
  no_price: 'have no price',
  no_size: 'have no recorded size',
  no_value: 'have too few renovated sales nearby to value them',
  no_rent: 'are in a ZIP code without a known rent',
  hidden: 'you turned down',
  saved: 'you already saved',
}

export const TURN_DOWN: Record<TurnedDown, string> = {
  area: "I don't like the area",
  condition: 'It needs too much work',
  price: 'It costs too much',
  other: 'Something else',
}

export const FINDER_SOURCES: Record<FinderSource, { name: string; what: string }> = {
  rentcast: { name: 'Regular listings', what: 'Houses for sale by agents and owners, from RentCast' },
  city: { name: "The City's own houses", what: 'Vacant houses Baltimore City sells, from its open list' },
  sales: { name: 'Sold houses', what: 'Sales recorded by the State of Maryland' },
  records: { name: 'Property records', what: 'Size, age and assessment, from the State of Maryland' },
  vacant: { name: 'Vacant building notices', what: 'Open notices from Baltimore City' },
  rehabs: { name: 'Renovation permits', what: 'Permits for vacant buildings from Baltimore City' },
  rents: { name: 'Rents', what: 'HUD fair market rents by ZIP code' },
}

/** The one thing to know about a found house, and the fact beside it. */
export function pickLine({ a, mostToPay, mostForRepairs, work, house }: Pick): { line: string; beside: string } {
  const { price, renovation } = a.inputs
  const asks = house.priceKind === 'city_set' ? `The City asks ${money(price)}.` : `The asking price is ${money(price)}.`
  if (a.failures.length === 0)
    return { line: `Works at ${money(price)}`, beside: mostToPay && mostToPay > price ? `Up to ${moneyUnder(mostToPay)} would still work.` : asks }
  if (a.verdict === 'negotiate' && mostToPay) return { line: `Offer ${moneyUnder(mostToPay)} or less`, beside: asks }
  const lower = mostToPay === null || house.priceKind === 'city_set' ? Infinity : price - mostToPay
  const cheaper = mostForRepairs === null ? Infinity : renovation - mostForRepairs
  if (lower === Infinity && cheaper === Infinity) return { line: 'No price makes this work', beside: passLine(a) }
  if (lower < cheaper) return { line: `Would work at ${moneyUnder(mostToPay!)} or less`, beside: asks }
  return {
    line: `Would work if the repairs cost ${moneyUnder(mostForRepairs!)} or less`,
    beside: `Expect about ${money(renovation)} for ${WORK_NAMES[work].name.toLowerCase()} work.`,
  }
}
