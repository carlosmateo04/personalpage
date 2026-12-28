import type { ValueEstimate } from '@/engine'
import type { Area } from '@/data/deal'

/** Where houses for sale come from. */
export type ListingSourceId = 'city' | 'rentcast'
/** What houses are checked against. */
export type EvidenceId = 'sales' | 'records' | 'vacant' | 'rehabs' | 'rents'
export type SourceId = ListingSourceId | EvidenceId

/** `asking` can be bargained. `city_set` is what the City charges a developer for one of its own vacant houses. */
export type PriceKind = 'asking' | 'city_set'

export interface FoundHouse {
  id: string
  source: ListingSourceId
  /** Block and lot, when the State or City knows it. */
  parcel: string | null
  address: string
  area: Area
  zip: string
  neighborhood: string
  lat: number
  lon: number
  /** `null` when the seller gives none. */
  price: number | null
  priceKind: PriceKind
  priceSince: string
  /** Earlier prices, oldest first, with the day each one was first seen. */
  priceBefore: { price: number; since: string }[]
  firstSeen: string
  listedOn: string | null
  beds: number | null
  baths: number | null
  sqft: number | null
  /** `block` is the middle size of the houses on the same block, used when nobody recorded this one. */
  sqftFrom: 'listing' | 'record' | 'block' | null
  yearBuilt: number | null
  attached: boolean | null
  assessed: number | null
  lastSale: { price: number; date: string } | null
  /** Since when the City has an open vacant building notice on it. */
  vacantSince: string | null
  /** Foreclosure, short sale and the like, when the listing says so. */
  listingType: string
  value: ValueEstimate | null
}

export interface SourceReport {
  id: SourceId
  /** `off` means nobody has connected it yet. */
  state: 'ok' | 'failed' | 'off'
  /** When it last answered, also when it fails now. */
  lastGood: string | null
  count: number
  problem: string
}

/** How far the value method was off on renovated houses that really sold lately. */
export interface Accuracy {
  tested: number
  typicalMiss: number
  within20: number
  /** Share that sold for at least the low figure. */
  lowHeld: number
}

export interface Hunt {
  format: 'stoop-houses'
  version: 1
  madeAt: string
  sources: SourceReport[]
  accuracy: Partial<Record<Area, Accuracy>>
  /** HUD fair market rents by ZIP code, for 0 to 4 bedrooms. */
  rents: Record<string, number[]>
  /** City properties on its for-sale list that have no building. */
  cityLots: number
  rentcast: { month: string; requests: number; cap: number; lastFull: string | null }
  houses: FoundHouse[]
}

export class NotHouses extends Error {}

/** The file is written by our own script, so this only makes sure it is that file and a version this app knows. */
export function readHunt(raw: unknown): Hunt {
  const h = raw as Hunt | null
  if (typeof h !== 'object' || h?.format !== 'stoop-houses' || h.version !== 1 || !Array.isArray(h.houses) || !Array.isArray(h.sources))
    throw new NotHouses()
  return h
}
