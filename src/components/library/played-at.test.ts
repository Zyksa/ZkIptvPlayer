import { expect, it } from 'vitest'
import { formatPlayedAt } from './played-at'

it('writes the date as people say it', () => {
  const now = new Date(2026, 0, 2, 9, 0).getTime()
  const write = (...date: [number, number, number, number, number]) => formatPlayedAt(new Date(...date).getTime(), now)
  expect(write(2026, 0, 2, 0, 5)).toBe("Aujourd'hui, 00:05")
  expect(write(2026, 0, 1, 23, 59)).toBe('Hier, 23:59')
  expect(write(2025, 11, 31, 21, 40)).toBe('31 déc. 2025')
  expect(formatPlayedAt(new Date(2026, 11, 24, 21, 40).getTime(), new Date(2026, 11, 26).getTime())).toBe('24 déc., 21:40')
})
