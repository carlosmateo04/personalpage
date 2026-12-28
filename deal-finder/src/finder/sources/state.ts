import { isRenovatedSale, type RenovatedSale } from '@/engine'
import type { Area } from '@/data/deal'
import type { GetJson } from '../http'
import { parcelKey } from './city'

/** Maryland's property records, open data. Free, no account, new each month. */
const RECORDS = 'https://opendata.maryland.gov/resource/ed4q-f8tm.json'

/** Short names for the State's columns. */
const COLUMNS = {
  j: 'jurisdiction_code_mdp_field_jurscode',
  id: 'account_id_mdp_field_acctid',
  addr: 'mdp_street_address_mdp_field_address',
  zip: 'mdp_street_address_zip_code_mdp_field_zipcode',
  lon: 'mdp_longitude_mdp_field_digxcord_converted_to_wgs84',
  lat: 'mdp_latitude_mdp_field_digycord_converted_to_wgs84',
  lu: 'land_use_code_mdp_field_lu_desclu_sdat_field_50',
  block: 'block_mdp_field_block_sdat_field_40',
  lot: 'lot_mdp_field_lot_sdat_field_41',
  year: 'c_a_m_a_system_data_year_built_yyyy_mdp_field_yearblt_sdat_field_235',
  sqft: 'c_a_m_a_system_data_structure_area_sq_ft_mdp_field_sqftstrc_sdat_field_241',
  type: 'additional_c_a_m_a_data_dwelling_type_mdp_field_strubldg_sdat_field_265',
  style: 'additional_c_a_m_a_data_building_style_code_and_description_mdp_field_strustyl_descstyl_sdat_field_264',
  assessed: 'current_assessment_year_total_assessment_sdat_field_172',
  h1: 'sales_segment_1_how_conveyed_ind_mdp_field_convey1_sdat_field_87',
  d1: 'sales_segment_1_transfer_date_yyyy_mm_dd_mdp_field_tradate_sdat_field_89',
  p1: 'sales_segment_1_consideration_mdp_field_considr1_sdat_field_90',
  d2: 'sales_segment_2_transfer_date_yyyy_mm_dd_sdat_field_109',
  p2: 'sales_segment_2_consideration_sdat_field_110',
} as const
type Row = Partial<Record<keyof typeof COLUMNS, string>>

const SELECT = Object.entries(COLUMNS)
  .map(([short, name]) => `${name} as ${short}`)
  .join(',')
const HERE = `${COLUMNS.j} in('BACI','BACO')`

async function rowsWhere(get: GetJson, where: string): Promise<Row[]> {
  const PAGE = 20_000
  const rows: Row[] = []
  for (;;) {
    const page = await get(RECORDS, { $select: SELECT, $where: where, $order: COLUMNS.id, $limit: PAGE, $offset: rows.length })
    if (!Array.isArray(page)) throw new Error('The answer has no rows')
    rows.push(...(page as Row[]))
    if (page.length < PAGE) return rows
  }
}

/** The State writes zero, or 0000.00.00, for "not filled in". */
const amount = (text: string | undefined): number | null => (Number(text) > 0 ? Number(text) : null)
const day = (text: string | undefined): string | null => {
  const [y, m, d] = (text ?? '').split('.')
  return y && Number(y) > 1900 && m && d ? `${y}-${m === '00' ? '01' : m}-${d === '00' ? '01' : d}` : null
}
const sale = (price: string | undefined, date: string | undefined) => {
  const [p, d] = [amount(price), day(date)]
  return p && d ? { price: p, date: d } : null
}

export interface StateRecord {
  id: string
  parcel: string
  block: string
  address: string
  zip: string
  area: Area
  lat: number | null
  lon: number | null
  /** A home for one family or a few, not a shop, an apartment building or a condominium. */
  isHome: boolean
  attached: boolean
  sqft: number | null
  yearBuilt: number | null
  assessed: number | null
  lastSale: { price: number; date: string } | null
  saleBefore: { price: number; date: string } | null
}

function read(r: Row): StateRecord {
  const area = r.j === 'BACI' ? 'baltimore_city' : 'baltimore_county'
  const kind = `${r.type ?? ''} ${r.style ?? ''}`
  // The City's rental houses without a recorded style are nearly all rowhouses.
  const plainRental = area === 'baltimore_city' && !r.style && kind.includes('Rental Dwelling')
  return {
    id: r.id ?? '',
    parcel: parcelKey(r.block, r.lot),
    block: parcelKey(r.block, '').slice(0, -1),
    address: r.addr ?? '',
    zip: (r.zip ?? '').slice(0, 5),
    area,
    lat: Number(r.lat) || null,
    lon: Number(r.lon) || null,
    isHome: /^(Residential|Exempt) \(/.test(r.lu ?? ''),
    attached: plainRental || /Center|End Unit| TH /.test(kind),
    sqft: amount(r.sqft),
    yearBuilt: amount(r.year),
    assessed: amount(r.assessed),
    lastSale: sale(r.p1, r.d1),
    saleBefore: sale(r.p2, r.d2),
  }
}

export type RenovatedHome = RenovatedSale & { area: Area }

const LOOK_BACK_MONTHS = 28

/** Houses that sold on the open market after a renovation. `sales` counts every sale that was looked at. */
export async function renovatedSales(
  get: GetJson,
  /** Days of City permits to rehab a vacant building, by parcel. */
  rehabs: Map<string, string[]> | Promise<Map<string, string[]>>,
  today: string,
): Promise<{ sales: number; renovated: RenovatedHome[] }> {
  const from = new Date(Date.parse(today) - LOOK_BACK_MONTHS * 30.4 * 86_400_000).toISOString().slice(0, 10).replaceAll('-', '.')
  const rows = await rowsWhere(
    get,
    `${HERE} AND ${COLUMNS.d1}>='${from}' AND starts_with(${COLUMNS.h1},'Private arms-length transfer, Improved')`,
  )
  const permits = await rehabs
  const renovated = rows.map(read).flatMap((r): RenovatedHome[] => {
    const { id, address, area, attached, lat, lon, sqft, lastSale } = r
    if (!r.isHome || !lat || !lon || !sqft || !lastSale) return []
    if (sqft < 500 || sqft > 4_000 || lastSale.price < 20_000 || lastSale.price > 1_500_000) return []
    const cityPermits = area === 'baltimore_city' ? (permits.get(r.parcel) ?? []) : []
    if (!isRenovatedSale({ ...lastSale, before: r.saleBefore, permits: cityPermits })) return []
    return [{ id, address, area, attached, lat, lon, sqft, ...lastSale }]
  })
  return { sales: rows.length, renovated }
}

const BATCH = 80
const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`

/** Records for a list of street addresses, or for whole blocks of the City. */
export async function recordsAt(get: GetJson, at: { addresses?: string[]; cityBlocks?: string[] }): Promise<StateRecord[]> {
  const batches = (list: string[] = []) =>
    Array.from({ length: Math.ceil(list.length / BATCH) }, (_, i) => list.slice(i * BATCH, (i + 1) * BATCH).map(quoted).join(','))
  const wheres = [
    ...batches(at.addresses).map((list) => `${HERE} AND ${COLUMNS.addr} in(${list})`),
    // The State pads block numbers with zeros to four places.
    ...batches(at.cityBlocks?.map((b) => b.padStart(4, '0'))).map((list) => `${COLUMNS.j}='BACI' AND ${COLUMNS.block} in(${list})`),
  ]
  return (await Promise.all(wheres.map((where) => rowsWhere(get, where)))).flat().map(read)
}
