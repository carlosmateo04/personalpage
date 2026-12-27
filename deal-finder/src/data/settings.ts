import type { Limits } from '@/engine'
import type { FigureKey } from './deal'

export type Theme = 'system' | 'light' | 'dark'

export interface Settings {
  setupDone: boolean
  theme: Theme
  limits: Limits
  minMonthlyProfit: number
  /** Starting values for new houses. Always shown as planning defaults until replaced by a real quote or bill. */
  defaults: Partial<Record<FigureKey, number>>
}

export function defaultSettings(): Settings {
  return {
    setupDone: false,
    theme: 'system',
    limits: { monthlyFromMe: 0, totalFromMe: 0, stressReserve: 0, lowestOfferPct: 0.25 },
    minMonthlyProfit: 150,
    defaults: {
      contingencyPct: 0.15,
      monthsRenovation: 4,
      monthsLicensing: 1,
      monthsTenant: 1,
      monthsWaiting: 6,
      closingCostPct: 0.03,

      firstPctOfPrice: 0.85,
      firstPctOfRenovation: 1,
      firstRate: 0.12,
      firstPointsPct: 0.02,
      firstFees: 0,

      secondRate: 0.14,
      secondFeePct: 0.03,

      vacancyPct: 0.08,
      maintenancePct: 0.08,
      reservesPct: 0.07,
      managementPct: 0.1,

      refiMaxLtv: 0.75,
      // Rental refinance quotes ran about 7.7% to 8% in December 2026.
      refiRate: 0.079,
      refiYears: 30,
      refiCostPct: 0.03,
      refiMinCoverage: 1.2,

      sellCostPct: 0.08,
    },
  }
}
