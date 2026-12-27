import { describe, expect, test } from 'vitest'
import { EXPLAINED, explain, replay } from './explain'
import { workedExample } from './fixtures'
import { evaluatePlan } from './plan'
import type { PlanInputs } from './types'

const cases: [string, PlanInputs][] = [
  ['$150,000', workedExample(150_000)],
  ['$80,000', workedExample(80_000)],
  ['second loan holds the reserve', workedExample(80_000, { secondHoldsReserve: true })],
  ['no second loan', workedExample(80_000, { secondKind: 'none' })],
  ['first loan capped by value', workedExample(80_000, { firstMaxPctOfArv: 0.4, firstFees: 1_200 })],
  ['value limit decides', workedExample(80_000, { arv: 120_000, otherMonthly: 12 })],
  ['rent too low for any loan', workedExample(80_000, { rent: 500 })],
]

describe.each(cases)('explanations with %s', (_name, inputs) => {
  const result = evaluatePlan(inputs)

  test.each(EXPLAINED)('the steps shown for %s really produce it', (key) => {
    const e = explain(key, inputs, result)
    expect(e.value).toBe(result[key])
    expect(replay(e.terms)).toBeCloseTo(e.value ?? 0, 4)
  })

  test.each(EXPLAINED)('every step of %s leads to another explained figure or to an input with a source', (key) => {
    for (const term of explain(key, inputs, result).terms) {
      if (term.op === 'max') continue // the "never below zero" rule has no source
      expect(term.result !== undefined || (term.inputs?.length ?? 0) > 0).toBe(true)
    }
  })
})
