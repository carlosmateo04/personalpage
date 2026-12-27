'use client'

import { useRef } from 'react'
import { evaluatePlan, exceeds, monthsUntilRefinance, type LenderPermission, type SecondLoanKind } from '@/engine'
import { STEPS, assessDeal, changeFunding, stepDone, type Deal, type StepId } from '@/data/deal'
import type { Settings } from '@/data/settings'
import { updateDeal } from '@/data/store'
import { money, number, todayIso } from '@/format'
import { SECOND_KINDS } from '../copy'
import { FigureInput, LoanSource, RangeInput } from '../figure-input'
import { Flow, type Question } from '../flow'
import { Choices } from '../parts'
import { go, leaveTo } from '../router'

type FlowStep = Exclude<StepId, 'checks' | 'decision'>

const QUESTIONS: Record<FlowStep, (deal: Deal, settings: Settings) => Question[]> = {
  value: valueQuestions,
  rent: rentQuestions,
  repairs: repairQuestions,
  funding: fundingQuestions,
  refinance: refinanceQuestions,
}

/** All questions of a step, or just the one the address points at, which then returns to where I came from. */
export function StepScreen({
  deal,
  step,
  question,
  settings,
}: {
  deal: Deal
  step: FlowStep
  question?: string
  settings: Settings
}) {
  const questions = QUESTIONS[step](deal, settings)
  const only = questions.find((q) => q.id === question)
  const finish = () => {
    if (only) return leaveTo(null, { screen: 'deal', id: deal.id })
    updateDeal(deal.id, (d) => (d.reviewed.includes(step) ? d : { ...d, reviewed: [...d.reviewed, step] }))
    if (step === 'refinance') return leaveTo({ screen: 'one-loan', id: deal.id })
    const next = STEPS.slice(STEPS.indexOf(step) + 1).find((s) => !stepDone(deal, s, settings))
    leaveTo(next && next !== 'decision' ? { screen: 'step', id: deal.id, step: next } : { screen: 'deal', id: deal.id })
  }
  return (
    <Flow
      key={`${deal.id} ${step} ${question}`}
      questions={only ? [only] : questions}
      onDone={finish}
      onExit={() => go({ screen: 'deal', id: deal.id })}
      doneLabel={only ? 'Done' : step === 'refinance' ? 'See the one loan' : 'Continue'}
      label={
        <>
          {deal.isDemo && <span className="demo">Demo</span>} {deal.address}
        </>
      }
    />
  )
}

const LATER = "I don't know yet"

function valueQuestions(deal: Deal): Question[] {
  const i = deal.figures
  return [
    {
      id: 'price',
      title: 'What would you pay for it?',
      body: (
        <FigureInput
          deal={deal}
          figure="price"
          big
          sources={['asking', 'my_offer']}
          between={
            deal.askingPrice !== null &&
            deal.askingPrice !== i.price.value && <p className="answer">The seller asks {money(deal.askingPrice)}</p>
          }
        />
      ),
      ready: i.price.value !== null && i.price.value > 0,
      skip: LATER,
    },
    {
      id: 'arv',
      title: 'What will it be worth once it is renovated?',
      hint: 'Use 3 to 6 renovated sales of the same type and size, in the same neighborhood, from the last 6 months.',
      body: (
        <RangeInput
          deal={deal}
          low="arvLow"
          middle="arvMiddle"
          high="arvHigh"
          basisKey="arvBasis"
          sources={['renovated_sales', 'appraisal', 'agent', 'guess']}
        />
      ),
      ready: Boolean(i[deal.arvBasis === 'low' ? 'arvLow' : 'arvMiddle'].value),
      skip: LATER,
    },
  ]
}

