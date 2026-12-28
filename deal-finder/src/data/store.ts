import { useSyncExternalStore } from 'react'
import { readHunt, type FoundHouse, type Hunt } from '@/finder/hunt'
import type { Photo, Saved } from './backup'
import type { Deal } from './deal'
import { defaultSettings, type Settings, type TurnedDown } from './settings'
import * as storage from './storage'
import type { Draft } from './storage'

export interface AppState {
  /** `closed` means the saved data could not be opened, which is not the same as having none. */
  phase: 'loading' | 'ready' | 'closed'
  settings: Settings
  deals: Deal[]
  photos: Record<string, Photo>
  draft: Draft | null
  /** `failing`: something on screen is not saved yet. `off`: I chose to go on without saving. */
  saving: 'ok' | 'failing' | 'off'
  unreadable: number
  /** What the finder found. `failed` with houses means they are from the last time that worked. */
  hunt: Hunt | null
  hunting: 'looking' | 'ready' | 'failed'
}

const initial: AppState = {
  phase: 'loading',
  settings: defaultSettings(),
  deals: [],
  photos: {},
  draft: null,
  saving: 'ok',
  unreadable: 0,
  hunt: null,
  hunting: 'looking',
}

let state = initial
const listeners = new Set<() => void>()

function set(change: Partial<AppState>) {
  state = { ...state, ...change }
  for (const listener of listeners) listener()
}

// --- Saving ------------------------------------------------------------------------------

let unfinished = 0
let writes = 0

/** What a change touched. Only names are kept, so a late save always writes what is on screen by then. */
interface Touched {
  settings: boolean
  draft: boolean
  deals: Set<string>
  photos: Set<string>
  /** Everything was replaced, so old records must go before all is well. */
  everything: boolean
}
const nothing = (): Touched => ({ settings: false, draft: false, deals: new Set(), photos: new Set(), everything: false })
const isNothing = (t: Touched) => !t.settings && !t.draft && !t.everything && t.deals.size + t.photos.size === 0
const both = (a: Touched, b: Partial<Touched>): Touched => ({
  settings: a.settings || !!b.settings,
  draft: a.draft || !!b.draft,
  deals: new Set([...a.deals, ...(b.deals ?? [])]),
  photos: new Set([...a.photos, ...(b.photos ?? [])]),
  everything: a.everything || !!b.everything,
})
let unsaved = nothing()

/** Each record alone, so that one that does not fit holds back no other. */
const oneByOne = (t: Touched): Touched[] =>
  [
    ...[...t.deals].map((id) => ({ deals: new Set([id]) })),
    ...(t.settings ? [{ settings: true }] : []),
    ...(t.draft ? [{ draft: true }] : []),
    ...[...t.photos].map((id) => ({ photos: new Set([id]) })),
  ].map((part) => both(nothing(), part))

/** A touched record that is still on screen is written. One that is not was removed. */
function changesIn(t: Touched): storage.Changes {
  const deals = state.deals.filter((d) => t.deals.has(d.id))
  const photos = [...t.photos].flatMap((id) => state.photos[id] ?? [])
  const gone = (ids: Set<string>, kept: { id: string }[]) => [...ids].filter((id) => !kept.some((k) => k.id === id))
  return {
    ...(t.settings && { settings: state.settings }),
    ...(t.draft && { draft: state.draft }),
    deals,
    photos,
    gone: { deals: gone(t.deals, deals), photos: gone(t.photos, photos) },
  }
}

/**
 * Changes show at once and are saved after. A failed save is shown to the person, never swallowed, and
 * each later save tries again to write what is still missing. Tells whether all of it is saved now.
 */
async function persist(touched: Partial<Touched>): Promise<boolean> {
  if (state.saving === 'off') return false
  const all = both(unsaved, touched)
  // What was replaced in full can only be written in full.
  const together = all.everything || isNothing(unsaved)
  unsaved = nothing()
  unfinished++
  writes++
  const write = (part: Touched) =>
    (part.everything ? storage.replaceAll({ ...savedData(), draft: state.draft }) : storage.save(changesIn(part))).then(
      () => true,
      () => false,
    )
  let failed = nothing()
  if (!together || !(await write(all))) {
    if (all.everything) failed = all
    else for (const part of oneByOne(all)) if (!(await write(part))) failed = both(failed, part)
  }
  unfinished--
  unsaved = both(unsaved, failed)
  otherTabs?.postMessage('saved')
  if (!isNothing(failed)) set({ saving: 'failing' })
  else if (state.saving === 'failing' && isNothing(unsaved) && unfinished === 0) {
    set({ saving: 'ok' })
    // Other tabs may have saved changes that were not shown here in the meantime.
    queueMicrotask(() => void refresh())
  }
  return isNothing(failed)
}

// --- The same app open twice ----------------------------------------------------------------

let otherTabs: BroadcastChannel | null = null

function followOtherTabs() {
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void refresh())
  try {
    otherTabs = new BroadcastChannel('deal-finder')
    otherTabs.onmessage = () => void refresh()
  } catch {
    // Not available here. Coming back to the tab still refreshes it.
  }
}

