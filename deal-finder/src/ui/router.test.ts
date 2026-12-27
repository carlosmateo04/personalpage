import { expect, test } from 'vitest'
import { fromHash, toHash, type Route } from './router'

test.each<Route>([
  { screen: 'deals' },
  { screen: 'add' },
  { screen: 'me' },
  { screen: 'deal', id: 'ab12' },
  { screen: 'step', id: 'ab12', step: 'rent' },
  { screen: 'one-loan', id: 'ab12' },
])('$screen survives a round trip through the address', (route) => {
  expect(fromHash(toHash(route))).toEqual(route)
})

test('an unknown address opens the list of houses', () => {
  expect(fromHash('#something-else')).toEqual({ screen: 'deals' })
  expect(fromHash('')).toEqual({ screen: 'deals' })
})
