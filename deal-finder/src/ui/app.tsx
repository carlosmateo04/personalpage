'use client'

import { useEffect, useRef } from 'react'
import { continueWithoutSaving, findHouses, getState, start, useApp } from '@/data/store'
import { Icon, Marble } from './art'
import { APP_NAME } from './copy'
import { Button } from './parts'
import { go, startsAt, toHash, useRoute } from './router'
import { ChecksScreen } from './screens/checks'
import { DealScreen } from './screens/deal'
import { AddDealScreen, DealsScreen } from './screens/deals'
import { DecisionScreen } from './screens/decision'
import { FoundScreen } from './screens/found'
import { MeScreen } from './screens/me'
import { OneLoanScreen } from './screens/one-loan'
import { StepScreen } from './screens/steps'
import { TodayScreen } from './screens/today'
import { WishesScreen } from './screens/wishes'

/** The search runs once a morning, so a page opened hours ago may show yesterday's houses. */
const looksOld = () => {
  const { hunt } = getState()
  return !hunt || Date.now() - Date.parse(hunt.madeAt) > 12 * 3_600_000
}

export function App() {
  const { phase, settings, deals, saving, unreadable, hunt } = useApp()
  const route = useRoute()

  useEffect(() => {
    void start().then(findHouses)
    // Back in the morning to a page that was left open: look again.
    const again = () => document.visibilityState === 'visible' && looksOld() && void findHouses()
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [])
  useEffect(() => {
    if (phase !== 'ready') return
    if (settings.theme === 'system') document.documentElement.removeAttribute('data-app-theme')
    else document.documentElement.setAttribute('data-app-theme', settings.theme)
  }, [phase, settings.theme])

  // A new screen starts at the top, one I return to where I left it, and screen readers at its heading.
  const photos = route.screen === 'deal' && route.part === 'photos'
  const place = [toHash(route), phase, settings.setupDone, deals.length === 0, hunt === null].join()
  const shown = useRef(place)
  useEffect(() => {
    if (shown.current === place) return
    shown.current = place
    const part = photos ? document.getElementById('photos') : null
    const start = part ?? document.querySelector<HTMLElement>('h1')
    if (part) part.scrollIntoView()
    else window.scrollTo(0, startsAt())
    if (!start) return
    start.tabIndex = -1
    start.focus({ preventScroll: true })
  }, [place, photos])

  if (phase === 'loading')
    return (
      <div className="splash" role="status" aria-label="Opening">
        <Marble size={150} />
        <strong>{APP_NAME}</strong>
      </div>
    )

  if (phase === 'closed')
    return (
      <main className="screen empty">
        <Marble size={150} mood="stop" />
        <h1>Your saved houses could not be opened</h1>
        <p>Nothing was deleted. Close other tabs with {APP_NAME} in them, then try again.</p>
        <Button onClick={() => window.location.reload()}>Try again</Button>
        <button type="button" className="quiet" onClick={continueWithoutSaving}>
          Use it without saving
        </button>
      </main>
    )

  const tabs = settings.setupDone && ['today', 'deals', 'me'].includes(route.screen)
  return (
    <div className={`app ${tabs ? 'has-tabs' : ''}`}>
      {saving === 'failing' && (
        <p className="banner banner-stay" role="alert">
          Not saved. <span className="banner-more">This browser may be blocking storage or be out of space.</span> Save a backup from
          Me before you close the app.
        </p>
      )}
      {saving === 'off' && (
        <p className="banner banner-stay" role="status">
          Nothing you do now is saved. Reload the page to try opening your saved houses again.
        </p>
      )}
      {unreadable > 0 && (
        <p className="banner" role="alert">
          {unreadable === 1 ? '1 saved item' : `${unreadable} saved items`} could not be read and {unreadable === 1 ? 'is' : 'are'} not
          shown. Nothing was deleted.
        </p>
      )}
      {settings.setupDone ? <Screen /> : <WishesScreen />}
      {tabs && (
        <nav className="tabs" aria-label="Main">
          <a href={toHash({ screen: 'today' })} aria-current={route.screen === 'today' ? 'page' : undefined}>
            <Icon name="search" size={26} /> Today
          </a>
          <a href={toHash({ screen: 'deals' })} aria-current={route.screen === 'deals' ? 'page' : undefined}>
            <Icon name="house" size={26} /> Saved
          </a>
          <a href={toHash({ screen: 'me' })} aria-current={route.screen === 'me' ? 'page' : undefined}>
            <Icon name="person" size={26} /> Me
          </a>
        </nav>
      )}
    </div>
  )
}

function Screen() {
  const { deals, settings } = useApp()
  const route = useRoute()
  if (route.screen === 'today') return <TodayScreen />
  if (route.screen === 'wishes') return <WishesScreen />
  if (route.screen === 'found') return <FoundScreen key={route.id} id={route.id} />
  if (route.screen === 'deals') return <DealsScreen />
  if (route.screen === 'add') return <AddDealScreen />
  if (route.screen === 'me') return <MeScreen />

  const deal = deals.find((d) => d.id === route.id)
  if (!deal)
    return (
      <main className="screen empty">
        <Marble size={150} mood="thinking" />
        <h1>That house is not on this device</h1>
        <p>It may have been removed, or it was added on another device.</p>
        <Button onClick={() => go({ screen: 'deals' })}>See your houses</Button>
      </main>
    )
  if (route.screen === 'deal') return <DealScreen deal={deal} settings={settings} />
  if (route.screen === 'one-loan') return <OneLoanScreen deal={deal} settings={settings} />
  if (route.step === 'checks') return <ChecksScreen deal={deal} settings={settings} />
  if (route.step === 'decision') return <DecisionScreen deal={deal} settings={settings} />
  return <StepScreen deal={deal} step={route.step} question={route.question} settings={settings} />
}
