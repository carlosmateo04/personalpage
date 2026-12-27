import { describe, expect, test } from 'vitest'
import { fromHash, questionIn, toHash, withQuestion, type Route } from './router'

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

test.each<Route>([
  { screen: 'step', id: 'ab12', step: 'funding', question: 'permission' },
  { screen: 'deal', id: 'ab12', part: 'photos' },
])('an address can point at one question or part: $screen', (route) => {
  expect(fromHash(toHash(route))).toEqual(route)
})

describe('the question inside a screen', () => {
  test.each([
    ['', 0],
    ['#add', 0],
    ['#add/2', 2],
    ['#/3', 3],
    ['#deal-ab12-rent/1', 1],
    ['#add/-1', 0],
    ['#add/x', 0],
  ])('is read from %s', (hash, at) => {
    expect(questionIn(hash)).toBe(at)
  })

  test('does not change which screen is shown', () => {
    expect(fromHash('#add/2')).toEqual({ screen: 'add' })
    expect(fromHash('#/3')).toEqual({ screen: 'deals' })
    expect(fromHash('#deal-ab12-rent/1')).toEqual({ screen: 'step', id: 'ab12', step: 'rent' })
  })

  test('is added to the address of the screen', () => {
    expect(withQuestion('', 1)).toBe('#/1')
    expect(withQuestion('#add/1', 2)).toBe('#add/2')
    expect(withQuestion('#add/1', 0)).toBe('#add')
  })
})
