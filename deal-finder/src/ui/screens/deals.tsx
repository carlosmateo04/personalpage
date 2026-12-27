'use client'

import { useState } from 'react'
import type { Assessment, Verdict } from '@/engine'
import { STEPS, assessDeal, newDeal, setFigure, stepDone, type Area, type Deal } from '@/data/deal'
import { demoDeal } from '@/data/demo'
import type { Settings } from '@/data/settings'
import { addDeal, addPhotos, newId, useApp } from '@/data/store'
import { money, todayIso, webLink } from '@/format'
import { Icon, Marble, Rowhouse } from '../art'
import { AREA_NAMES, STEP_NAMES } from '../copy'
import { Button, Chips, NumberField, VerdictBadge } from '../parts'
import { shrinkPhoto } from '../photos'
import { go, toHash } from '../router'
import { missingSentence } from '../verdict'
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
        <h1>Which house are you looking at?</h1>
        <p>
          Enter what you know. Stoop tells you whether one loan can pay back everything you borrow, and whether the rent can
          carry it.
        </p>
        <Button icon="plus" onClick={() => go({ screen: 'add' })}>
          Add a house
        </Button>
        <Button kind="plain" onClick={() => demos.forEach((p) => addDeal(demoDeal(p, todayIso())))}>
          Look at two demo houses
        </Button>
      </main>
    )

  return (
    <main className="screen">
      <header className="home-head">
        <h1>Your houses</h1>
        <Marble size={76} mood={ranked.some((r) => r.a.status === 'complete' && r.a.verdict === 'go') ? 'cheer' : 'happy'} />
      </header>
      <ul className="deals">
        {ranked.map(({ deal, a }) => (
          <li key={deal.id}>
            <DealCard deal={deal} a={a} settings={settings} />
          </li>
        ))}
      </ul>
      <Button icon="plus" onClick={() => go({ screen: 'add' })}>
        Add a house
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
  const { price } = deal.figures
  return (
    <a className={`deal ${deal.decision?.choice === 'walk_away' ? 'deal-left' : ''}`} href={toHash({ screen: 'deal', id: deal.id })}>
      <div className="deal-photo">
        {photo ? <img src={photo.dataUrl} alt="" /> : <NoPhoto />}
        {deal.isDemo && <span className="demo">Demo</span>}
        {deal.decision?.choice === 'walk_away' && <span className="demo">Walked away</span>}
      </div>
      <div className="deal-body">
        <div className="deal-head">
          <div>
            <h2>{deal.address}</h2>
            <p>{price.value === null ? 'No price yet' : money(price.value)}</p>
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
              <dt>Pays off both loans</dt>
              <dd className={a.expected.leftOver >= 0 ? 'yes' : 'no'}>
                <Icon name={a.expected.leftOver >= 0 ? 'check' : 'stop'} size={16} />
                {a.expected.leftOver >= 0 ? 'Yes' : 'No'}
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
  const { settings } = useApp()
  const [address, setAddress] = useState('')
  const [area, setArea] = useState<Area>('baltimore_city')
  const [price, setPrice] = useState<number | null>(null)
  const [link, setLink] = useState('')
  const [photos, setPhotos] = useState<string[]>([])
  const safeLink = webLink(link)

  const save = () => {
    const today = todayIso()
    let deal = newDeal({ id: newId(), address: address.trim(), area, link: safeLink }, settings, today)
    if (price !== null) deal = setFigure(deal, 'price', price, 'asking', today)
    addDeal(deal)
    addPhotos(deal.id, photos)
    go({ screen: 'deal', id: deal.id })
  }

  return (
    <Flow
      onExit={() => go({ screen: 'deals' })}
      onDone={save}
      doneLabel="Add this house"
      questions={[
        {
          id: 'address',
          title: 'Where is the house?',
          body: (
            <>
              <label className="field-text">
                Address
                <input
                  value={address}
                  maxLength={120}
                  autoComplete="off"
                  placeholder="Street and number"
                  onChange={(e) => setAddress(e.target.value)}
                />
              </label>
              <Chips
                label="Area"
                options={(Object.keys(AREA_NAMES) as Area[]).map((id) => ({ id, name: AREA_NAMES[id] }))}
                value={area}
                onChange={setArea}
              />
              <label className="field-text">
                Listing link <span className="tag">optional</span>
                <input value={link} inputMode="url" autoComplete="off" onChange={(e) => setLink(e.target.value)} />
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
          body: <NumberField label="Asking price" unit="money" max={9_999_999} value={price} onChange={setPrice} big />,
          ready: price !== null && price > 0,
          skip: "I don't know yet",
        },
        {
          id: 'photos',
          title: 'Do you have photos?',
          hint: 'A house without photos can be tested, but it cannot reach Go.',
          body: <PhotoPicker count={photos.length} onAdd={(added) => setPhotos((before) => [...before, ...added])} />,
          ready: true,
        },
      ]}
    />
  )
}

export function PhotoPicker({ count, onAdd }: { count: number; onAdd: (dataUrls: string[]) => void }) {
  const [busy, setBusy] = useState(false)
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
