import { useSyncExternalStore } from 'react'
import type { Photo, Saved } from './backup'
import type { Deal } from './deal'
import { defaultSettings, type Settings } from './settings'
import * as storage from './storage'

export interface AppState {
  phase: 'loading' | 'ready'
  settings: Settings
  deals: Deal[]
  photos: Record<string, Photo>
  /** `failing` means the last change is on screen but was not saved. */
  saving: 'ok' | 'failing'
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

/** Shows the change at once, then saves it. A failed save is shown to the person, never swallowed. */
function persist(work: Promise<void>) {
  work.then(
    () => state.saving !== 'ok' && set({ saving: 'ok' }),
    () => set({ saving: 'failing' }),
  )
}

export function useApp(): AppState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => state,
    () => initial,
  )
}

export async function start() {
  if (state.phase === 'ready') return
  try {
    const { settings, deals, photos, unreadable } = await storage.loadAll()
    set({ phase: 'ready', settings, deals, photos: Object.fromEntries(photos.map((p) => [p.id, p])), unreadable })
    // Asks the browser not to clear this data when space runs low. It may say no.
    void navigator.storage?.persist?.().catch(() => false)
  } catch {
    set({ phase: 'ready', saving: 'failing' })
  }
}

export function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => (b % 36).toString(36)).join('')
}

export function updateSettings(change: (s: Settings) => Settings) {
  const settings = change(state.settings)
  set({ settings })
  persist(storage.saveSettings(settings))
}

export function addDeal(deal: Deal) {
  set({ deals: [deal, ...state.deals.filter((d) => d.id !== deal.id)] })
  persist(storage.saveDeal(deal))
}

export function updateDeal(id: string, change: (d: Deal) => Deal) {
  const before = state.deals.find((d) => d.id === id)
  if (!before) return
  const after = change(before)
  if (after === before) return
  set({ deals: state.deals.map((d) => (d.id === id ? after : d)) })
  persist(storage.saveDeal(after))
}

export function removeDeal(deal: Deal) {
  const photos = { ...state.photos }
  for (const id of deal.photoIds) delete photos[id]
  set({ deals: state.deals.filter((d) => d.id !== deal.id), photos })
  persist(storage.deleteDeal(deal))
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
  persist(storage.savePhotos(added, after))
}

export function removePhoto(dealId: string, photoId: string) {
  const deal = state.deals.find((d) => d.id === dealId)
  if (!deal) return
  const after = { ...deal, photoIds: deal.photoIds.filter((id) => id !== photoId) }
  const { [photoId]: _gone, ...photos } = state.photos
  set({ deals: state.deals.map((d) => (d.id === dealId ? after : d)), photos })
  persist(storage.deletePhoto(photoId, after))
}

export function savedData(): Saved {
  return { settings: state.settings, deals: state.deals, photos: Object.values(state.photos) }
}

export function restore(saved: Saved) {
  set({
    settings: saved.settings,
    deals: saved.deals,
    photos: Object.fromEntries(saved.photos.map((p) => [p.id, p])),
    unreadable: 0,
  })
  persist(storage.replaceAll(saved))
}

export function eraseEverything() {
  set({ settings: defaultSettings(), deals: [], photos: {}, unreadable: 0 })
  persist(storage.replaceAll(null))
}
