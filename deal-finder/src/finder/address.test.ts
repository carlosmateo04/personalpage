import { expect, test } from 'vitest'
import { addressKey, tidyAddress } from './address'

test('the same house gets the same key however the address is written', () => {
  const key = addressKey('1627 Spence Street', '21230')
  for (const other of ['1627 SPENCE ST', '1627 Spence St.', ' 1627  spence  st '])
    expect(addressKey(other, '21230-1234')).toBe(key)
  expect(addressKey('2000 North Charles Avenue', '21218')).toBe(addressKey('2000 N CHARLES AVE', '21218'))
})

test('another unit, number or ZIP code is another house', () => {
  const key = addressKey('10 Main St', '21230')
  for (const other of ['10 Main St Unit 2', '11 Main St', '10 E Main St']) expect(addressKey(other, '21230')).not.toBe(key)
  expect(addressKey('10 Main St', '21231')).not.toBe(key)
})

test('a key fits in the address of a screen', () => {
  expect(addressKey('1627 Spence Street', '21230')).toMatch(/^[a-z0-9]{1,40}$/)
  expect(addressKey('123456 The Longest Street Name Anyone Could Think Of Boulevard Apartment 1234', '21230')).toMatch(/^[a-z0-9]{1,40}$/)
})

test('capital letters from public records are made easy to read', () => {
  expect(tidyAddress('324 S PARRISH ST')).toBe('324 S Parrish St')
  expect(tidyAddress('2113 E 32ND ST')).toBe('2113 E 32nd St')
  expect(tidyAddress('1627 Spence St')).toBe('1627 Spence St')
})
