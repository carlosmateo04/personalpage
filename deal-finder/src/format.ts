const dollars = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const upToThree = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 })

export function money(n: number): string {
  const whole = Math.round(n)
  return whole < 0 ? `−$${dollars.format(-whole)}` : `$${dollars.format(Math.abs(whole))}`
}

export function percent(fraction: number): string {
  return `${upToThree.format(fraction * 100)}%`
}

export function number(n: number): string {
  return upToThree.format(n)
}

export function day(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function todayIso(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

/** Reads a typed amount. Anything that is not a plain, non-negative number is missing. */
export function parseNumber(text: string): number | null {
  const cleaned = text.replace(/[$,%\s]/g, '')
  if (!/^(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null
  return Number(cleaned)
}

export function toFraction(percentValue: number | null): number | null {
  return percentValue === null ? null : Number((percentValue / 100).toFixed(8))
}

/** Returns a safe web address, or an empty string. */
export function webLink(text: string): string {
  const trimmed = text.trim()
  if (!trimmed || /\s/.test(trimmed)) return ''
  const candidate = /^[a-z][a-z\d+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const url = new URL(candidate)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.') ? url.href : ''
  } catch {
    return ''
  }
}
