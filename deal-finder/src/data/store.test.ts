import { beforeEach, describe, expect, test, vi } from 'vitest'
import { demoDeal } from './demo'
import { defaultSettings } from './settings'
import type { Loaded } from './storage'

/** Stands in for the browser's database, which can refuse a read or a write. */
const disk = vi.hoisted(() => ({
  deals: new Map<string, any>(),
  photos: new Map<string, any>(),
  settings: null as any,
  draft: null as any,
  hunt: null as any,
  refuse: new Set<string>(),
  /** No room for photos, though small records still fit. A save is all or nothing. */
  full: false,
}))
vi.mock('./storage', () => {
  const guarded = (name: string, work: (...args: any[]) => void) => async (...args: any[]) => {
    if (disk.refuse.has(name)) throw new Error(`${name} refused`)
    work(...args)
  }
  const put = ({ settings, draft, deals = [], photos = [], gone }: any) => {
    if (disk.full && photos.length > 0) throw new Error('no room')
    if (settings) disk.settings = settings
    if (draft !== undefined) disk.draft = draft
    for (const d of deals) disk.deals.set(d.id, d)
    for (const p of photos) disk.photos.set(p.id, p)
    for (const id of gone?.deals ?? []) disk.deals.delete(id)
    for (const id of gone?.photos ?? []) disk.photos.delete(id)
  }
  return {
    loadAll: async (): Promise<Loaded> => {
      if (disk.refuse.has('loadAll')) throw new Error('refused')
      return {
        settings: disk.settings ?? defaultSettings(),
        deals: [...disk.deals.values()],
        photos: [...disk.photos.values()],
        draft: disk.draft,
        unreadable: 0,
      }
    },
    save: guarded('save', put),
    saveHunt: guarded('saveHunt', (hunt) => (disk.hunt = hunt)),
    loadHunt: async () => disk.hunt,
    replaceAll: guarded('replaceAll', (saved) => {
      disk.deals.clear()
      disk.photos.clear()
      disk.settings = null
      disk.draft = null
      put(saved)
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
  disk.draft = null
  disk.refuse.clear()
  disk.full = false
})

describe('a save that fails', () => {
  test('is reported until everything on screen is really saved', async () => {
    const store = await open()
    store.addDeal(demoDeal(80_000, '2026-12-27'))
    await settled()

    disk.refuse.add('save')
    store.addPhotos('demo80', [jpeg])
    await settled()
    expect(store.getState().saving).toBe('failing')

    disk.refuse.clear()
    store.updateSettings((s) => ({ ...s, minMonthlyProfit: 250 }))
    await settled()
    expect(store.getState().saving).toBe('ok')
    expect(disk.photos.size).toBe(1)
  })

  test('because a photo does not fit does not hold back what I type after it', async () => {
    const store = await open()
    store.addDeal(demoDeal(80_000, '2026-12-27'))
    await settled()
    disk.full = true
    store.addPhotos('demo80', [jpeg, jpeg])
    await settled()
    store.updateDeal('demo80', (d) => ({ ...d, address: '12 New St' }))
    store.updateSettings((s) => ({ ...s, minMonthlyProfit: 250 }))
    store.addDeal(demoDeal(150_000, '2026-12-27'))
    await settled()
    expect(disk.deals.get('demo80').address).toBe('12 New St')
    expect(disk.settings.minMonthlyProfit).toBe(250)
    expect(disk.deals.size).toBe(2)
    expect(store.getState().saving).toBe('failing')

    // Removing the photos leaves nothing unsaved.
    for (const id of store.getState().deals.find((d) => d.id === 'demo80')!.photoIds) store.removePhoto('demo80', id)
    await settled()
    expect(store.getState().saving).toBe('ok')
  })

  test('leaves what was typed just before it to be saved with the next change', async () => {
    const store = await open()
    store.addDeal(demoDeal(80_000, '2026-12-27'))
    await settled()
    disk.refuse.add('save')
    store.updateDeal('demo80', (d) => ({ ...d, address: '12 New St' }))
    await settled()
    disk.refuse.clear()
    disk.full = true
    store.addPhotos('demo80', [jpeg])
    await settled()
    expect(disk.deals.get('demo80').address).toBe('12 New St')
    expect(store.getState().saving).toBe('failing')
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
    disk.refuse.add('save')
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

describe('a house being added', () => {
  test('is still there after a reload, with its photos', async () => {
    const store = await open()
    store.updateDraft({ address: '12 Test St' })
    store.updateDraft({ photos: [jpeg] })
    await settled()
    expect((await open()).getState().draft).toMatchObject({ address: '12 Test St', price: null, photos: [jpeg] })
  })

  test('is gone once it is added, or everything is deleted or replaced', async () => {
    const store = await open()
    for (const end of [store.clearDraft, store.eraseEverything, () => store.restore(store.savedData())]) {
      store.updateDraft({ address: '12 Test St' })
      await settled()
      end()
      await settled()
      expect(store.getState().draft).toBeNull()
      expect(disk.draft).toBeNull()
    }
  })
})

describe('the same app open twice', () => {
  test('a tab that can save again writes only what it changed', async () => {
    const store = await open()
    store.addDeal(demoDeal(80_000, '2026-12-27'))
    store.addDeal(demoDeal(150_000, '2026-12-27'))
    await settled()
    disk.refuse.add('save')
    store.updateDeal('demo80', (d) => ({ ...d, address: 'Changed here' }))
    await settled()
    disk.deals.set('demo150', { ...disk.deals.get('demo150'), address: 'Changed in the other tab' })
    disk.refuse.clear()
    store.updateSettings((s) => ({ ...s, minMonthlyProfit: 200 }))
    await settled()
    expect(store.getState().saving).toBe('ok')
    expect(disk.deals.get('demo80').address).toBe('Changed here')
    expect(disk.deals.get('demo150').address).toBe('Changed in the other tab')
    expect(store.getState().deals.find((d) => d.id === 'demo150')!.address).toBe('Changed in the other tab')
  })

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
    disk.refuse.add('save')
    store.updateDeal('demo80', (d) => ({ ...d, address: 'Only on screen' }))
    await settled()
    await store.refresh()
    expect(store.getState().deals[0]!.address).toBe('Only on screen')
  })
})

describe('the houses the finder found', () => {
  const hunt = { format: 'stoop-houses', version: 1, madeAt: '2026-12-28T11:00:00.000Z', sources: [], houses: [] }
  const answer = (body: unknown, ok = true) => vi.stubGlobal('fetch', async () => ({ ok, json: async () => body }))
  beforeEach(() => {
    disk.hunt = null
    return () => vi.unstubAllGlobals()
  })

  test('are read and kept for when there is no connection', async () => {
    const store = await open()
    answer(hunt)
    await store.findHouses()
    expect(store.getState()).toMatchObject({ hunting: 'ready', hunt })
    expect(disk.hunt).toEqual(hunt)
  })

  test('without a connection the last ones show, marked as such', async () => {
    disk.hunt = hunt
    const store = await open()
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline')
    })
    await store.findHouses()
    expect(store.getState()).toMatchObject({ hunting: 'failed', hunt })
  })

  test('a page that is not the file of houses is a failure, not an empty list', async () => {
    const store = await open()
    for (const [body, ok] of [[{ hello: 1 }, true], [hunt, false]] as const) {
      answer(body, ok)
      await store.findHouses()
      expect(store.getState()).toMatchObject({ hunting: 'failed', hunt: null })
    }
  })

  test('a file that cannot be kept is still shown', async () => {
    disk.refuse.add('saveHunt')
    const store = await open()
    answer(hunt)
    await store.findHouses()
    expect(store.getState()).toMatchObject({ hunting: 'ready', saving: 'ok' })
    disk.refuse.delete('saveHunt')
  })
})
