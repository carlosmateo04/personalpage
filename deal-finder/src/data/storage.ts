import { forgetLostPhotos, readDeal, readPhoto, readSettings, type Photo, type Saved } from './backup'
import type { Hunt } from '@/finder/hunt'
import type { Area, Deal } from './deal'
import { defaultSettings, type Settings } from './settings'

/** Everything lives in this browser's IndexedDB until the app gets its shared database in a later phase. */
const DB_NAME = 'deal-finder'
const STORES = ['settings', 'deals', 'photos'] as const
type StoreName = (typeof STORES)[number]

let connection: Promise<IDBDatabase> | null = null
/** Browsers may close the database behind a page left in the background. The next use opens it again. */
const forget = () => {
  connection = null
}

function open(): Promise<IDBDatabase> {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      for (const name of STORES) request.result.createObjectStore(name, name === 'settings' ? {} : { keyPath: 'id' })
    }
    request.onsuccess = () => {
      const db = request.result
      db.onclose = forget
      db.onversionchange = () => {
        db.close()
        forget()
      }
      resolve(db)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('blocked by another tab'))
  })
  connection.catch(forget)
  return connection
}

async function begin(stores: readonly StoreName[], mode: IDBTransactionMode): Promise<IDBTransaction> {
  try {
    return (await open()).transaction(stores, mode)
  } catch {
    forget()
    return (await open()).transaction(stores, mode)
  }
}

async function write(change: (tx: IDBTransaction) => void, stores: readonly StoreName[] = STORES): Promise<void> {
  const tx = await begin(stores, 'readwrite')
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
    change(tx)
  })
}

async function read<T>(name: StoreName, ask: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = await begin([name], 'readonly')
  return new Promise((resolve, reject) => {
    const request = ask(tx.objectStore(name))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** A house that is being typed in and not added yet. */
export interface Draft {
  address: string
  area: Area
  price: number | null
  link: string
  photos: string[]
}

export interface Loaded extends Saved {
  draft: Draft | null
  /** Records that could not be read. They stay in storage and are reported, not dropped in silence. */
  unreadable: number
}

export async function loadAll(): Promise<Loaded> {
  const [settings, draft, deals, photos] = await Promise.all([
    read<unknown>('settings', (s) => s.get('me')),
    read<Draft | undefined>('settings', (s) => s.get('draft')),
    read<unknown[]>('deals', (s) => s.getAll()),
    read<unknown[]>('photos', (s) => s.getAll()),
  ])
  let unreadable = 0
  const readEach = <T>(rows: unknown[], read: (row: unknown) => T): T[] =>
    rows.flatMap((row) => {
      try {
        return [read(row)]
      } catch {
        unreadable++
        return []
      }
    })
  const readable = readEach(photos, readPhoto)
  return {
    settings: readEach(settings === undefined ? [] : [settings], readSettings)[0] ?? defaultSettings(),
    draft: draft ?? null,
    deals: forgetLostPhotos(readEach(deals, readDeal), readable),
    photos: readable,
    // Counted while reading the three lists above.
    unreadable,
  }
}

/** The last list of houses that arrived. It can be fetched again, so losing it loses nothing of mine. */
export const loadHunt = () => read<Hunt | undefined>('settings', (s) => s.get('houses'))
export const saveHunt = (hunt: Hunt) => write((tx) => tx.objectStore('settings').put(hunt, 'houses'), ['settings'])

/** What one save writes. A key that is absent stays as it is on this device. */
export interface Changes {
  settings?: Settings
  deals?: Deal[]
  photos?: Photo[]
  /** `null` means no house is being added. */
  draft?: Draft | null
  gone?: { deals: string[]; photos: string[] }
}

const put = (tx: IDBTransaction, { settings, deals = [], photos = [], draft, gone }: Changes) => {
  if (settings) tx.objectStore('settings').put(settings, 'me')
  if (draft === null) tx.objectStore('settings').delete('draft')
  else if (draft) tx.objectStore('settings').put(draft, 'draft')
  for (const d of deals) tx.objectStore('deals').put(d)
  for (const p of photos) tx.objectStore('photos').put(p)
  for (const id of gone?.deals ?? []) tx.objectStore('deals').delete(id)
  for (const id of gone?.photos ?? []) tx.objectStore('photos').delete(id)
}

/** Saves all of it or none of it. Records that could not be read stay where they are. */
export const save = (changes: Changes) => write((tx) => put(tx, changes))

export const replaceAll = (saved: Changes) =>
  write((tx) => {
    for (const name of STORES) tx.objectStore(name).clear()
    put(tx, saved)
  })