function rentQuestions(deal: Deal): Question[] {
  const i = deal.figures
  return [
    {
      id: 'rent',
      title: 'What will it rent for each month?',
      hint: 'Use 3 to 6 similar rentals with the same number of bedrooms.',
      body: (
        <RangeInput
          deal={deal}
          low="rentLow"
          middle="rentMiddle"
          high="rentHigh"
          basisKey="rentBasis"
          sources={['comparable_rentals', 'signed_lease', 'voucher', 'guess']}
        />
      ),
      ready: Boolean(i[deal.rentBasis === 'low' ? 'rentLow' : 'rentMiddle'].value),
      skip: LATER,
    },
    {
      id: 'taxes',
      title: 'What are the property taxes each month?',
      hint: 'Divide the yearly bill by 12. Taxes can rise after a renovation, so ask what the new assessment would be.',
      body: <FigureInput deal={deal} figure="taxesMonthly" big sources={['tax_record', 'guess']} />,
      ready: i.taxesMonthly.value !== null,
      skip: LATER,
    },
    {
      id: 'insurance',
      title: 'What is the insurance each month, once it is rented?',
      body: (
        <>
          <FigureInput deal={deal} figure="insuranceMonthly" big sources={['quote', 'guess']} />
          <div className="rows">
            <FigureInput
              deal={deal}
              figure="otherMonthly"
              optional
              hint={i.otherMonthly.value === null ? 'Left out of the numbers until you enter it.' : undefined}
            />
          </div>
        </>
      ),
      ready: i.insuranceMonthly.value !== null,
      skip: LATER,
    },
    {
      id: 'shares',
      title: 'Set aside for the costs that always come',
      hint: 'These start as planning defaults. Change any of them.',
      body: (
        <div className="rows">
          <FigureInput deal={deal} figure="vacancyPct" />
          <FigureInput deal={deal} figure="maintenancePct" />
          <FigureInput deal={deal} figure="reservesPct" />
          <FigureInput deal={deal} figure="managementPct" />
        </div>
      ),
      ready: [i.vacancyPct, i.maintenancePct, i.reservesPct, i.managementPct].every((f) => f.value !== null),
    },
  ]
}

function repairQuestions(deal: Deal): Question[] {
  const i = deal.figures
  const months = monthsUntilRefinance({
    renovation: i.monthsRenovation.value,
    licensing: i.monthsLicensing.value,
    tenant: i.monthsTenant.value,
    waitingPeriod: i.monthsWaiting.value,
  })
  const work = (i.monthsRenovation.value ?? 0) + (i.monthsLicensing.value ?? 0) + (i.monthsTenant.value ?? 0)
  const { renovation, contingencyPct } = i
  return [
    {
      id: 'cost',
      title: 'What will the renovation cost?',
      hint: 'Trust a signed bid first, then what you paid on past jobs, then an outside estimate.',
      body: (
        <FigureInput
          deal={deal}
          figure="renovation"
          big
          sources={['signed_bid', 'past_jobs', 'contractor', 'outside_estimate', 'guess']}
        />
      ),
      ready: renovation.value !== null,
      skip: LATER,
    },
    {
      id: 'contingency',
      title: 'How much extra for surprises?',
      hint: '15% for a normal job. 20% to 25% for major work, or when you could not see the roof, sewer line, wiring or structure.',
      body: (
        <>
          <FigureInput deal={deal} figure="contingencyPct" big />
          {renovation.value !== null && contingencyPct.value !== null && (
            <p className="answer">
              {money(renovation.value * contingencyPct.value)} set aside, on top of {money(renovation.value)}
            </p>
          )}
        </>
      ),
      ready: contingencyPct.value !== null,
    },
    {
      id: 'time',
      title: 'How long until you can refinance?',
      hint: 'You pay for what you borrowed every month until then.',
      body: (
        <>
          <div className="rows">
            <FigureInput deal={deal} figure="monthsRenovation" />
            <FigureInput deal={deal} figure="monthsLicensing" />
            <FigureInput deal={deal} figure="monthsTenant" />
            <FigureInput
              deal={deal}
              figure="monthsWaiting"
              hint="Some lenders want about 6 months of ownership before they lend on the new value."
            />
          </div>
          {months !== null && (
            <p className="answer">
              {number(months)} months until refinance
              {work < months && <small>The waiting period decides, because the work is done sooner.</small>}
            </p>
          )}
        </>
      ),
      ready: months !== null && months > 0,
    },
    {
      id: 'holding',
      title: 'What does the empty house cost each month?',
      hint: 'Add up taxes, insurance for a vacant house, and utilities. Leave out loan payments.',
      body: <FigureInput deal={deal} figure="holdingMonthly" big sources={['bills', 'guess']} />,
      ready: i.holdingMonthly.value !== null,
      skip: LATER,
    },
  ]
}

