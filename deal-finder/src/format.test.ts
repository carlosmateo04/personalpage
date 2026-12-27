import { describe, expect, test } from 'vitest'
import { day, money, parseNumber, percent, toFraction, webLink } from './format'

describe('printing', () => {
  test('money is whole dollars, with a real minus sign', () => {
    expect(money(154_726.61)).toBe('$154,727')
    expect(money(-75_504.36)).toBe('−$75,504')
    expect(money(-0.2)).toBe('$0')
  })
  test('percentages keep only the decimals they need', () => {
    expect(percent(0.75)).toBe('75%')
    expect(percent(0.07125)).toBe('7.125%')
    expect(percent(0.1 + 0.2)).toBe('30%')
  })
  test('dates are read as local days, not shifted by time zone', () => {
    expect(day('2026-12-01')).toBe('Dec 1, 2026')
  })
})

describe('reading what I type', () => {
  test.each([
    ['150000', 150_000],
    ['$150,000', 150_000],
    [' 1,234.50 ', 1_234.5],
    ['7.125', 7.125],
    ['0', 0],
  ])('%s', (text, value) => expect(parseNumber(text)).toBe(value))

  test.each(['', '$', '-', 'abc', '1.2.3', '-5'])('"%s" is missing, not zero', (text) => {
    expect(parseNumber(text)).toBeNull()
  })

  test('percent entries become clean fractions', () => {
    expect(toFraction(7)).toBe(0.07)
    expect(toFraction(7.125)).toBe(0.07125)
    expect(toFraction(null)).toBeNull()
  })
})

describe('listing links', () => {
  test('accepts web addresses only', () => {
    expect(webLink('https://example.com/a')).toBe('https://example.com/a')
    expect(webLink('example.com/house')).toBe('https://example.com/house')
    expect(webLink('javascript:alert(1)')).toBe('')
    expect(webLink('not a link')).toBe('')
  })
})
