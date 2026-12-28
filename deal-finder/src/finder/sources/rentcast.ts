import type { Area } from '@/data/deal'
import { HttpError, type GetJson } from '../http'

/** Regular homes for sale. Needs a key: 50 requests a month are free, each further one costs $0.20. */
const LISTINGS = 'https://api.rentcast.io/v1/listings/sale'
const PAGE = 500
/** Reaches all of the City and the parts of the County around it with prices this app is for. */
const AROUND = { latitude: 39.335, longitude: -76.6, radius: 16 }
const TOP_PRICE = 250_000

export interface RentcastHouse {
  address: string
  zip: string
  area: Area
  lat: number
  lon: number
  price: number
  listedOn: string | null
  beds: number | null
  baths: number | null
  sqft: number | null
  yearBuilt: number | null
  attached: boolean | null
  listingType: string
}

interface Row {
  addressLine1?: string
  addressLine2?: string | null
  zipCode?: string
  county?: string
  latitude?: number
  longitude?: number
  propertyType?: string
  bedrooms?: number
  bathrooms?: number
  squareFootage?: number
  yearBuilt?: number
  price?: number | null
  listingType?: string
  listedDate?: string
}

export interface RentcastAnswer {
  houses: RentcastHouse[]
  /** False when it stopped at the request limit before the last page. */
  complete: boolean
}

export async function rentcastListings(
  get: GetJson,
  { key, newOnly, budget }: { key: string; newOnly: boolean; budget: number },
): Promise<RentcastAnswer> {
  const houses: RentcastHouse[] = []
  for (let asked = 0; asked < budget; asked++) {
    const page = await askPage(get, key, asked * PAGE, newOnly)
    houses.push(...page.flatMap(read))
    if (page.length < PAGE) return { houses, complete: true }
  }
  return { houses, complete: false }
}

async function askPage(get: GetJson, key: string, offset: number, newOnly: boolean): Promise<Row[]> {
  try {
    const page = await get(
      LISTINGS,
      {
        ...AROUND,
        status: 'Active',
        propertyType: 'Single Family|Townhouse|Multi-Family',
        price: `*:${TOP_PRICE}`,
        // Three days, so that a morning that was missed or late leaves no gap.
        ...(newOnly && { daysOld: '*:3' }),
        limit: PAGE,
        offset,
      },
      key ? { 'X-Api-Key': key } : {},
    )
    if (!Array.isArray(page)) throw new Error('The answer has no rows')
    return page as Row[]
  } catch (e) {
    // This is how it says that nothing was found.
    if (e instanceof HttpError && e.status === 404) return []
    throw e
  }
}

const known = (n: number | undefined | null): number | null => (typeof n === 'number' && n > 0 ? n : null)

function read(r: Row): RentcastHouse[] {
  const area = /^baltimore city$/i.test(r.county ?? '') ? 'baltimore_city' : /^baltimore( county)?$/i.test(r.county ?? '') ? 'baltimore_county' : null
  if (!area || !r.addressLine1 || !r.zipCode || !r.latitude || !r.longitude || !known(r.price)) return []
  return [
    {
      address: [r.addressLine1, r.addressLine2].filter(Boolean).join(' '),
      zip: r.zipCode,
      area,
      lat: r.latitude,
      lon: r.longitude,
      price: r.price!,
      listedOn: r.listedDate?.slice(0, 10) ?? null,
      beds: known(r.bedrooms),
      baths: known(r.bathrooms),
      sqft: known(r.squareFootage),
      yearBuilt: known(r.yearBuilt),
      attached: r.propertyType === 'Townhouse' ? true : r.propertyType === 'Single Family' ? false : null,
      listingType: r.listingType ?? '',
    },
  ]
}