function fundingQuestions(deal: Deal, settings: Settings): Question[] {
  const i = deal.figures
  const set = (change: Partial<Deal>) => updateDeal(deal.id, (d) => ({ ...d, ...change }))
  const known = (...keys: (keyof Deal['figures'])[]) => keys.every((k) => i[k].value !== null)
  const questions: Question[] = [
    {
      id: 'first',
      title: 'What does the hard money lender offer?',
      body: (
        <>
          <div className="rows">
            <FigureInput deal={deal} figure="firstPctOfPrice" />
            <FigureInput deal={deal} figure="firstPctOfRenovation" />
            <FigureInput deal={deal} figure="firstMaxPctOfArv" optional />
            <FigureInput deal={deal} figure="firstRate" />
            <FigureInput deal={deal} figure="firstPointsPct" />
            <FigureInput deal={deal} figure="firstFees" />
            <FigureInput deal={deal} figure="firstExtensionPct" optional />
            <FigureInput deal={deal} figure="closingCostPct" />
          </div>
          <LoanSource deal={deal} loan="first" />
        </>
      ),
      ready: known('firstPctOfPrice', 'firstPctOfRenovation', 'firstRate', 'firstPointsPct', 'firstFees', 'closingCostPct'),
    },
    {
      id: 'second',
      title: 'Where does the down payment come from?',
      hint: 'Ask the hard money lender first. If it covers the full price, set its share to 100% and you may need less here.',
      body: <SecondSource deal={deal} />,
      ready: true,
    },
  ]
  if (deal.secondKind !== 'none')
    questions.push(
      {
        id: 'cost',
        title: `What does the ${deal.secondKind === 'gap' ? 'gap lender' : 'second loan'} cost?`,
        body: (
          <>
            <div className="rows">
              <FigureInput deal={deal} figure="secondRate" />
              <FigureInput deal={deal} figure="secondFeePct" />
            </div>
            <LoanSource deal={deal} loan="second" />
          </>
        ),
        ready: known('secondRate', 'secondFeePct'),
      },
      {
        id: 'permission',
        title: 'Does the first lender allow the second loan?',
        hint: 'Tell the first lender about every loan. Hiding a borrowed down payment can be mortgage fraud.',
        body: (
          <Choices<LenderPermission>
            label="First lender allows this"
            options={[
              { id: 'yes', name: 'Yes, they told me so', note: 'Get it in writing before closing.' },
              { id: 'not_confirmed', name: 'Not confirmed', note: 'Asking them is your next step.' },
              { id: 'no', name: 'No', note: 'This plan cannot be used. Pick another source for the down payment.' },
            ]}
            value={deal.lenderPermission}
            onChange={(lenderPermission) => set({ lenderPermission })}
          />
        ),
        ready: true,
      },
    )
  questions.push({
    id: 'reserve',
    title: 'Who pays while the house has no rent?',
    hint: 'Monthly payments and contingency until the refinance.',
    body: <ReserveChoice deal={deal} settings={settings} />,
    ready: true,
  })
  return questions
}

