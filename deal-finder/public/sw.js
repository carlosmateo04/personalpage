// Opens the app without a connection. Pages come from the network first, so an update is never
// hidden behind an old copy. Built files have unique names, so the saved copy is always right.
const CACHE = 'app-v2'
const BUILT = '/_next/static/'
/** With a weak signal the saved app opens after this long. */
const SLOW_MS = 3000

self.addEventListener('install', (event) => {
  event.waitUntil(
    fetch('/')
      .then(savePage)
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin) return
  if (request.mode === 'navigate') {
    // An icon or another file opened by its own address is not the app, and must not replace the saved one.
    if (url.pathname === '/') event.respondWith(openPage(event))
  } else if (url.pathname.startsWith(BUILT)) {
    event.respondWith(caches.match(request).then((saved) => saved ?? fetch(request)))
  }
})

/**
 * The newest page once all its files are here too, or the saved one when that takes too long or fails.
 * A page that comes too late to be shown is still saved for next time.
 */
async function openPage(event) {
  const fresh = fetch(event.request)
  const whole = fresh.then(async (response) => {
    await savePage(response.clone())
    return response
  })
  event.waitUntil(whole.catch(() => {}))
  const saved = await caches.match('/')
  if (!saved) return fresh
  const tooSlow = new Promise((resolve) => setTimeout(resolve, SLOW_MS, saved))
  // A full phone must not keep an old version forever, so then the newest page is used without saving it.
  return Promise.race([whole.catch((e) => (e?.name === 'QuotaExceededError' ? fresh : saved)), tooSlow])
}

/** Saves a page together with every file it needs, and only then replaces the one saved before. */
async function savePage(response) {
  if (!response.ok) throw new Error(`The page answered ${response.status}`)
  const cache = await caches.open(CACHE)
  const text = await response.clone().text()
  const before = await cache.match('/')
  const needed = await saveFilesOf(cache, text)
  // The version saved before may still be opening, so its files stay until the next one.
  const keep = new Set([...needed, ...(before ? await filesOf(cache, await before.clone().text()) : [])])
  await cache.put('/', response)
  for (const { url } of await cache.keys()) if (url.includes(BUILT) && !keep.has(url)) await cache.delete(url)
}

async function saveFilesOf(cache, page) {
  await saveFiles(cache, builtFiles(page, location.origin))
  const files = await filesOf(cache, page)
  await saveFiles(cache, files)
  return files
}

/** Every built file a page needs, with those its saved stylesheets name. */
async function filesOf(cache, page) {
  const files = builtFiles(page, location.origin)
  for (const file of files.filter((f) => f.endsWith('.css')))
    files.push(...builtFiles((await (await cache.match(file))?.text()) ?? '', file))
  return files
}

async function saveFiles(cache, files) {
  const missing = []
  for (const file of new Set(files)) if (!(await cache.match(file))) missing.push(file)
  await cache.addAll(missing)
}

/** Full addresses of the built files named in a page, or in the url(...) of a stylesheet. */
function builtFiles(text, base) {
  const names = [...text.matchAll(/\/_next\/static\/[^"'\\\s?)]+|url\(["']?([^"')]+)/g)].map((m) => m[1] ?? m[0])
  return names.map((name) => new URL(name, base).href).filter((href) => href.startsWith(location.origin + BUILT))
}
