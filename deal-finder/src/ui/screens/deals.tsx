'use client'

import { useRef, useState } from 'react'
import type { Assessment, Verdict } from '@/engine'
import { STEPS, assessDeal, newDeal, setFigure, stepDone, type Area, type Deal } from '@/data/deal'
import { demoDeal } from '@/data/demo'
import type { Settings } from '@/data/settings'
import type { Draft } from '@/data/storage'
import { NEW_HOUSE, addDeal, addPhotos, clearDraft, newId, updateDraft, useApp } from '@/data/store'
import { money, todayIso, webLink } from '@/format'
import { Icon, Marble, Rowhouse } from '../art'
import { AREA_NAMES, STEP_NAMES, paysOffName } from '../copy'
import { Button, Chips, IconButton, NumberField, VerdictBadge } from '../parts'
import { shrinkPhoto } from '../photos'
import { go, leaveTo, toHash } from '../router'
import { missingSentence, priceLine } from '../verdict'
import { Flow } from '../flow'

const ORDER: Record<Verdict, number> = { go: 0, check_first: 1, negotiate: 2, pass: 4 }

export function DealsScreen() {
  const { deals, settings } = useApp()
  const ranked = deals
    .map((deal) => ({ deal, a: assessDeal(deal, settings) }))
    .sort((x, y) => rank(x) - rank(y) || leftOver(y.a) - leftOver(x.a))
  const demos = [80_000, 150_000] as const

  if (deals.length === 0)
    return (
      <main className="screen empty">
        <Marble size={190} />
        <h1>No saved houses yet</h1>
        <p>Save a house from Today to plan it step by step. You can also add one you found yourself.</p>
        <Button onClick={() => go({ screen: 'today' })}>See today's houses</Button>
        <Button kind="plain" icon="plus" onClick={() => go({ screen: 'add' })}>
          Add a house myself
        </Button>
        <button type="button" className="quiet" onClick={() => demos.forEach((p) => addDeal(demoDeal(p, todayIso())))}>
          Look at two demo houses
        </button>
      </main>
    )

  return (
    <main className="screen">
      <header className="home-head">
        <h1>Saved houses</h1>
        <Marble size={76} mood={ranked.some((r) => r.a.status === 'complete' && r.a.verdict === 'go') ? 'cheer' : 'happy'} />
      </header>
      <ul className="deals">
        {ranked.map(({ deal, a }) => (
          <li key={deal.id}>
            <DealCard deal={deal} a={a} settings={settings} />
          </li>
        ))}
      </ul>
      <Button kind="plain" icon="plus" onClick={() => go({ screen: 'add' })}>
        Add a house myself
      </Button>
    </main>
  )
}

const rank = ({ deal, a }: { deal: Deal; a: Assessment }) =>
  deal.decision?.choice === 'walk_away' ? 5 : a.status === 'incomplete' ? 3 : ORDER[a.verdict]
const leftOver = (a: Assessment) => (a.status === 'complete' ? a.expected.leftOver : -Infinity)

function DealCard({ deal, a, settings }: { deal: Deal; a: Assessment; settings: Settings }) {
  const { photos } = useApp()
  const photo = deal.photoIds.map((id) => photos[id]).find(Boolean)
  const next = STEPS.find((s) => !stepDone(deal, s, settings))
  return (
    <a className={`deal ${deal.decision?.choice === 'walk_away' ? 'deal-left' : ''}`} href={toHash({ screen: 'deal', id: deal.id })}>
      <div className="deal-photo">
        {photo ? <img src={photo.dataUrl} alt="" /> : <NoPhoto />}
        <div className="deal-tags">
          {deal.isDemo && <span className="demo">Demo</span>}
          {deal.decision?.choice === 'walk_away' && <span className="demo">Walked away</span>}
        </div>
      </div>
      <div className="deal-body">
        <div className="deal-head">
          <div>
            <h2>{deal.address}</h2>
            <p>{priceLine(deal)}</p>
          </div>
          {a.status === 'complete' ? <VerdictBadge verdict={a.verdict} /> : <span className="verdict verdict-open">In progress</span>}
        </div>
        {a.status === 'complete' ? (
          <dl>
            <div>
              <dt>My cash needed</dt>
              <dd>{money(a.expected.myCash)}</dd>
            </div>
            <div>
              <dt>Profit a month</dt>
              <dd>{money(a.expected.monthlyProfit)}</dd>
            </div>
            <div>
              <dt>{paysOffName(deal.secondKind)}</dt>
              <dd className={a.expected.paysOffLoans ? 'yes' : 'no'}>
                <Icon name={a.expected.paysOffLoans ? 'check' : 'stop'} size={16} />
                {a.expected.paysOffLoans ? 'Yes' : 'No'}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="deal-next">
            {missingSentence(a)} {next && `Next step: ${STEP_NAMES[next]}.`}
          </p>
        )}
      </div>
    </a>
  )
}

function NoPhoto() {
  return (
    <div className="no-photo">
      {(['value', 'refinance', 'checks', 'funding', 'rent'] as const).map((s) => (
        <Rowhouse key={s} step={s} done={false} />
      ))}
      <span>No photo yet</span>
    </div>
  )
}

