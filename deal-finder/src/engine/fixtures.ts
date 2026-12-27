import type { PlanInputs } from './types'

/** The shared inputs of the worked example. Illustrative figures, not market quotes. */
export function workedExample(price: number, overrides: Partial<PlanInputs> = {}): PlanInputs {
  return {
    price,
    renovation: 45_000,
    contingencyPct: 0.15,
    arv: 270_000,
    rent: 2_300,
    monthsToRefinance: 6,
    closingCostPct: 0.03,
    holdingMonthly: 400,

    firstPctOfPrice: 0.85,
    firstPctOfRenovation: 1,
    firstMaxPctOfArv: null,
    firstRate: 0.12,
    firstPointsPct: 0.02,
    firstFees: 0,
    firstExtensionPct: null,

    secondKind: 'gap',
    secondRate: 0.14,
    secondFeePct: 0.03,
    secondHoldsReserve: false,

    taxesMonthly: 270,
    insuranceMonthly: 110,
    otherMonthly: null,
    vacancyPct: 0.08,
    maintenancePct: 0.08,
    reservesPct: 0.07,
    managementPct: 0.1,

    refiMaxLtv: 0.75,
    refiRate: 0.07,
    refiYears: 30,
    refiCostPct: 0.03,
    refiMinCoverage: 1.2,
    minMonthlyProfit: 150,

    sellCostPct: 0.08,
    ...overrides,
  }
}
