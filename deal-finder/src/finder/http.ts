export class HttpError extends Error {
  constructor(
    readonly status: number,
    host: string,
  ) {
    super(`${host} answered ${status}`)
  }
}

/** The address, its search values and any headers. Tests hand in their own. */
export type GetJson = (url: string, params?: Record<string, string | number>, headers?: Record<string, string>) => Promise<unknown>

const TRIES = 4
const TIMEOUT_MS = 100_000

/** Asks once, and again only when the connection or the server failed, not when the server said no. */
export const getJson: GetJson = async (url, params = {}, headers = {}) => {
  const full = new URL(url)
  for (const [key, value] of Object.entries(params)) full.searchParams.set(key, String(value))
  for (let tried = 1; ; tried++) {
    try {
      const response = await fetch(full, {
        headers: { 'User-Agent': 'deal-finder/0.2', Accept: 'application/json', ...headers },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (!response.ok) throw new HttpError(response.status, full.host)
      return await response.json()
    } catch (e) {
      if (tried === TRIES || (e instanceof HttpError && e.status < 500)) throw e
      await new Promise((resolve) => setTimeout(resolve, tried * 2_000))
    }
  }
}

/** All rows of an ArcGIS layer. These servers report their own errors inside a normal answer. */
export async function arcgisRows(get: GetJson, layer: string, where = '1=1', withPlace = true): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = []
  for (;;) {
    const page = (await get(`${layer}/query`, {
      where,
      outFields: '*',
      returnGeometry: String(withPlace),
      outSR: 4326,
      f: 'json',
      orderByFields: 'OBJECTID',
      resultOffset: rows.length,
      resultRecordCount: 2_000,
    })) as {
      error?: { message?: string }
      features?: { attributes: Record<string, unknown>; geometry?: { x: number; y: number } }[]
      exceededTransferLimit?: boolean
    }
    if (page.error || !page.features) throw new Error(page.error?.message ?? 'The answer has no rows')
    for (const f of page.features) rows.push({ ...f.attributes, ...(f.geometry && { lon: f.geometry.x, lat: f.geometry.y }) })
    if (page.features.length === 0 || !page.exceededTransferLimit) return rows
  }
}
