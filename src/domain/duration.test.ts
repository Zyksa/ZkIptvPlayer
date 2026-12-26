import { describe, expect, it } from 'vitest'
import { formatClock, formatDuration, formatRemaining, parseDuration } from './duration'

describe('parseDuration', () => {
  it.each([
    ['01:45:00', 6_300],
    ['00:45:12.480', 2_712],
    ['01:45', 6_300],
    ['4:59', 17_940],
    ['5:10', 310],
    ['42:10', 2_530],
    ['1h 45min', 6_300],
    ['1h45', 6_300],
    ['1 h 45 mn', 6_300],
    ['2 heures', 7_200],
    ['105 min', 6_300],
    ['105', 6_300],
    ['6300', 6_300],
    ['6300 s', 6_300],
    ['90 secondes', 90],
    ['1h 02m 03s', 3_723],
    [6_300, 6_300],
    [105, 105],
  ])('reads %s', (text, seconds) => {
    expect(parseDuration(text)).toBe(seconds)
  })

  it.each(['', '  ', 'N/A', '00:00:00', '0', '01:75', '1 45', 'abc 12', '-5', '99999999999', 0, -3, NaN, Infinity, null, undefined])(
    'gives nothing for %s',
    (value) => { expect(parseDuration(value)).toBeUndefined() },
  )
})

describe('formats', () => {
  it('writes a clock', () => {
    expect([0, 5, 2_530.9, 6_300, 36_061, NaN, -4].map(formatClock)).toEqual(['0:00', '0:05', '42:10', '1:45:00', '10:01:01', '0:00', '0:00'])
  })

  it('writes a length in words', () => {
    expect([30, 59.7, 2_530, 3_600, 3_599, 6_300, 3_900].map(formatDuration)).toEqual(['30 s', '1 min', '42 min', '1 h', '1 h', '1 h 45', '1 h 05'])
    expect([undefined, 0, NaN, -1].map(formatDuration)).toEqual(['', '', '', ''])
  })

  it('writes what is left to watch', () => {
    expect(formatRemaining(3_780, 6_300)).toBe('Reste 42 min')
    expect(formatRemaining(0, 6_300)).toBe('Reste 1 h 45')
    expect(formatRemaining(6_280, 6_300)).toBe("Reste moins d'une minute")
    expect(formatRemaining(10, 0)).toBe('')
    expect(formatRemaining(6_400, 6_300)).toBe('')
  })
})
