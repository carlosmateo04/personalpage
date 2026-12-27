import { forgetLostPhotos, readDeal, readPhoto, readSettings, type Photo, type Saved } from './backup'
import type { Deal } from './deal'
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

async function readAll(name: StoreName): Promise<unknown[]> {
  const tx = await begin([name], 'readonly')
  return new Promise((resolve, reject) => {
    const request = tx.objectStore(name).getAll()
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export interface Loaded extends Saved {
  /** Records that could not be read. They stay in storage and are reported, not dropped in silence. */
  unreadable: number
}

export async function loadAll(): Promise<Loaded> {
  const [settings, deals, photos] = await Promise.all(STORES.map(readAll))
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
  const readable = readEach(photos ?? [], readPhoto)
  return {
    settings: readEach(settings ?? [], readSettings)[0] ?? defaultSettings(),
    deals: forgetLostPhotos(readEach(deals ?? [], readDeal), readable),
    photos: readable,
    // Counted while reading the three lists above.
    unreadable,
  }
}

export const saveSettings = (s: Settings) => write((tx) => tx.objectStore('settings').put(s, 'me'), ['settings'])
export const saveDeal = (d: Deal) => write((tx) => tx.objectStore('deals').put(d), ['deals'])
export const savePhotos = (photos: Photo[], deal: Deal) =>
  write((tx) => {
    for (const p of photos) tx.objectStore('photos').put(p)
    tx.objectStore('deals').put(deal)
  }, ['photos', 'deals'])
export const deletePhoto = (photoId: string, deal: Deal) =>
  write((tx) => {
    tx.objectStore('photos').delete(photoId)
    tx.objectStore('deals').put(deal)
  }, ['photos', 'deals'])
export const deleteDeal = (d: Deal) =>
  write((tx) => {
    tx.objectStore('deals').delete(d.id)
    for (const id of d.photoIds) tx.objectStore('photos').delete(id)
  }, ['deals', 'photos'])

function putAll(tx: IDBTransaction, saved: Saved) {
  tx.objectStore('settings').put(saved.settings, 'me')
  for (const d of saved.deals) tx.objectStore('deals').put(d)
  for (const p of saved.photos) tx.objectStore('photos').put(p)
}
/** Saves everything and finishes removals. Records that could not be read stay where they are. */
export const saveAll = (saved: Saved, gone: { deals: Iterable<string>; photos: Iterable<string> }) =>
  write((tx) => {
    for (const id of gone.deals) tx.objectStore('deals').delete(id)
    for (const id of gone.photos) tx.objectStore('photos').delete(id)
    putAll(tx, saved)
  })
export const replaceAll = (saved: Saved | null) =>
  write((tx) => {
    for (const name of STORES) tx.objectStore(name).clear()
    if (saved) putAll(tx, saved)
  })