/** Shows what another tab saved. Skipped while this tab has changes of its own that are not saved yet. */
export async function refresh() {
  const quiet = () => state.phase === 'ready' && state.saving === 'ok' && unfinished === 0
  if (!quiet()) return
  const before = writes
  const loaded = await storage.loadAll().catch(() => null)
  if (loaded && quiet() && writes === before) show(loaded)
}

function show({ settings, deals, photos, draft, unreadable }: storage.Loaded) {
  set({ phase: 'ready', settings, deals, draft, photos: Object.fromEntries(photos.map((p) => [p.id, p])), unreadable })
}

export const getState = () => state

export function useApp(): AppState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getState,
    () => initial,
  )
}

let starting = false

export async function start() {
  if (starting) return
  starting = true
  try {
    show(await storage.loadAll())
  } catch {
    set({ phase: 'closed' })
    return
  }
  if (typeof document === 'undefined') return
  followOtherTabs()
  // Asks the browser not to clear this data when space runs low. It may say no.
  void navigator.storage?.persist?.().catch(() => false)
}

/** For a browser that keeps nothing. Never writes, so data that could not be opened stays as it was. */
export function continueWithoutSaving() {
  set({ phase: 'ready', saving: 'off' })
}

// --- Found houses ---------------------------------------------------------------------------------

const HOUSES = 'houses.json'

/** Reads what the finder found this morning. */
export async function findHouses() {
  set({ hunting: 'looking' })
  try {
    const response = await fetch(HOUSES, { cache: 'no-cache' })
    if (!response.ok) throw new Error(`${HOUSES} answered ${response.status}`)
    const hunt = readHunt(await response.json())
    set({ hunt, hunting: 'ready' })
    if (state.saving !== 'off') await storage.saveHunt(hunt).catch(() => {})
  } catch {
    const last = state.hunt ?? (await storage.loadHunt().catch(() => null)) ?? null
    set({ hunt: last, hunting: 'failed' })
  }
}

export function turnDown(house: FoundHouse, reason: TurnedDown, date: string) {
  updateSettings((s) => ({ ...s, hidden: { ...s.hidden, [house.id]: { reason, price: house.price, date } } }))
}

export function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => (b % 36).toString(36)).join('')
}

export function updateSettings(change: (s: Settings) => Settings) {
  set({ settings: change(state.settings) })
  void persist({ settings: true })
}

export const NEW_HOUSE: Draft = { address: '', area: 'baltimore_city', price: null, link: '', photos: [] }

export function updateDraft(change: Partial<Draft> | ((d: Draft) => Partial<Draft>)) {
  const before = state.draft ?? NEW_HOUSE
  set({ draft: { ...before, ...(typeof change === 'function' ? change(before) : change) } })
  void persist({ draft: true })
}

export function clearDraft() {
  set({ draft: null })
  void persist({ draft: true })
}

export function addDeal(deal: Deal) {
  set({ deals: [deal, ...state.deals.filter((d) => d.id !== deal.id)] })
  void persist({ deals: new Set([deal.id]) })
}

export function updateDeal(id: string, change: (d: Deal) => Deal) {
  const before = state.deals.find((d) => d.id === id)
  if (!before) return
  const after = change(before)
  if (after === before) return
  set({ deals: state.deals.map((d) => (d.id === id ? after : d)) })
  void persist({ deals: new Set([id]) })
}

export function removeDeal(deal: Deal) {
  const photos = { ...state.photos }
  for (const id of deal.photoIds) delete photos[id]
  set({ deals: state.deals.filter((d) => d.id !== deal.id), photos })
  void persist({ deals: new Set([deal.id]), photos: new Set(deal.photoIds) })
}

export function addPhotos(dealId: string, dataUrls: string[]) {
  const deal = state.deals.find((d) => d.id === dealId)
  if (!deal || dataUrls.length === 0) return
  const added = dataUrls.map((dataUrl) => ({ id: newId(), dealId, dataUrl }))
  const after = { ...deal, photoIds: [...deal.photoIds, ...added.map((p) => p.id)] }
  set({
    deals: state.deals.map((d) => (d.id === dealId ? after : d)),
    photos: { ...state.photos, ...Object.fromEntries(added.map((p) => [p.id, p])) },
  })
  void persist({ deals: new Set([dealId]), photos: new Set(added.map((p) => p.id)) })
}

export function removePhoto(dealId: string, photoId: string) {
  const deal = state.deals.find((d) => d.id === dealId)
  if (!deal) return
  const after = { ...deal, photoIds: deal.photoIds.filter((id) => id !== photoId) }
  const { [photoId]: _gone, ...photos } = state.photos
  set({ deals: state.deals.map((d) => (d.id === dealId ? after : d)), photos })
  void persist({ deals: new Set([dealId]), photos: new Set([photoId]) })
}

export function savedData(): Saved {
  return { settings: state.settings, deals: state.deals, photos: Object.values(state.photos) }
}

/** Tells whether the backup is really on this device now, not only on screen. */
export function restore(saved: Saved): Promise<boolean> {
  set({
    settings: saved.settings,
    deals: saved.deals,
    photos: Object.fromEntries(saved.photos.map((p) => [p.id, p])),
    draft: null,
    unreadable: 0,
  })
  return persist({ everything: true })
}

export function eraseEverything() {
  set({ settings: defaultSettings(), deals: [], photos: {}, draft: null, unreadable: 0 })
  void persist({ everything: true })
}
