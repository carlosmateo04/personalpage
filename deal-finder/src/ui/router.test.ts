import { describe, expect, test } from 'vitest'
import { follow, wayOut, type Move, type Trail, fromHash, questionIn, toHash, withQuestion, type Route } from './router'

test.each<Route>([
  { screen: 'today' },
  { screen: 'wishes' },
  { screen: 'found', id: '212309elmst' },
  { screen: 'deals' },
  { screen: 'add' },
  { screen: 'me' },
  { screen: 'deal', id: 'ab12' },
  { screen: 'step', id: 'ab12', step: 'rent' },
  { screen: 'one-loan', id: 'ab12' },
])('$screen survives a round trip through the address', (route) => {
  expect(fromHash(toHash(route))).toEqual(route)
})

test('an unknown address opens Today', () => {
  expect(fromHash('#something-else')).toEqual({ screen: 'today' })
  expect(fromHash('')).toEqual({ screen: 'today' })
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
    expect(fromHash('#/3')).toEqual({ screen: 'today' })
    expect(fromHash('#deal-ab12-rent/1')).toEqual({ screen: 'step', id: 'ab12', step: 'rent' })
  })

  test('is added to the address of the screen', () => {
    expect(withQuestion('', 1)).toBe('#/1')
    expect(withQuestion('#add/1', 2)).toBe('#add/2')
    expect(withQuestion('#add/1', 0)).toBe('#add')
  })
})

describe('where Back would go', () => {
  const start: Trail = { entries: ['#deals'], at: 0 }
  const walk = (...moves: [Move, string][]) => moves.reduce((trail, [move, hash]) => follow(trail, move, hash), start)
  const behind = ({ entries, at }: Trail) => entries[at - 1]

  test('is the screen I came from', () => {
    expect(behind(walk(['open', '#deal-a'], ['open', '#deal-a-value']))).toBe('#deal-a')
    expect(behind(start)).toBeUndefined()
  })

  test('is right after Back and Forward', () => {
    const there = walk(['open', '#deal-a'], ['open', '#deal-a-value'], ['open', '#deal-a-value/1'])
    const back = follow(there, 'walk', '#deal-a-value')
    expect(behind(back)).toBe('#deal-a')
    expect(behind(follow(back, 'walk', '#deal-a-value/1'))).toBe('#deal-a-value')
  })

  test('is right when a screen is opened a second time', () => {
    const again = walk(['open', '#deal-a-rent'], ['open', '#me'], ['open', '#deal-a-checks'], ['open', '#deal-a-rent'])
    expect(behind(again)).toBe('#deal-a-checks')
    expect(behind(follow(again, 'walk', '#deal-a-checks'))).toBe('#me')
  })

  test('skips a screen that was replaced, and one I went back from and never returned to', () => {
    expect(behind(walk(['open', '#add'], ['replace', '#deal-a'], ['open', '#me']))).toBe('#deal-a')
    const turned = walk(['open', '#deal-a'], ['open', '#me'], ['walk', '#deal-a'], ['open', '#deal-a-rent'])
    expect(turned.entries).toEqual(['#deals', '#deal-a', '#deal-a-rent'])
  })

  test('is unknown after a jump to a place I have not been', () => {
    expect(walk(['open', '#deal-a'], ['walk', '#me'])).toEqual({ entries: ['#me'], at: 0 })
  })

  test('counts the questions answered on the screen I leave', () => {
    const at2 = walk(['open', '#deal-a'], ['open', '#deal-a-rent'], ['open', '#deal-a-rent/1'], ['open', '#deal-a-rent/2'])
    expect(wayOut(at2)).toEqual({ passed: 2, behind: '#deal-a' })
    expect(wayOut({ entries: ['', '#/1', '#/2'], at: 2 })).toEqual({ passed: 2, behind: undefined })
    expect(wayOut(start)).toEqual({ passed: 0, behind: undefined })
  })
})
