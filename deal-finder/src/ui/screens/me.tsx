'use client'

import { useEffect, useState } from 'react'
import { makeBackup, parseBackup, type Saved } from '@/data/backup'
import { CHECKS } from '@/data/checks'
import type { FigureKey } from '@/data/deal'
import type { Settings, Theme } from '@/data/settings'
import { eraseEverything, restore, savedData, updateSettings, useApp } from '@/data/store'
import { todayIso } from '@/format'
import { Marble } from '../art'
import { APP_NAME, FIGURE_NAMES } from '../copy'
import { Flow } from '../flow'
import { Button, Chips, NumberField, Sheet, type Unit } from '../parts'
import { leaveTo, useRoute } from '../router'

const setLimit = (key: keyof Settings['limits']) => (value: number | null) => {
  if (value !== null) updateSettings((s) => ({ ...s, limits: { ...s.limits, [key]: value } }))
}
const setProfit = (value: number | null) => {
  if (value !== null) updateSettings((s) => ({ ...s, minMonthlyProfit: value }))
}

export function SetupScreen() {
  const { settings } = useApp()
  const { limits } = settings
  // The address can still name a screen from before everything was deleted, in this tab or another.
  const home = useRoute().screen === 'deals'
  useEffect(() => {
    if (!home) leaveTo({ screen: 'deals' })
  }, [home])
  if (!home) return null
  return (
    <Flow
      doneLabel="Done"
      onDone={() => {
        updateSettings((s) => ({ ...s, setupDone: true }))
        leaveTo({ screen: 'deals' })
      }}
      questions={[
        {
          id: 'monthly',
          title: 'What is the most you would ever pay each month from your salary?',
          hint: 'At $0, no plan may ask for your salary if all goes well. Each house also shows what bad luck could cost you.',
          body: (
            <>
              <div className="setup-art">
                <Marble size={150} />
              </div>
              <NumberField label="Most per month" unit="money" max={9_999_999} big value={limits.monthlyFromMe} onChange={setLimit('monthlyFromMe')} required />
            </>
          ),
          ready: true,
        },
        {
          id: 'total',
          title: 'And the most of your own cash in one house?',
          hint: 'Counting everything, from the purchase until the refinance pays you back.',
          body: <NumberField label="Most in total" unit="money" max={9_999_999} big value={limits.totalFromMe} onChange={setLimit('totalFromMe')} required />,
          ready: true,
        },
        {
          id: 'reserve',
          title: 'If a project goes badly, how large a shortfall could you cover?',
          hint: `Every house is tested against bad luck. At $0, a house reaches Go only if it still pays everything back when things go wrong. That is safe and strict, and few houses will pass.`,
          body: <NumberField label="Shortfall I could cover" unit="money" max={9_999_999} big value={limits.stressReserve} onChange={setLimit('stressReserve')} required />,
          ready: true,
        },
        {
          id: 'profit',
          title: 'What is the smallest monthly profit worth your time?',
          hint: 'After every cost, reserve and loan payment.',
          body: <NumberField label="Smallest monthly profit" unit="money" max={9_999_999} big value={settings.minMonthlyProfit} onChange={setProfit} required />,
          ready: true,
        },
      ]}
    />
  )
}

const DEFAULT_GROUPS: { name: string; keys: [FigureKey, Unit][] }[] = [
  {
    name: 'Buying and renovating',
    keys: [
      ['closingCostPct', 'percent'],
      ['contingencyPct', 'percent'],
      ['monthsRenovation', 'months'],
      ['monthsLicensing', 'months'],
      ['monthsTenant', 'months'],
      ['monthsWaiting', 'months'],
    ],
  },
  {
    name: 'Hard money loan',
    keys: [
      ['firstPctOfPrice', 'percent'],
      ['firstPctOfRenovation', 'percent'],
      ['firstRate', 'percent'],
      ['firstPointsPct', 'points'],
      ['firstFees', 'money'],
    ],
  },
  {
    name: 'Second loan',
    keys: [
      ['secondRate', 'percent'],
      ['secondFeePct', 'percent'],
    ],
  },
  {
    name: 'Renting',
    keys: [
      ['vacancyPct', 'percent'],
      ['maintenancePct', 'percent'],
      ['reservesPct', 'percent'],
      ['managementPct', 'percent'],
    ],
  },
  {
    name: 'Refinance',
    keys: [
      ['refiMaxLtv', 'percent'],
      ['refiRate', 'percent'],
      ['refiYears', 'years'],
      ['refiCostPct', 'percent'],
      ['refiMinCoverage', 'ratio'],
      ['sellCostPct', 'percent'],
    ],
  },
]

