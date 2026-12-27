import { beforeEach, describe, expect, test, vi } from 'vitest'
import { demoDeal } from './demo'
import { defaultSettings } from './settings'
import type { Loaded } from './storage'

/** Stands in for the browser's database, which can refuse a read or a write. */
const disk = vi.hoisted(() => ({
  deals: new Map<string, any>(),
  photos: new Map<string, any>(),
  settings: null as any,
  refuse: new Set<string>(),
}))
vi.mock('./storage', () => {
  const guarded = (name: string, work: (...args: any[]) => void) => async (...args: any[]) => {
    if (disk.refuse.has(name)) throw new Error(`${name} refused`)
    work(...args)
  }
  const saveAll = ({ settings, deals, photos }: any) => {
    disk.settings = settings
    for (const d of deals) disk.deals.set(d.id, d)
    for (const p of photos) disk.photos.set(p.id, p)
  }
  return {
    loadAll: async (): Promise<Loaded> => {
      if (disk.refuse.has('loadAll')) throw new Error('refused')
      return {
        settings: disk.settings ?? defaultSettings(),
        deals: [...disk.deals.values()],
        photos: [...disk.photos.values()],
        unreadable: 0,
      }
    },
    saveSettings: guarded('saveSettings', (s) => (disk.settings = s)),
    saveDeal: guarded('saveDeal', (d) => disk.deals.set(d.id, d)),
    savePhotos: guarded('savePhotos', (photos, d) => {
      for (const p of photos) disk.photos.set(p.id, p)
      disk.deals.set(d.id, d)
    }),
    deletePhoto: guarded('deletePhoto', (id, d) => {
      disk.photos.delete(id)
      disk.deals.set(d.id, d)
    }),
    deleteDeal: guarded('deleteDeal', (d) => disk.deals.delete(d.id)),
    saveAll: guarded('saveAll', (saved, gone) => {
      for (const id of gone.deals) disk.deals.delete(id)
      for (const id of gone.photos) disk.photos.delete(id)
      saveAll(saved)
    }),
    replaceAll: guarded('replaceAll', (saved) => {
      disk.deals.clear()
      disk.photos.clear()
      disk.settings = null
      if (saved) saveAll(saved)
    }),
  }
})

const settled = () => new Promise((done) => setTimeout(done, 0))
const jpeg = 'data:image/jpeg;base64,AAAA'

async function open() {
  vi.resetModules()
  const store = await import('./store')
  await store.start()
  return store
}

beforeEach(() => {
  disk.deals.clear()
  disk.photos.clear()
  disk.settings = null
  disk.refuse.clear()
})

describe('a save that fails', () => {
  test('is reported until everything on screen is really saved', async () => {
    const store = await open()
    store.addDeal(demoDeal(80_000, '2026-12-27'))
    await settled()

    disk.refuse.add('savePhotos').add('saveAll')
    store.addPhotos('demo80', [jpeg])
    await settled()
    expect(store.getState().saving).toBe('failing')

    // Another change goes through, but the photo is still not on disk.
    store.updateSettings((s) => ({ ...s, minMonthlyProfit: 200 }))
    await settled()
    expect(store.getState().saving).toBe('failing')
    expect(disk.settings.minMonthlyProfit).toBe(200)

    disk.refuse.clear()
    store.updateSettings((s) => ({ ...s, minMonthlyProfit: 250 }))
    await settled()
    expect(store.getState().saving).toBe('ok')
    expect(disk.photos.size).toBe(1)
  })

  test('of "Delete everything" does not leave the old houses behind once saving works again', async () => {
    const store = await open()
    store.addDeal(demoDeal(80_000, '2026-12-27'))
    await settled()
    disk.refuse.add('replaceAll')
    store.eraseEverything()
    await settled()
    expect(store.getState().saving).toBe('failing')
    disk.refuse.clear()
    store.updateSettings((s) => ({ ...s, setupDone: true }))
    await settled()
    expect(store.getState().saving).toBe('ok')
    expect(disk.deals.size).toBe(0)
  })
})

describe('a removal that fails', () => {
  test('is finished before the warning goes away', async () => {
    const store = await open()
    store.addDeal(demoDeal(80_000, '2026-12-27'))
    store.addDeal(demoDeal(150_000, '2026-12-27'))
    store.addPhotos('demo150', [jpeg])
    await settled()
    const [photo] = store.getState().deals.find((d) => d.id === 'demo150')!.photoIds
    disk.refuse.add('deleteDeal').add('deletePhoto')
    store.removeDeal(store.getState().deals.find((d) => d.id === 'demo80')!)
    store.removePhoto('demo150', photo!)
    await settled()
    expect(store.getState().saving).toBe('failing')
    disk.refuse.clear()
    store.updateSettings((s) => ({ ...s, minMonthlyProfit: 200 }))
    await settled()
    expect(store.getState().saving).toBe('ok')
    expect([...disk.deals.keys()]).toEqual(['demo150'])
    expect(disk.photos.size).toBe(0)
  })

  test('of a backup is not reported as restored', async () => {
    const store = await open()
    disk.refuse.add('replaceAll')
    expect(await store.restore(store.savedData())).toBe(false)
    disk.refuse.clear()
    expect(await store.restore(store.savedData())).toBe(true)
  })
})

describe('saved data that cannot be opened', () => {
  test('is not shown as an empty app, and nothing is written over it', async () => {
    disk.settings = { ...defaultSettings(), setupDone: true, minMonthlyProfit: 400 }
    disk.refuse.add('loadAll')
    const store = await open()
    expect(store.getState().phase).toBe('closed')

    store.continueWithoutSaving()
    expect(store.getState()).toMatchObject({ phase: 'ready', saving: 'off' })
    store.updateSettings((s) => ({ ...s, setupDone: true }))
    store.addDeal(demoDeal(80_000, '2026-12-27'))
    await settled()
    expect(store.getState().deals).toHaveLength(1)
    expect(store.getState().saving).toBe('off')
    expect(disk.settings.minMonthlyProfit).toBe(400)
    expect(disk.deals.size).toBe(0)
  })
})

describe('the same app open twice', () => {
  test('picks up what the other one saved', async () => {
    const store = await open()
    store.addDeal(demoDeal(80_000, '2026-12-27'))
    await settled()
    disk.deals.set('demo80', { ...disk.deals.get('demo80'), address: 'Changed in the other tab' })
    await store.refresh()
    expect(store.getState().deals[0]!.address).toBe('Changed in the other tab')
  })

  test('never drops a change that is not saved yet', async () => {
    const store = await open()
    store.addDeal(demoDeal(80_000, '2026-12-27'))
    await settled()
    disk.refuse.add('saveDeal').add('saveAll')
    store.updateDeal('demo80', (d) => ({ ...d, address: 'Only on screen' }))
    await settled()
    await store.refresh()
    expect(store.getState().deals[0]!.address).toBe('Only on screen')
  })
})
