import { describe, expect, test } from 'vitest'
import { makeBackup, parseBackup, type Saved } from './backup'
import { setFigure } from './deal'
import { demoDeal } from './demo'
import { defaultSettings } from './settings'

const today = '2026-12-27'
const saved: Saved = {
  settings: { ...defaultSettings(), setupDone: true, minMonthlyProfit: 175 },
  deals: [setFigure(demoDeal(80_000, today), 'renovation', 51_000, 'signed_bid', today)],
  photos: [{ id: 'p1', dealId: 'demo80', dataUrl: 'data:image/jpeg;base64,AAAA' }],
}
const roundTrip = (change: (raw: any) => void) => {
  const raw = JSON.parse(makeBackup(saved, today))
  change(raw)
  return parseBackup(JSON.stringify(raw))
}

describe('backup', () => {
  test('restores exactly what was saved', () => {
    expect(parseBackup(makeBackup(saved, today))).toEqual({ ok: true, saved })
  })

  test.each([
    ['text that is not JSON', 'hello'],
    ['JSON from something else', '{"name":"other"}'],
    ['a list', '[]'],
    ['nothing', ''],
  ])('refuses %s', (_name, text) => {
    expect(parseBackup(text).ok).toBe(false)
  })

  test('refuses a backup made by a newer version instead of guessing', () => {
    expect(roundTrip((raw) => (raw.version = 99))).toEqual({ ok: false, reason: 'newer_version' })
  })

  test('refuses a deal whose figures are not numbers', () => {
    expect(roundTrip((raw) => (raw.deals[0].figures.price.value = 'lots'))).toEqual({ ok: false, reason: 'damaged' })
    expect(roundTrip((raw) => (raw.deals[0].figures.price.source = 'trust me'))).toEqual({ ok: false, reason: 'damaged' })
  })

  test('refuses limits that are not numbers', () => {
    expect(roundTrip((raw) => (raw.settings.limits.totalFromMe = null))).toEqual({ ok: false, reason: 'damaged' })
  })

  test('refuses photos that are not images', () => {
    expect(roundTrip((raw) => (raw.photos[0].dataUrl = 'javascript:alert(1)'))).toEqual({ ok: false, reason: 'damaged' })
  })

  test('keeps a figure missing when an older backup does not have it', () => {
    const r = roundTrip((raw) => delete raw.deals[0].figures.otherMonthly)
    expect(r.ok && r.saved.deals[0]!.figures.otherMonthly.value).toBeNull()
  })

  test('drops a link that is not a web address', () => {
    const r = roundTrip((raw) => (raw.deals[0].link = 'javascript:alert(1)'))
    expect(r.ok && r.saved.deals[0]!.link).toBe('')
  })
})
