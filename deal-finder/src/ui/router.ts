import { useSyncExternalStore } from 'react'
import { STEPS, type StepId } from '@/data/deal'

/**
 * Screens live in the address as plain names such as `#deal-ab12-rent`. The whole app is one page,
 * so it opens without a connection once it is installed.
 */
export type Route =
  | { screen: 'deals' }
  | { screen: 'add' }
  | { screen: 'me' }
  | { screen: 'deal'; id: string; part?: 'photos' }
  | { screen: 'step'; id: string; step: StepId; question?: string }
  | { screen: 'one-loan'; id: string }

export function toHash(r: Route): string {
  switch (r.screen) {
    case 'deal':
      return `#deal-${r.id}${r.part ? `-${r.part}` : ''}`
    case 'step':
      return `#deal-${r.id}-${r.step}${r.question ? `-${r.question}` : ''}`
    case 'one-loan':
      return `#deal-${r.id}-oneloan`
    default:
      return `#${r.screen}`
  }
}

export function fromHash(hash: string): Route {
  const [screen, id, step, question] = screenOf(hash).replace(/^#/, '').split('-')
  if (screen === 'add' || screen === 'me') return { screen }
  if (screen === 'deal' && id) {
    if (step === 'oneloan') return { screen: 'one-loan', id }
    if (step === 'photos') return { screen: 'deal', id, part: 'photos' }
    if (STEPS.includes(step as StepId)) return { screen: 'step', id, step: step as StepId, ...(question ? { question } : {}) }
    return { screen: 'deal', id }
  }
  return { screen: 'deals' }
}

const subscribe = (listener: () => void) => {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

const useHash = () =>
  useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => '',
  )

export const useRoute = (): Route => fromHash(useHash())

// A screen with several questions keeps its place in the address too, as `#add/2`. The phone's Back
// button then goes one question back, with no history state for the framework to trip over.

const screenOf = (hash: string) => hash.split('/')[0]!

export function questionIn(hash: string): number {
  const at = Number(hash.split('/')[1])
  return Number.isInteger(at) && at > 0 ? at : 0
}

export function withQuestion(hash: string, at: number): string {
  return at === 0 ? screenOf(hash) : `${screenOf(hash) || '#'}/${at}`
}

export const useQuestion = () => questionIn(useHash())

// --- Moving between screens --------------------------------------------------------------
// The browser does not say which screen Back leads to, so the app keeps its own copy of the way here.

export type Move = 'open' | 'replace' | 'walk'
export interface Trail {
  entries: string[]
  /** Where I am in it. Back leads to the entry before, Forward to the one after. */
  at: number
}

export function follow({ entries, at }: Trail, move: Move, hash: string): Trail {
  if (move === 'replace') return { entries: entries.with(at, hash), at }
  if (move === 'walk') {
    const near = (i: number) => Math.abs(i - at)
    const [there] = [...entries.keys()].filter((i) => i !== at && entries[i] === hash).sort((a, b) => near(a) - near(b))
    if (there !== undefined) return { entries, at: there }
  }
  return { entries: [...entries.slice(0, at + 1), hash], at: at + 1 }
}

const sameScreen = (a: string, b: string) => toHash(fromHash(a)) === toHash(fromHash(b))

/** How many questions of this screen are behind me, and which screen it was opened from, if any. */
export function wayOut({ entries, at }: Trail): { passed: number; behind: string | undefined } {
  let first = at
  while (first > 0 && sameScreen(entries[first - 1]!, entries[at]!)) first--
  return { passed: at - first, behind: entries[first - 1] }
}

const TRAIL = 'way-here'
let trail: Trail = { entries: [''], at: 0 }
let move: Move = 'walk'

function navigate(how: 'open' | 'replace', hash: string) {
  if (hash === window.location.hash) return
  move = how
  if (how === 'open') window.location.hash = hash
  else window.location.replace(hash || '#')
}

/** After a reload the way here is still true. In any other case nothing is known about it. */
function trailBeforeReload(): Trail | null {
  const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  if (visit?.type !== 'reload') return null
  try {
    const kept: Trail = JSON.parse(sessionStorage.getItem(TRAIL) ?? 'null')
    return kept?.entries[kept.at] === window.location.hash ? kept : null
  } catch {
    return null
  }
}

if (typeof window !== 'undefined') {
  trail = trailBeforeReload() ?? { entries: [window.location.hash], at: 0 }
  window.addEventListener('click', (e) => {
    const link = e.target instanceof Element ? e.target.closest('a') : null
    const leaves = e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey
    if (link?.getAttribute('href')?.startsWith('#') && !leaves && link.hash !== window.location.hash) move = 'open'
  })
  window.addEventListener('hashchange', () => {
    trail = follow(trail, move, window.location.hash)
    move = 'walk'
    try {
      sessionStorage.setItem(TRAIL, JSON.stringify(trail))
    } catch {
      // Without storage a reload forgets the way here, and Done leads to the house instead.
    }
  })
}

export const go = (r: Route) => navigate('open', toHash(r))

export const showQuestion = (at: number, how: 'open' | 'replace' = 'open') =>
  navigate(how, withQuestion(window.location.hash, at))

/**
 * Leaves a finished screen for `r`, or for the screen it was opened from. Back will skip all its
 * questions, and never shows the same screen twice.
 */
export function leaveTo(r: Route | null, otherwise: Route = { screen: 'deals' }) {
  const { passed, behind } = wayOut(trail)
  const target = toHash(r ?? (behind === undefined ? otherwise : fromHash(behind)))
  const steps = behind !== undefined && sameScreen(behind, target) ? passed + 1 : passed
  const arrive = () => {
    if (!sameScreen(window.location.hash, target)) navigate('replace', target)
  }
  if (steps === 0) return arrive()
  const arrived = () => {
    clearTimeout(late)
    window.removeEventListener('hashchange', arrived)
    arrive()
  }
  const late = setTimeout(arrived, 500)
  window.addEventListener('hashchange', arrived)
  window.history.go(-steps)
}
