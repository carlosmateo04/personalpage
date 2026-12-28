import { useSyncExternalStore } from 'react'
import { STEPS, type StepId } from '@/data/deal'

/**
 * Screens live in the address as plain names such as `#deal-ab12-rent`. The whole app is one page,
 * so it opens without a connection once it is installed.
 */
export type Route =
  | { screen: 'today' }
  /** The questions about what to look for. */
  | { screen: 'wishes' }
  /** A house the app found, before I save it. */
  | { screen: 'found'; id: string }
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
    case 'found':
      return `#found-${r.id}`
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
  if (screen === 'add' || screen === 'me' || screen === 'deals' || screen === 'wishes') return { screen }
  if (screen === 'found' && id) return { screen, id }
  if (screen === 'deal' && id) {
    if (step === 'oneloan') return { screen: 'one-loan', id }
    if (step === 'photos') return { screen: 'deal', id, part: 'photos' }
    if (STEPS.includes(step as StepId)) return { screen: 'step', id, step: step as StepId, ...(question ? { question } : {}) }
    return { screen: 'deal', id }
  }
  return { screen: 'today' }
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
    // A jump to a place I have not been says nothing about what is behind it.
    return there === undefined ? { entries: [hash], at: 0 } : { entries, at: there }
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
/** How far down each entry of the trail was scrolled when I left it. */
const scrolled: number[] = []
let landing = 0
/** Where a screen starts: at the top, or where I left it when I came back to it. */
export const startsAt = () => landing

/** The second tap of a double tap lands on a screen nobody has seen yet, so it does nothing. */
const DOUBLE_TAP_MS = 350
let arrived = -Infinity

function navigate(how: 'open' | 'replace', hash: string) {
  if (hash === window.location.hash) return
  move = how
  if (how === 'open') window.location.hash = hash
  else window.location.replace(hash || '#')
}

/** After a reload, or when the browser brings the tab back, the way here is still true. Otherwise it is unknown. */
function trailKept(): Trail | null {
  const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  if (visit?.type !== 'reload' && visit?.type !== 'back_forward') return null
  try {
    const kept: Trail = JSON.parse(sessionStorage.getItem(TRAIL) ?? 'null')
    return kept?.entries[kept.at] === window.location.hash ? kept : null
  } catch {
    return null
  }
}

if (typeof window !== 'undefined') {
  trail = trailKept() ?? { entries: [window.location.hash], at: 0 }
  // The browser would scroll a new screen to where the one before it was.
  window.history.scrollRestoration = 'manual'
  window.addEventListener(
    'click',
    (e) => {
      // A click without a count comes from the keyboard or a screen reader.
      if (e.detail === 0 || performance.now() - arrived > DOUBLE_TAP_MS) return
      e.preventDefault()
      e.stopPropagation()
    },
    { capture: true },
  )
  window.addEventListener('click', (e) => {
    const link = e.target instanceof Element ? e.target.closest('a') : null
    const leaves = e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey
    if (link?.getAttribute('href')?.startsWith('#') && !leaves && link.hash !== window.location.hash) move = 'open'
  })
  window.addEventListener('hashchange', () => {
    scrolled[trail.at] = window.scrollY
    trail = follow(trail, move, window.location.hash)
    landing = move === 'walk' ? (scrolled[trail.at] ?? 0) : 0
    move = 'walk'
    arrived = performance.now()
    try {
      sessionStorage.setItem(TRAIL, JSON.stringify(trail))
    } catch {
      // Without storage a reload forgets the way here, and Done leads to the house instead.
    }
  })
}

export const go = (r: Route) => navigate('open', toHash(r))

export const showQuestion = (at: number) => navigate('open', withQuestion(window.location.hash, at))

/** Returns to an earlier question that is in the way. It is behind me, unless a reload lost the way here. */
export function returnToQuestion(at: number) {
  const hash = withQuestion(window.location.hash, at)
  const there = trail.entries.lastIndexOf(hash, trail.at)
  if (there === -1) navigate('replace', hash)
  else window.history.go(there - trail.at)
}

/**
 * Leaves a finished screen for `r`, or for the screen it was opened from. Back will skip all its
 * questions, and never shows the same screen twice.
 */
export function leaveTo(r: Route | null, otherwise: Route = { screen: 'today' }) {
  const { passed, behind } = wayOut(trail)
  const target = toHash(r ?? (behind === undefined ? otherwise : fromHash(behind)))
  const steps = behind !== undefined && sameScreen(behind, target) ? passed + 1 : passed
  // Finishing something shows its result from the top. Going back to where I was keeps my place there.
  if (r) scrolled[trail.at - steps] = 0
  const arrive = () => {
    if (!sameScreen(window.location.hash, target)) navigate('replace', target)
  }
  if (steps === 0) return arrive()
  const walked = () => {
    clearTimeout(late)
    window.removeEventListener('hashchange', walked)
    arrive()
  }
  const late = setTimeout(walked, 500)
  window.addEventListener('hashchange', walked)
  window.history.go(-steps)
}
