import { tidyAddress } from '../address'
import { arcgisRows, type GetJson } from '../http'

/** Baltimore's housing department, open data. Free, no account. */
const LAYERS = 'https://baltegis.baltimorecity.gov/mapping/rest/services/Housing/DHCD_Open_Baltimore_Datasets/FeatureServer'
const VACANT_NOTICES = `${LAYERS}/1`
const REHABS = `${LAYERS}/2`
const FOR_SALE = `${LAYERS}/7`

/**
 * What a developer pays for a vacant City house in one of these market areas, from the City's Fixed Pricing
 * Program sheet of March 2024. The program came back in November 2025. Elsewhere the City sets each price.
 */
export const CITY_SET_PRICE = 3_000
const SET_PRICE_AREAS = new Set(['E', 'F', 'G', 'H', 'I', 'J'])

/** The City writes a parcel as block 0279, lot 087. The State writes the same one with other zeros in front. */
export function parcelKey(block: unknown, lot: unknown): string {
  const plain = (part: unknown) => String(part ?? '').trim().replace(/^0+/, '').toUpperCase()
  return `${plain(block)}/${plain(lot)}`
}

export const isoDay = (ms: unknown): string | null => (typeof ms === 'number' ? new Date(ms).toISOString().slice(0, 10) : null)

export interface CityHouse {
  parcel: string
  address: string
  neighborhood: string
  lat: number
  lon: number
  price: number | null
}

/** The City's list of its own properties for sale. Most are empty lots, which the list does not say. */
export async function cityHouses(get: GetJson): Promise<CityHouse[]> {
  const rows = await arcgisRows(get, FOR_SALE)
  return rows
    .filter((r) => r.Status === 'Available' && typeof r.lat === 'number' && typeof r.lon === 'number')
    .map((r) => ({
      parcel: parcelKey(r.Block, r.Lot),
      address: tidyAddress(String(r.Address ?? '')),
      neighborhood: String(r.Neighborhood ?? '').trim(),
      lat: r.lat as number,
      lon: r.lon as number,
      price: SET_PRICE_AREAS.has(String(r.HousingMarketTypology2017).trim()) ? CITY_SET_PRICE : null,
    }))
}

/** Parcels with an open vacant building notice, and since when. */
export async function vacantNotices(get: GetJson): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  for (const r of await arcgisRows(get, VACANT_NOTICES, '1=1', false)) {
    const [block, lot] = String(r.BLOCKLOT ?? '').trim().split(/\s+/)
    const since = isoDay(r.DateNotice)
    if (block && lot && since) found.set(parcelKey(block, lot), since)
  }
  return found
}

/** Days on which the City gave a permit to rehab a vacant building, by parcel. */
export async function rehabPermits(get: GetJson): Promise<Map<string, string[]>> {
  const found = new Map<string, string[]>()
  for (const r of await arcgisRows(get, REHABS, '1=1', false)) {
    const day = isoDay(r.DateIssue)
    if (!day) continue
    const parcel = parcelKey(r.Block, r.Lot)
    found.set(parcel, [...(found.get(parcel) ?? []), day])
  }
  return found
}
