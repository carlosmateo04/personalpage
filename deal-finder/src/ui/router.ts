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

export function go(r: Route) {
  window.location.hash = toHash(r)
}

/** Like `go`, but the phone's Back button will skip the screen being left. */
export function goInstead(r: Route) {
  window.location.replace(toHash(r))
}
