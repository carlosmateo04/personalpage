'use client'

import { useRef, useState } from 'react'
import type { Assessment } from '@/engine'
import { CHECKS } from '@/data/checks'
import { STEPS, assessDeal, openFacts, stepDone, toDraftInputs, type Deal, type StepId } from '@/data/deal'
import type { Settings } from '@/data/settings'
import { addPhotos, removeDeal, removePhoto, useApp } from '@/data/store'
import { money } from '@/format'
import { Icon, Marble, Rowhouse } from '../art'
import { AREA_NAMES, STEP_NAMES, checksLine, leftOverName } from '../copy'
import { Explainable, Figure } from '../explain'
import { Button, Sheet, VerdictBadge, useWidth } from '../parts'
import { go, toHash } from '../router'
import { LenderAllows, missingSentence, priceLine, verdictSentence } from '../verdict'
import { PhotoPicker } from './deals'
import { TopBar } from './one-loan'

export function DealScreen({ deal, settings }: { deal: Deal; settings: Settings }) {
  const a = assessDeal(deal, settings)
  return (
    <main className="screen">
      <TopBar title={deal.address} onBack={() => go({ screen: 'deals' })} demo={deal.isDemo} />
      {a.status === 'complete' ? (
        <Explainable assessment={a} deal={deal} settings={settings}>
          <section className={`verdict-card verdict-card-${a.verdict}`}>
            <VerdictBadge verdict={a.verdict} big />
            <p>{verdictSentence(a)}</p>
            <p className="price-line">{priceLine(deal)}</p>
            <div className="trio">
              <Figure of="myCash">
                <strong>{money(a.expected.myCash)}</strong> my cash needed
              </Figure>
              <Figure of="leftOver">
                <strong>{money(Math.abs(a.expected.leftOver))}</strong> {leftOverName(a.expected)}
              </Figure>
              <Figure of="monthlyProfit">
                <strong>{money(a.expected.monthlyProfit)}</strong> profit a month
              </Figure>
            </div>
            <LenderAllows deal={deal} />
            <a className="btn btn-plain" href={toHash({ screen: 'one-loan', id: deal.id })}>
              See the one loan
            </a>
          </section>
        </Explainable>
      ) : (
        <section className="verdict-card verdict-card-open">
          <p>
            <strong>{missingSentence(a)}</strong> Then you will see whether one loan can pay everything back.
          </p>
        </section>
      )}
      {deal.foundId && (
        <a className="btn btn-plain" href={toHash({ screen: 'found', id: deal.foundId })}>
          What I found about this house
        </a>
      )}
      <Street deal={deal} settings={settings} a={a} />
      <Photos deal={deal} />
      <Manage deal={deal} />
    </main>
  )
}

// --- The street: seven houses, one per step ----------------------------------------------

const ROW = 128
/** How far each house stands from the middle of the street, as a share of the free space. */
const SWAY = [-0.55, 0.35, 0.75, 0.1, -0.7, -0.35, 0.3]

function Street({ deal, settings, a }: { deal: Deal; settings: Settings; a: Assessment }) {
  const [ref, width] = useWidth()
  const done = STEPS.map((s) => stepDone(deal, s, settings))
  const nextIndex = done.indexOf(false)
  // Smaller houses leave room for the labels when the letters are large for the screen.
  const narrow = width < 260
  const house = narrow ? 58 : 92
  const space = Math.max(0, (width - house) / 2 - 4)
  const centers = SWAY.map((s, i) => ({ x: width / 2 + (narrow ? 1 : s) * space, y: i * ROW + house * 0.72 }))
  const height = STEPS.length * ROW
  const doorColor =
    a.status !== 'complete'
      ? undefined
      : { go: 'var(--go)', negotiate: 'var(--orange)', check_first: 'var(--check)', pass: 'var(--stop)' }[a.verdict]

  return (
    <nav className="street" ref={ref} style={{ height }} aria-label="Steps for this house">
      {width > 0 && (
        <>
          <svg className="road" width={width} height={height} aria-hidden="true">
            <path d={curve(centers)} className="road-base" />
            {nextIndex !== 0 && (
              <path d={curve(centers.slice(0, (nextIndex === -1 ? STEPS.length - 1 : nextIndex) + 1))} className="road-done" />
            )}
            <path d={curve(centers)} className="road-dash" />
          </svg>
          {STEPS.map((step, i) => {
            const c = centers[i]!
            const labelLeft = c.x > width / 2
            return (
              <a
                key={step}
                className={`stop ${done[i] ? 'is-done' : ''} ${i === nextIndex ? 'is-next' : ''} ${labelLeft ? 'label-left' : ''}`}
                href={toHash({ screen: 'step', id: deal.id, step })}
                style={{ top: i * ROW, left: labelLeft ? 0 : c.x - house / 2, right: labelLeft ? width - c.x - house / 2 : 0 }}
              >
                <span className="stop-house" style={{ width: house }}>
                  <Rowhouse step={step} done={done[i]!} door={step === 'decision' ? doorColor : undefined} />
                  {done[i] && (
                    <span className="stop-check">
                      <Icon name="check" size={16} />
                    </span>
                  )}
                </span>
                <span className="stop-label">
                  <strong>{STEP_NAMES[step]}</strong>
                  <span>{stepSummary(deal, step, settings, a)}</span>
                  <span className="sr-only">{done[i] ? 'Done' : 'Not done'}</span>
                </span>
              </a>
            )
          })}
          {nextIndex >= 0 && (
            <span className="street-guide" style={guideAt(centers[nextIndex]!, width, house)}>
              <Marble size={62} mood={nextIndex >= 5 ? 'thinking' : 'happy'} />
            </span>
          )}
        </>
      )}
    </nav>
  )
}

