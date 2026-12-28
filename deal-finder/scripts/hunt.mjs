// Looks for houses once and writes public/houses.json, which the app reads. Run it every morning.
//   npm run hunt
// Regular listings need a free RentCast key in RENTCAST_API_KEY, or one the network adds by itself.
import { build } from 'esbuild'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const FILE = 'public/houses.json'
const program = join(tmpdir(), `hunt-${process.pid}.mjs`)
await build({
  stdin: {
    contents: `
      export { runHunt } from './src/finder/run'
      export { readHunt } from './src/finder/hunt'
      export { getJson } from './src/finder/http'`,
    loader: 'ts',
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: program,
  logLevel: 'warning',
})
const { runHunt, readHunt, getJson } = await import(pathToFileURL(program))

const before = await readFile(FILE, 'utf8').then(
  (text) => readHunt(JSON.parse(text)),
  (e) => {
    if (e.code === 'ENOENT') return null
    throw e
  },
)
const hunt = await runHunt({
  get: getJson,
  now: new Date().toISOString(),
  before,
  rentcast: { key: process.env.RENTCAST_API_KEY ?? '', cap: Number(process.env.RENTCAST_MONTHLY_CAP ?? 45) },
})
await mkdir('public', { recursive: true })
await writeFile(`${FILE}.new`, JSON.stringify(hunt))
await rename(`${FILE}.new`, FILE)

for (const s of hunt.sources) console.log(s.state.padEnd(7), s.id.padEnd(9), String(s.count).padStart(6), s.problem)
console.log(`${hunt.houses.length} houses, ${hunt.cityLots} empty City lots, RentCast requests this month: ${hunt.rentcast.requests} of ${hunt.rentcast.cap}`)
console.log('Values tested on real sales:', JSON.stringify(hunt.accuracy))
if (hunt.sources.some((s) => s.state === 'failed')) process.exitCode = 1
