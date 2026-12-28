import { webLink } from '@/format'
import { CHECKS } from './checks'
import { AREAS, FIGURES, SOURCES, STEPS, newDeal, type Deal, type FigureKey } from './deal'
import { TURNED_DOWN, WORK, defaultSettings, type Settings } from './settings'

export interface Photo {
  id: string
  dealId: string
  dataUrl: string
}

export interface Saved {
  settings: Settings
  deals: Deal[]
  photos: Photo[]
}

const FORMAT = 'deal-finder-backup'
const VERSION = 1

export type ParsedBackup = { ok: true; saved: Saved } | { ok: false; reason: 'not_a_backup' | 'newer_version' | 'damaged' }

export function makeBackup(saved: Saved, today: string): string {
  return JSON.stringify({ format: FORMAT, version: VERSION, savedOn: today, ...saved })
}

export function parseBackup(text: string): ParsedBackup {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'not_a_backup' }
  }
  if (!isRecord(raw) || raw.format !== FORMAT) return { ok: false, reason: 'not_a_backup' }
  if (typeof raw.version !== 'number' || raw.version > VERSION) return { ok: false, reason: 'newer_version' }
  try {
    const photos = list(raw.photos).map(readPhoto)
    const deals = forgetLostPhotos(list(raw.deals).map(readDeal), photos)
    return { ok: true, saved: { settings: readSettings(raw.settings), deals, photos } }
  } catch {
    return { ok: false, reason: 'damaged' }
  }
}

/** A house needs real photos for a Go, so a photo that was never saved must not leave its name behind. */
export function forgetLostPhotos(deals: Deal[], photos: Photo[]): Deal[] {
  const saved = new Set(photos.map((p) => p.id))
  return deals.map((d) => ({ ...d, photoIds: d.photoIds.filter((id) => saved.has(id)) }))
}

// --- Readers. Each throws when a value is not what it should be. ------------------

type Raw = Record<string, unknown>

class Damaged extends Error {}

function isRecord(v: unknown): v is Raw {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
function record(v: unknown): Raw {
  if (!isRecord(v)) throw new Damaged()
  return v
}
function list(v: unknown): unknown[] {
  if (!Array.isArray(v)) throw new Damaged()
  return v
}
function text(v: unknown): string {
  if (typeof v !== 'string') throw new Damaged()
  return v
}
function flag(v: unknown): boolean {
  if (typeof v !== 'boolean') throw new Damaged()
  return v
}
function amount(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new Damaged()
  return v
}
function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T {
  if (!allowed.includes(v as T)) throw new Damaged()
  return v as T
}
function date(v: unknown): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Damaged()
  return v
}
function id(v: unknown): string {
  if (typeof v !== 'string' || !/^[a-z0-9]{1,40}$/.test(v)) throw new Damaged()
  return v
}

export function readSettings(v: unknown): Settings {
  const s = record(v)
  const limits = record(s.limits)
  const defaults: Settings['defaults'] = {}
  for (const [key, value] of Object.entries(record(s.defaults)))
    defaults[oneOf<FigureKey>(key, FIGURES)] = amount(value)
  const { wishes, hidden } = defaultSettings()
  // An older version did not ask what to look for, so its questions come up again with my limits filled in.
  const asked = 'wishes' in s
  if (asked) {
    const w = record(s.wishes)
    const costs = record(w.workCosts)
    wishes.areas = list(w.areas).map((a) => oneOf(a, AREAS))
    wishes.mostWork = oneOf(w.mostWork, WORK)
    wishes.topPrice = amount(w.topPrice)
    wishes.minBeds = amount(w.minBeds)
    for (const work of WORK) wishes.workCosts[work] = amount(costs[work])
  }
  for (const [house, raw] of Object.entries('hidden' in s ? record(s.hidden) : {})) {
    const h = record(raw)
    hidden[id(house)] = { reason: oneOf(h.reason, TURNED_DOWN), price: h.price === null ? null : amount(h.price), date: date(h.date) }
  }
  return {
    wishes,
    hidden,
    setupDone: flag(s.setupDone) && asked,
    theme: oneOf(s.theme, ['system', 'light', 'dark']),
    limits: {
      monthlyFromMe: amount(limits.monthlyFromMe),
      totalFromMe: amount(limits.totalFromMe),
      stressReserve: amount(limits.stressReserve),
      lowestOfferPct: amount(limits.lowestOfferPct),
    },
    minMonthlyProfit: amount(s.minMonthlyProfit),
    defaults,
  }
}

export function readDeal(v: unknown): Deal {
  const d = record(v)
  const createdOn = date(d.createdOn)
  // An empty deal supplies anything an older version did not store yet, as missing.
  const empty = newDeal(
    { id: id(d.id), address: text(d.address), area: oneOf(d.area, AREAS), link: webLink(text(d.link)) },
    { ...defaultSettings(), defaults: {} },
    createdOn,
  )

  const figures = { ...empty.figures }
  const rawFigures = record(d.figures)
  for (const key of FIGURES) {
    if (!(key in rawFigures)) continue
    const f = record(rawFigures[key])
    figures[key] = {
      value: f.value === null ? null : amount(f.value),
      source: oneOf(f.source, Object.keys(SOURCES) as (keyof typeof SOURCES)[]),
      date: date(f.date),
    }
  }

  const askingPrice =
    'askingPrice' in d
      ? d.askingPrice === null
        ? null
        : amount(d.askingPrice)
      : figures.price.source === 'asking'
        ? figures.price.value
        : null

  const checks = { ...empty.checks }
  const rawChecks = record(d.checks)
  for (const c of CHECKS) {
    if (!(c.id in rawChecks)) continue
    const r = record(rawChecks[c.id])
    checks[c.id] = {
      status: oneOf(r.status, ['not_checked', 'clear', 'problem', 'needs_person']),
      note: text(r.note),
      date: date(r.date),
    }
  }

  const rawLoans = record(d.loans)
  const terms = (key: string) => {
    const l = record(rawLoans[key])
    return {
      lender: text(l.lender),
      status: oneOf(l.status, ['published', 'quoted', 'unverified'] as const),
      date: date(l.date),
    }
  }

  const decision = d.decision === null ? null : record(d.decision)
  return {
    ...empty,
    foundId: d.foundId ? id(d.foundId) : '',
    isDemo: flag(d.isDemo),
    photoIds: list(d.photoIds).map(id),
    askingPrice,
    figures,
    checks,
    arvBasis: oneOf(d.arvBasis, ['low', 'middle']),
    rentBasis: oneOf(d.rentBasis, ['low', 'middle']),
    secondKind: oneOf(d.secondKind, ['none', 'gap', 'seller', 'private', 'equity_line', 'business_credit']),
    secondHoldsReserve: flag(d.secondHoldsReserve),
    lenderPermission: oneOf(d.lenderPermission, ['yes', 'no', 'not_confirmed']),
    loans: { first: terms('first'), second: terms('second'), refinance: terms('refinance') },
    reviewed: list(d.reviewed).map((s) => oneOf(s, STEPS)),
    decision: decision && {
      choice: oneOf(decision.choice, ['pursue', 'walk_away']),
      verdict: text(decision.verdict),
      date: date(decision.date),
    },
  }
}

export function readPhoto(v: unknown): Photo {
  const p = record(v)
  const dataUrl = text(p.dataUrl)
  if (!/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]*$/.test(dataUrl)) throw new Damaged()
  return { id: id(p.id), dealId: id(p.dealId), dataUrl }
}
