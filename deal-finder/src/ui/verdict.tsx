'use client'

import type { Assessment, CompleteAssessment } from '@/engine'
import { money } from '@/format'
import { FAILURES, INPUT_NAMES, VERDICTS } from './copy'

/** The one sentence that answers "so what do I do?" for this verdict. */
export function verdictSentence(a: CompleteAssessment): string {
  const { fix, inputs } = a
  switch (a.verdict) {
    case 'negotiate': {
      if (!fix) return VERDICTS.negotiate.line
      const atAsking = fix.price >= inputs.price
      const change = !fix.changesPlan
        ? ''
        : fix.secondHoldsReserve
          ? 'if the second loan also covers the monthly payments and contingency'
          : 'if you cover the monthly payments and contingency yourself'
      if (atAsking) return `Works at this price ${change}.`
      return `Works at ${money(fix.price)} or less${change ? `, ${change}` : ''}.`
    }
    case 'check_first': {
      const count = a.open.length + (a.permissionOpen ? 1 : 0)
      return `The numbers work. ${count} ${count === 1 ? 'fact still needs' : 'facts still need'} confirming.`
    }
    case 'pass':
      return a.failures[0] === 'lender_forbids_second' ? FAILURES.lender_forbids_second : VERDICTS.pass.line
    case 'go':
      return VERDICTS.go.line
  }
}

export function missingSentence(a: Extract<Assessment, { status: 'incomplete' }>): string {
  const names = a.missing.map((k) => INPUT_NAMES[k].toLowerCase())
  if (names.length === 1) return `Still needed: ${names[0]}.`
  if (names.length <= 3) return `Still needed: ${names.slice(0, -1).join(', ')} and ${names.at(-1)}.`
  return `Still needed: ${names.slice(0, 2).join(', ')} and ${names.length - 2} more.`
}

/** The two prices that matter when a house costs too much: the hopeful one and the safe one. */
export function PriceCeilings({ a }: { a: CompleteAssessment }) {
  if (a.verdict !== 'negotiate' && a.verdict !== 'pass') return null
  const ceiling = a.highestPriceReturningCash
  return (
    <ul className="ceilings">
      <li>
        <span>Pays everything back if all goes to plan</span>
        <b>{ceiling === null ? 'No price' : `Up to ${money(ceiling)}`}</b>
      </li>
      <li>
        <span>Also keeps to your limits when things go wrong</span>
        <b>{a.fix ? `Up to ${money(a.fix.price)}` : 'No realistic price'}</b>
      </li>
    </ul>
  )
}
