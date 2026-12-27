'use client'

import { evaluatePlan, stressed, type Assessment, type CompleteAssessment, type Fix, type PlanInputs } from '@/engine'
import type { CheckId } from '@/data/checks'
import type { Deal } from '@/data/deal'
import { money } from '@/format'
import { CHECK_TEXT, FAILURES, INPUT_NAMES, PERMISSION_NAMES, STRESS_NOTES, VERDICTS } from './copy'
import { Icon } from './art'
import { Figure, type Scenario } from './explain'
import { toHash } from './router'

/** The one sentence that answers "so what do I do?" for this verdict. */
export function verdictSentence(a: CompleteAssessment): string {
  const { fix, inputs } = a
  switch (a.verdict) {
    case 'negotiate': {
      if (!fix) return VERDICTS.negotiate.line
      const change = !fix.changesPlan
        ? ''
        : fix.secondKind !== inputs.secondKind
          ? 'if you pay the down payment and every other gap yourself'
          : fix.secondHoldsReserve
            ? 'if the second loan also covers the monthly payments and contingency'
            : 'if you cover the monthly payments and contingency yourself'
      if (fix.price >= inputs.price) return `Works at this price ${change}.`
      return `Works at ${money(fix.price)} or less${change ? `, ${change}` : ''}.`
    }
    case 'check_first': {
      const problems = a.open.filter((f) => f.startsWith('problem:'))
      if (problems.length > 0) {
        const names = problems.map((f) => CHECK_TEXT[f.slice('problem:'.length) as CheckId].name.toLowerCase())
        return `The numbers work, but you found a problem: ${names.join(', ')}.`
      }
      const facts = `${a.open.length} ${a.open.length === 1 ? 'fact' : 'facts'}`
      if (!a.permissionOpen) return `The numbers work. ${facts} still ${a.open.length === 1 ? 'needs' : 'need'} confirming.`
      const ask = 'The numbers work. Next, ask the first lender if it allows the second loan.'
      return a.open.length === 0 ? ask : `${ask} Then ${facts} to confirm.`
    }
    case 'pass':
      if (a.failures.includes('lender_forbids_second')) return FAILURES.lender_forbids_second
      return inputs.secondKind === 'none' ? 'No realistic price makes this work without a second loan.' : VERDICTS.pass.line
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

export function stressScenario({ stress }: CompleteAssessment): Scenario {
  return { name: 'If things go wrong', inputs: stress.inputs, result: stress.result, changed: STRESS_NOTES }
}

const FOUND = { price: 'Highest price that works' }

/** The two prices that matter when a house costs too much: the hopeful one and the safe one. */
export function PriceCeilings({ a }: { a: CompleteAssessment }) {
  if (a.verdict !== 'negotiate' && a.verdict !== 'pass') return null
  // Prices for a plan the lender has refused would only mislead.
  if (a.failures.includes('lender_forbids_second')) return null
  const { best, highestPriceReturningCash: ceiling } = a

  const hopeful = (price: number): Scenario => {
    const plan: PlanInputs = { ...a.inputs, price }
    const result = evaluatePlan(plan)
    // When the plan as it stands cannot reach this price, it belongs to the suggested one.
    const inputs = result.leftOver >= 0 || !best ? plan : { ...plan, secondHoldsReserve: best.secondHoldsReserve }
    return { name: `At ${money(price)}, if all goes to plan`, inputs, result: evaluatePlan(inputs), changed: FOUND }
  }
  const safe = ({ price, secondHoldsReserve }: Fix): Scenario => {
    const inputs = stressed({ ...a.inputs, price, secondHoldsReserve })
    return {
      name: `At ${money(price)}, if things go wrong`,
      inputs,
      result: evaluatePlan(inputs),
      changed: { ...STRESS_NOTES, ...FOUND },
    }
  }
  return (
    <ul className="ceilings">
      <li>
        <span>Pays everything back if all goes to plan</span>
        {ceiling === null ? (
          <b>No price</b>
        ) : (
          <Figure of="leftOver" under={hopeful(ceiling)}>
            Up to {money(ceiling)}
          </Figure>
        )}
      </li>
      <li>
        <span>Also keeps to your limits when things go wrong</span>
        {best ? (
          <Figure of="leftOver" under={safe(best)}>
            Up to {money(best.price)}
          </Figure>
        ) : (
          <b>No realistic price</b>
        )}
      </li>
    </ul>
  )
}

/** Shown with every plan that borrows the down payment. A "no" takes the plan off the table. */
export function LenderAllows({ deal }: { deal: Deal }) {
  if (deal.secondKind === 'none') return null
  const answer = deal.lenderPermission
  return (
    <a className="allows" href={toHash({ screen: 'step', id: deal.id, step: 'funding', question: 'permission' })}>
      <span>First lender allows this</span>
      <b className={answer === 'yes' ? 'yes' : answer === 'no' ? 'no' : 'unsure'}>
        <Icon name={answer === 'yes' ? 'check' : answer === 'no' ? 'stop' : 'search'} size={16} />
        {PERMISSION_NAMES[answer]}
      </b>
    </a>
  )
}

/** The price in the plan, and what the seller asks when that is something else. */
export function priceLine(deal: Deal): string {
  const { value } = deal.figures.price
  if (!value) return 'No price yet'
  if (!deal.askingPrice || deal.askingPrice === value) return `Price ${money(value)}`
  return `My offer ${money(value)}, asking ${money(deal.askingPrice)}`
}
