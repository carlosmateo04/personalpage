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

/** The newest page, or the saved one when the connection is missing, broken or too slow. */
async function openPage(event) {
  let saving
  const fresh = fetch(event.request).then((response) => {
    if (response.status >= 500) throw new Error(`The page answered ${response.status}`)
    // A page that could not be saved whole keeps the last whole one.
    saving = savePage(response.clone()).catch(() => {})
    return response
  })
  // A page that comes too late to be shown is still saved for next time.
  event.waitUntil(fresh.then(() => saving, () => {}))
  const saved = await caches.match('/')
  if (!saved) return fresh
  const tooSlow = new Promise((resolve) => setTimeout(resolve, SLOW_MS, saved))
  return Promise.race([fresh.catch(() => saved), tooSlow])
}

/** Saves a page together with every file it needs, and only then replaces the one saved before. */
async function savePage(response) {
  if (!response.ok) throw new Error(`The page answered ${response.status}`)
  const cache = await caches.open(CACHE)
  const needed = builtFiles(await response.clone().text(), location.origin)
  await saveFiles(cache, needed)
  for (const file of needed.filter((f) => f.endsWith('.css')))
    needed.push(...builtFiles(await (await cache.match(file)).text(), file))
  await saveFiles(cache, needed)
  await cache.put('/', response)
  // Files of older versions are never asked for again.
  for (const { url } of await cache.keys()) if (url.includes(BUILT) && !needed.includes(url)) await cache.delete(url)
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
