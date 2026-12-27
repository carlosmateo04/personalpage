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
  | { screen: 'deal'; id: string }
  | { screen: 'step'; id: string; step: StepId }
  | { screen: 'one-loan'; id: string }

export function toHash(r: Route): string {
  switch (r.screen) {
    case 'deal':
      return `#deal-${r.id}`
    case 'step':
      return `#deal-${r.id}-${r.step}`
    case 'one-loan':
      return `#deal-${r.id}-oneloan`
    default:
      return `#${r.screen}`
  }
}

export function fromHash(hash: string): Route {
  const [screen, id, step] = hash.replace(/^#/, '').split('-')
  if (screen === 'add' || screen === 'me') return { screen }
  if (screen === 'deal' && id) {
    if (step === 'oneloan') return { screen: 'one-loan', id }
    if (STEPS.includes(step as StepId)) return { screen: 'step', id, step: step as StepId }
    return { screen: 'deal', id }
  }
  return { screen: 'deals' }
}

const subscribe = (listener: () => void) => {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

export function useRoute(): Route {
  return fromHash(
    useSyncExternalStore(
      subscribe,
      () => window.location.hash,
      () => '',
    ),
  )
}

export function go(r: Route) {
  window.location.hash = toHash(r)
}
