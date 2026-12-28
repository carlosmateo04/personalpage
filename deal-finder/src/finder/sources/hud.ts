import { arcgisRows, type GetJson } from '../http'

/** HUD's fair market rents by ZIP code, the base for housing vouchers. Free, no account, new each October. */
const RENTS =
  'https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/HUD_PDR_Small_Area_Fair_Market_Rents/FeatureServer/1'

export async function hudRents(get: GetJson): Promise<Record<string, number[]>> {
  const found: Record<string, number[]> = {}
  for (const r of await arcgisRows(get, RENTS, "FMR_NAME LIKE '%Baltimore%'", false)) {
    const rents = [0, 1, 2, 3, 4].map((beds) => Number(r[`SAFMR_${beds}BR`]))
    if (/^\d{5}$/.test(String(r.ID)) && rents.every((rent) => rent > 0)) found[String(r.ID)] = rents
  }
  return found
}
