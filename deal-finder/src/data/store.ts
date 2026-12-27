import { useSyncExternalStore } from 'react'
import type { Photo, Saved } from './backup'
import type { Deal } from './deal'
import { defaultSettings, type Settings } from './settings'
import * as storage from './storage'

export interface AppState {
  /** `closed` means the saved data could not be opened, which is not the same as having none. */
  phase: 'loading' | 'ready' | 'closed'
  settings: Settings
  deals: Deal[]
  photos: Record<string, Photo>
  /** `failing`: something on screen is not saved yet. `off`: I chose to go on without saving. */
  saving: 'ok' | 'failing' | 'off'
  unreadable: number
}

const initial: AppState = {
  phase: 'loading',
  settings: defaultSettings(),
  deals: [],
  photos: {},
  saving: 'ok',
  unreadable: 0,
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
let failures = 0
/** After a failed "replace everything", old records are still on disk and must go before all is well. */
let mustReplace = false
/** Everything removed since the app opened, in case a removal has to be finished later. */
const removed = { deals: new Set<string>(), photos: new Set<string>() }

/**
 * Changes show at once and are saved after. A failed save is shown to the person, never swallowed,
 * and the warning stays until everything on screen has really been saved. Tells whether this one was.
 */
async function persist(write: () => Promise<void>, replaces = false): Promise<boolean> {
  if (state.saving === 'off') return false
  unfinished++
  writes++
  try {
    await write()
    if (replaces) mustReplace = false
    if (state.saving === 'failing') {
      const before = failures
      await (mustReplace ? storage.replaceAll(savedData()) : storage.saveAll(savedData(), removed))
      mustReplace = false
      if (failures === before) set({ saving: 'ok' })
    }
    otherTabs?.postMessage('saved')
    return true
  } catch {
    failures++
    if (replaces) mustReplace = true
    set({ saving: 'failing' })
    return false
  } finally {
    unfinished--
  }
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

function show({ settings, deals, photos, unreadable }: storage.Loaded) {
  set({ phase: 'ready', settings, deals, photos: Object.fromEntries(photos.map((p) => [p.id, p])), unreadable })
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

export function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => (b % 36).toString(36)).join('')
}

export function updateSettings(change: (s: Settings) => Settings) {
  const settings = change(state.settings)
  set({ settings })
  void persist(() => storage.saveSettings(settings))
}

export function addDeal(deal: Deal) {
  set({ deals: [deal, ...state.deals.filter((d) => d.id !== deal.id)] })
  void persist(() => storage.saveDeal(deal))
}

export function updateDeal(id: string, change: (d: Deal) => Deal) {
  const before = state.deals.find((d) => d.id === id)
  if (!before) return
  const after = change(before)
  if (after === before) return
  set({ deals: state.deals.map((d) => (d.id === id ? after : d)) })
  void persist(() => storage.saveDeal(after))
}

export function removeDeal(deal: Deal) {
  const photos = { ...state.photos }
  removed.deals.add(deal.id)
  for (const id of deal.photoIds) {
    removed.photos.add(id)
    delete photos[id]
  }
  set({ deals: state.deals.filter((d) => d.id !== deal.id), photos })
  void persist(() => storage.deleteDeal(deal))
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
  void persist(() => storage.savePhotos(added, after))
}

export function removePhoto(dealId: string, photoId: string) {
  const deal = state.deals.find((d) => d.id === dealId)
  if (!deal) return
  removed.photos.add(photoId)
  const after = { ...deal, photoIds: deal.photoIds.filter((id) => id !== photoId) }
  const { [photoId]: _gone, ...photos } = state.photos
  set({ deals: state.deals.map((d) => (d.id === dealId ? after : d)), photos })
  void persist(() => storage.deletePhoto(photoId, after))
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
    unreadable: 0,
  })
  return persist(() => storage.replaceAll(saved), true)
}

export function eraseEverything() {
  set({ settings: defaultSettings(), deals: [], photos: {}, unreadable: 0 })
  void persist(() => storage.replaceAll(null), true)
}
