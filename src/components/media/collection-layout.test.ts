import { describe, expect, it } from 'vitest'
import { CHANNEL_GRID, MEDIA_LIST, POSTER_GRID, layoutFor } from './collection-layout'

/** Whole cards in the room left for the list, itself inside 16 px margins. */
function wholeCards(width: number, height: number) {
  const { columns, cellHeight, rowStep } = layoutFor(POSTER_GRID, width - 32, 16)
  return columns * Math.floor((height - 8 + rowStep - cellHeight) / rowStep)
}
const BARS = 56 + 48

describe('layoutFor', () => {
  it('shows 12 whole films at 1366x768, with or without a scrollbar', () => {
    for (const scrollbar of [0, 15]) expect(wholeCards(1366 - 232 - 240 - scrollbar, 768 - BARS)).toBeGreaterThanOrEqual(12)
  })

  it('shows at least 6 whole films at 900x600', () => {
    for (const scrollbar of [0, 15]) expect(wholeCards(900 - 72 - scrollbar, 600 - BARS)).toBeGreaterThanOrEqual(6)
  })

  it('keeps two columns on a phone and grows the cards on a wide screen', () => {
    expect(layoutFor(POSTER_GRID, 296, 16).columns).toBe(2)
    expect(layoutFor(POSTER_GRID, 1_400, 16).cellWidth).toBeGreaterThan(150)
  })

  it('fills the width exactly', () => {
    for (const width of [300, 781, 847, 1_401, 3_352]) {
      const { columns, cellWidth, columnStep } = layoutFor(CHANNEL_GRID, width, 16)
      expect((columns - 1) * columnStep + cellWidth).toBeCloseTo(width)
    }
  })

  it('scales with the text size', () => {
    expect(layoutFor(MEDIA_LIST, 800, 16)).toMatchObject({ columns: 1, cellWidth: 800, cellHeight: 64 })
    expect(layoutFor(MEDIA_LIST, 800, 20).cellHeight).toBe(80)
    expect(layoutFor(POSTER_GRID, 847, 20).columns).toBeLessThan(layoutFor(POSTER_GRID, 847, 16).columns)
  })
})