/** Marble waits on the road just above the next house, on the side away from its label. */
function guideAt(c: { x: number; y: number }, width: number, house: number): React.CSSProperties {
  const left = c.x > width / 2 ? Math.min(width - 62, c.x + house / 2 - 10) : Math.max(0, c.x - house / 2 - 52)
  return { top: c.y - 14, left }
}

function curve(points: { x: number; y: number }[]): string {
  return points
    .map((p, i) => {
      if (i === 0) return `M${p.x} ${p.y}`
      const prev = points[i - 1]!
      const mid = (prev.y + p.y) / 2
      return `C${prev.x} ${mid} ${p.x} ${mid} ${p.x} ${p.y}`
    })
    .join('')
}

function stepSummary(deal: Deal, step: StepId, settings: Settings, a: Assessment): string {
  const i = toDraftInputs(deal, settings)
  const ok = a.status === 'complete' ? a : null
  switch (step) {
    case 'value':
      return i.arv === null ? 'What will it be worth?' : `${money(i.arv)} once renovated`
    case 'rent':
      return i.rent === null ? 'What will it rent for?' : `${money(i.rent)} a month`
    case 'repairs':
      return i.renovation === null ? 'What will the work cost?' : `${money(i.renovation)} plus surprises`
    case 'funding':
      if (!deal.reviewed.includes('funding')) return 'Who lends the money?'
      return ok ? `${money(ok.expected.payoff)} borrowed` : 'Plan chosen'
    case 'refinance':
      if (!deal.reviewed.includes('refinance')) return 'Can one loan replace them?'
      return ok ? `One loan of up to ${money(ok.expected.newLoan)}` : 'Terms entered'
    case 'checks': {
      const open = openFacts(deal).length + (deal.secondKind !== 'none' && deal.lenderPermission !== 'yes' ? 1 : 0)
      const forClosing = CHECKS.filter((c) => c.when === 'before_closing' && deal.checks[c.id].status !== 'clear').length
      return checksLine(open, forClosing, a).title
    }
    case 'decision':
      return deal.decision ? (deal.decision.choice === 'pursue' ? 'Going for it' : 'Walked away') : 'Your call'
  }
}

// --- Photos and housekeeping ------------------------------------------------------------

function Photos({ deal }: { deal: Deal }) {
  const { photos } = useApp()
  const [open, setOpen] = useState<string | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const shown = deal.photoIds.flatMap((id) => (photos[id] ? [photos[id]] : []))
  const current = shown.find((p) => p.id === open)
  return (
    <section className="panel" id="photos">
      <h2 ref={heading} tabIndex={-1}>
        Photos
      </h2>
      {shown.length === 0 && <p>Without photos this house can be tested, but it cannot reach Go.</p>}
      {shown.length > 0 && (
        <ul className="photo-strip">
          {shown.map((p, i) => (
            <li key={p.id}>
              <button type="button" onClick={() => setOpen(p.id)} aria-label={`Open photo ${i + 1} of ${shown.length}`}>
                <img src={p.dataUrl} alt="" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <PhotoPicker count={shown.length} onAdd={(added) => addPhotos(deal.id, added)} />
      {current && (
        <Sheet title={`Photo ${shown.indexOf(current) + 1} of ${shown.length}`} onClose={() => setOpen(null)}>
          <img className="photo-full" src={current.dataUrl} alt="" />
          <Button
            kind="danger"
            onClick={() => {
              removePhoto(deal.id, current.id)
              setOpen(null)
              // The button that opened the photo is gone with it.
              requestAnimationFrame(() => heading.current?.focus())
            }}
          >
            Remove this photo
          </Button>
        </Sheet>
      )}
    </section>
  )
}

function Manage({ deal }: { deal: Deal }) {
  const [asking, setAsking] = useState(false)
  return (
    <section className="panel">
      <h2>This house</h2>
      <p>{AREA_NAMES[deal.area]}</p>
      {deal.link && (
        <a className="btn btn-plain" href={deal.link} target="_blank" rel="noreferrer noopener">
          <Icon name="link" /> Open the listing
        </a>
      )}
      <button type="button" className="quiet quiet-stop" onClick={() => setAsking(true)}>
        Remove this house
      </button>
      {asking && (
        <Sheet title="Remove this house?" onClose={() => setAsking(false)}>
          <p>Its numbers, checks and photos will be deleted from this device. This cannot be undone.</p>
          <Button
            kind="danger"
            onClick={() => {
              go({ screen: 'deals' })
              removeDeal(deal)
            }}
          >
            Remove it
          </Button>
        </Sheet>
      )}
    </section>
  )
}