export function AddDealScreen() {
  const { settings, draft: saved } = useApp()
  const [busy, setBusy] = useState(false)
  /** Kept on screen for the moment between adding the house and leaving. */
  const [added, setAdded] = useState<Draft | null>(null)
  const { address, area, price, link, photos } = added ?? saved ?? NEW_HOUSE
  /** A house I began earlier, perhaps another one than I am adding now. */
  const [earlier, setEarlier] = useState(saved !== null)
  const addressBox = useRef<HTMLInputElement>(null)
  const safeLink = webLink(link)

  const save = () => {
    const today = todayIso()
    let deal = newDeal({ id: newId(), address: address.trim(), area, link: safeLink }, settings, today)
    if (price !== null) deal = setFigure(deal, 'price', price, 'asking', today)
    setAdded({ address, area, price, link, photos })
    addDeal(deal)
    addPhotos(deal.id, photos)
    clearDraft()
    leaveTo({ screen: 'deal', id: deal.id })
  }

  return (
    <Flow
      onExit={() => leaveTo(null)}
      onDone={save}
      doneLabel="Add this house"
      questions={[
        {
          id: 'address',
          title: 'Where is the house?',
          body: (
            <>
              {earlier && (
                <div className="answer">
                  <p>You started adding this house earlier.</p>
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => {
                      clearDraft()
                      setEarlier(false)
                      addressBox.current?.focus()
                    }}
                  >
                    Start with a new house
                  </button>
                </div>
              )}
              <label className="field-text">
                Address
                <input
                  ref={addressBox}
                  value={address}
                  maxLength={120}
                  autoComplete="off"
                  placeholder="Street and number"
                  onChange={(e) => updateDraft({ address: e.target.value })}
                />
              </label>
              <Chips
                label="Area"
                options={(Object.keys(AREA_NAMES) as Area[]).map((id) => ({ id, name: AREA_NAMES[id] }))}
                value={area}
                onChange={(id) => updateDraft({ area: id })}
              />
              <label className="field-text">
                Listing link <span className="tag">optional</span>
                <input value={link} inputMode="url" autoComplete="off" onChange={(e) => updateDraft({ link: e.target.value })} />
              </label>
              {link.trim() !== '' && !safeLink && (
                <p className="warn">That does not look like a web address. It will not be saved.</p>
              )}
            </>
          ),
          ready: address.trim().length > 0,
        },
        {
          id: 'price',
          title: 'What is the asking price?',
          body: <NumberField label="Asking price" unit="money" max={9_999_999} value={price} onChange={(value) => updateDraft({ price: value })} big />,
          ready: price !== null && price > 0,
          skip: "I don't know yet",
        },
        {
          id: 'photos',
          title: 'Do you have photos?',
          hint: 'A house without photos can be tested, but it cannot reach Go.',
          body: (
            <>
              <PhotoPicker
                count={photos.length}
                onBusy={setBusy}
                onAdd={(more) => updateDraft((d) => ({ photos: [...d.photos, ...more] }))}
              />
              <ul className="draft-photos">
                {photos.map((photo, i) => (
                  <li key={photo.slice(-80) + i}>
                    <img src={photo} alt={`Photo ${i + 1}`} />
                    <IconButton
                      name="close"
                      label={`Remove photo ${i + 1}`}
                      onClick={() => {
                        updateDraft((d) => ({ photos: d.photos.filter((_, at) => at !== i) }))
                        // The button is gone with its photo, so the focus goes to the question.
                        document.querySelector('h1')?.focus()
                      }}
                    />
                  </li>
                ))}
              </ul>
            </>
          ),
          ready: !busy,
        },
      ]}
    />
  )
}

export function PhotoPicker({
  count,
  onAdd,
  onBusy,
}: {
  count: number
  onAdd: (dataUrls: string[]) => void
  /** Told while photos are still being prepared, so nobody leaves without them. */
  onBusy?: (busy: boolean) => void
}) {
  const [busy, setOwnBusy] = useState(false)
  const setBusy = (now: boolean) => {
    setOwnBusy(now)
    onBusy?.(now)
  }
  const [failed, setFailed] = useState(0)
  return (
    <div className="photo-picker">
      <label className="btn btn-plain">
        <Icon name="camera" />
        {busy ? 'Adding…' : count > 0 ? 'Add more photos' : 'Add photos'}
        <input
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          disabled={busy}
          onChange={async (e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            setBusy(true)
            const results = await Promise.allSettled(files.map((f) => shrinkPhoto(f)))
            onAdd(results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])))
            setFailed(results.filter((r) => r.status === 'rejected').length)
            setBusy(false)
          }}
        />
      </label>
      {count > 0 && <p className="fine">{count === 1 ? '1 photo added' : `${count} photos added`}</p>}
      {failed > 0 && (
        <p className="warn" role="alert">
          {failed === 1 ? '1 photo' : `${failed} photos`} could not be opened. Try JPEG or PNG.
        </p>
      )}
    </div>
  )
}