export function MeScreen() {
  const { settings, deals } = useApp()
  const { limits } = settings
  const mine = deals.filter((d) => !d.isDemo)
  const finished = mine.filter((d) =>
    CHECKS.every((c) => c.when !== 'before_offer' || d.checks[c.id].status === 'clear' || d.checks[c.id].status === 'problem'),
  ).length
  const walked = mine.filter((d) => d.decision?.choice === 'walk_away').length
  return (
    <main className="screen">
      <header className="home-head">
        <h1>Me</h1>
        <Marble size={76} />
      </header>

      {finished + walked > 0 && (
        <section className="panel">
          <h2>Good habits</h2>
          <ul className="facts">
            <li>
              <span>Houses with every check before an offer finished</span>
              <b>{finished}</b>
            </li>
            <li>
              <span>Houses you walked away from</span>
              <b>{walked}</b>
            </li>
          </ul>
        </section>
      )}

      <section className="panel">
        <h2>My limits</h2>
        <div className="rows">
          <NumberField label="Most per month from me" unit="money" max={9_999_999} value={limits.monthlyFromMe} onChange={setLimit('monthlyFromMe')} required />
          <NumberField label="Most in total, per house" unit="money" max={9_999_999} value={limits.totalFromMe} onChange={setLimit('totalFromMe')} required />
          <NumberField label="Shortfall I could cover if things go wrong" unit="money" max={9_999_999} value={limits.stressReserve} onChange={setLimit('stressReserve')} required />
          <NumberField label="Smallest monthly profit" unit="money" max={9_999_999} value={settings.minMonthlyProfit} onChange={setProfit} required />
          <NumberField
            label="Lowest offer I would make, share of asking"
            unit="percent"
            max={100}
            value={limits.lowestOfferPct}
            onChange={setLimit('lowestOfferPct')} required
          />
        </div>
      </section>

      <section className="panel">
        <h2>Starting numbers for new houses</h2>
        <p>Planning defaults, not market quotes. Each house shows them as defaults until you enter real ones.</p>
        {DEFAULT_GROUPS.map((g) => (
          <details key={g.name} className="group">
            <summary>{g.name}</summary>
            <div className="rows">
              {g.keys.map(([key, unit]) => (
                <NumberField
                  key={key}
                  label={FIGURE_NAMES[key]}
                  unit={unit}
                  max={unit === 'percent' ? 100 : unit === 'money' ? 9_999_999 : 60}
                  value={settings.defaults[key] ?? null}
                  onChange={(value) =>
                    updateSettings((s) => {
                      const { [key]: _old, ...others } = s.defaults
                      return { ...s, defaults: value === null ? others : { ...others, [key]: value } }
                    })
                  }
                />
              ))}
            </div>
          </details>
        ))}
      </section>

      <section className="panel">
        <h2>Look</h2>
        <Chips<Theme>
          label="Colors"
          options={[
            { id: 'system', name: 'Same as phone' },
            { id: 'light', name: 'Light' },
            { id: 'dark', name: 'Dark' },
          ]}
          value={settings.theme}
          onChange={(theme) => updateSettings((s) => ({ ...s, theme }))}
        />
      </section>

      <DataPanel />
    </main>
  )
}

const RESTORE_ERRORS = {
  not_a_backup: `That is not a ${APP_NAME} backup.`,
  newer_version: `That backup was made by a newer version of ${APP_NAME}. Update the app first.`,
  damaged: 'That backup is damaged. Nothing was changed.',
}

function DataPanel() {
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null)
  const [pending, setPending] = useState<Saved | null>(null)
  const [erasing, setErasing] = useState(false)
  // Pages shown inside another app cannot save files, but they can copy text.
  const [canDownload] = useState(() => typeof window !== 'undefined' && window.self === window.top)

  const read = (text: string) => {
    const parsed = parseBackup(text)
    if (parsed.ok) setPending(parsed.saved)
    else setMessage({ text: RESTORE_ERRORS[parsed.reason], bad: true })
  }
  const download = () => {
    const url = URL.createObjectURL(new Blob([makeBackup(savedData(), todayIso())], { type: 'application/json' }))
    const link = Object.assign(document.createElement('a'), {
      href: url,
      download: `${APP_NAME.toLowerCase()}-${todayIso()}.backup.json`,
    })
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    setMessage({ text: 'Backup file ready. Keep it somewhere safe.' })
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(makeBackup(savedData(), todayIso()))
      setMessage({ text: 'Backup copied. Paste it into a note to keep it.' })
    } catch {
      setMessage({ text: 'Your browser did not allow copying.', bad: true })
    }
  }

  return (
    <section className="panel">
      <h2>Your data</h2>
      <p>Everything stays in this browser, on this device. Nobody else can see it, and nobody can bring it back if it is lost. Save a backup now and then.</p>
      {canDownload ? (
        <Button kind="plain" onClick={download}>
          Save a backup file
        </Button>
      ) : (
        <Button kind="plain" onClick={copy}>
          Copy a backup
        </Button>
      )}
      <label className="btn btn-plain">
        Restore from a backup file
        <input
          type="file"
          accept="application/json,.json,text/plain"
          className="sr-only"
          onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) read(await file.text())
          }}
        />
      </label>
      <button type="button" className="quiet quiet-stop" onClick={() => setErasing(true)}>
        Delete everything
      </button>
      {message && (
        <p className={message.bad ? 'warn' : 'fine'} role="status">
          {message.text}
        </p>
      )}

      {pending && (
        <Sheet title="Replace everything with this backup?" onClose={() => setPending(null)}>
          <p>
            The backup has {pending.deals.length} {pending.deals.length === 1 ? 'house' : 'houses'}. Everything on this device now
            will be replaced.
          </p>
          <Button
            kind="danger"
            onClick={async () => {
              setPending(null)
              const kept = await restore(pending)
              setMessage(
                kept
                  ? { text: 'Backup restored.' }
                  : { text: 'The backup is on screen but could not be saved on this device. Keep the backup file.', bad: true },
              )
            }}
          >
            Replace everything
          </Button>
        </Sheet>
      )}
      {erasing && (
        <Sheet title="Delete everything?" onClose={() => setErasing(false)}>
          <p>Every house, photo, limit and setting on this device will be deleted. This cannot be undone.</p>
          <Button kind="danger" onClick={eraseEverything}>
            Delete everything
          </Button>
        </Sheet>
      )}
    </section>
  )
}