function SecondSource({ deal }: { deal: Deal }) {
  const opened = useRef(deal)
  return (
    <Choices<SecondLoanKind>
      label="Second source of money"
      options={(Object.keys(SECOND_KINDS) as SecondLoanKind[]).map((id) => ({ id, ...SECOND_KINDS[id] }))}
      value={deal.secondKind}
      onChange={(secondKind) => updateDeal(deal.id, (d) => changeFunding(d, { secondKind }, todayIso(), opened.current))}
    />
  )
}

function ReserveChoice({ deal, settings }: { deal: Deal; settings: Settings }) {
  const opened = useRef(deal)
  const holds = deal.secondHoldsReserve
  const { totalFromMe, monthlyFromMe } = settings.limits
  const a = assessDeal(deal, settings)
  const withPlan = (secondHoldsReserve: boolean) =>
    a.status === 'complete' ? evaluatePlan({ ...a.inputs, secondHoldsReserve }) : null
  const now = a.status === 'complete' ? a.expected : null
  const over = now === null ? [] : [
    ...(exceeds(now.myMonthly, monthlyFromMe)
      ? [`It asks for ${money(now.myMonthly)} a month. Your limit is ${money(monthlyFromMe)}.`]
      : []),
    ...(exceeds(now.myCash, totalFromMe) ? [`That is over your total limit of ${money(totalFromMe)}.`] : []),
  ]
  return (
    <>
      {deal.secondKind !== 'none' && (
        <Choices
          label="Who pays during renovation"
          options={[
            {
              id: 'loan',
              name: 'The second loan covers it',
              note: noteFor(withPlan(true), 'Borrow the payments and contingency too. It costs more interest.'),
            },
            { id: 'me', name: 'I pay it', note: noteFor(withPlan(false), 'From your own savings or salary.') },
          ]}
          value={holds ? 'loan' : 'me'}
          onChange={(who) =>
            updateDeal(deal.id, (d) => changeFunding(d, { secondHoldsReserve: who === 'loan' }, todayIso(), opened.current))
          }
        />
      )}
      {now ? (
        <div className={`cash-needed ${over.length > 0 ? 'is-over' : 'is-within'}`} aria-live="polite">
          <span>My cash needed</span>
          <strong>{money(now.myCash)}</strong>
          <span>{over.length > 0 ? over.join(' ') : 'Within your limits.'}</span>
          {now.reserveCannotBeBorrowed && holds && (
            <span>The second loan costs too much to cover its own payments for this long.</span>
          )}
        </div>
      ) : (
        <p className="fine">Your cash needed shows here once the price, rent and renovation cost are in.</p>
      )}
    </>
  )
}

function noteFor(r: ReturnType<typeof evaluatePlan> | null, words: string): string {
  return r ? `${words} My cash: ${money(r.myCash)}.` : words
}

function refinanceQuestions(deal: Deal): Question[] {
  const i = deal.figures
  return [
    {
      id: 'terms',
      title: 'What does the long-term lender offer?',
      hint: 'This one loan replaces the others.',
      body: (
        <>
          <div className="rows">
            <FigureInput deal={deal} figure="refiMaxLtv" />
            <FigureInput deal={deal} figure="refiRate" />
            <FigureInput deal={deal} figure="refiYears" />
            <FigureInput deal={deal} figure="refiCostPct" />
            <FigureInput deal={deal} figure="refiMinCoverage" />
            <FigureInput deal={deal} figure="monthsWaiting" />
          </div>
          <LoanSource deal={deal} loan="refinance" />
        </>
      ),
      ready: (['refiMaxLtv', 'refiRate', 'refiYears', 'refiCostPct', 'refiMinCoverage', 'monthsWaiting'] as const).every(
        (k) => i[k].value !== null,
      ),
    },
    {
      id: 'sell',
      title: 'And if you had to sell instead?',
      hint: 'If the refinance is refused, you would sell. This covers the agent, transfer taxes and closing.',
      body: <FigureInput deal={deal} figure="sellCostPct" big />,
      ready: i.sellCostPct.value !== null,
    },
  ]
}
