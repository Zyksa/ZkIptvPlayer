/**
 * Size of the cells of a VirtualCollection, in rem so that they follow the "Affichage agrandi" setting.
 * The heights add up what media.css gives to each part of the card: change both together.
 */
export interface CollectionSizing {
  /** Narrowest card. Left out: one column over the whole width. */
  minWidth?: number
  /** On wide windows the cards grow with the room, up to this width. */
  maxWidth?: number
  gap: number
  rowGap: number
  /** Height of a card from its width. */
  height(width: number): number
  /** What takes the place of the cards during the first loading. */
  skeleton: 'poster' | 'row' | 'block'
}

const TITLE_TWO_LINES = 2.34375
const MIN_COLUMNS = 2
/** Part of the width that a growing card aims for. */
const GROWTH = 0.115

/**
 * Films and series: 6 columns and 2 full rows at 1366x768 beside the two side columns,
 * 6 columns as well at 900x600.
 */
export const POSTER_GRID: CollectionSizing = {
  minWidth: 7,
  maxWidth: 12,
  gap: 0.875,
  rowGap: 1,
  height: (width) => width * 1.5 + 0.5 + TITLE_TWO_LINES,
  skeleton: 'poster',
}

export const CHANNEL_GRID: CollectionSizing = {
  minWidth: 9.5,
  maxWidth: 13,
  gap: 0.875,
  rowGap: 1,
  height: (width) => width * 0.5625 + 0.5 + TITLE_TWO_LINES + 1.25,
  skeleton: 'block',
}

/** PosterRow, ChannelRow and EpisodeRow all have this height: they can be mixed in one list. */
export const MEDIA_LIST: CollectionSizing = {
  gap: 0,
  rowGap: 0.125,
  height: () => 4,
  skeleton: 'row',
}

/** Card widths for MediaRail, in rem. */
export const RAIL_WIDTH = { poster: 8.5, channel: 11, resume: 18 } as const

export interface CollectionLayout {
  columns: number
  /** Pixels. */
  cellWidth: number
  cellHeight: number
  columnStep: number
  rowStep: number
}

export function layoutFor(sizing: CollectionSizing, width: number, rem: number): CollectionLayout {
  const gap = sizing.gap * rem
  let columns = 1
  if (sizing.minWidth) {
    const min = sizing.minWidth * rem
    const wanted = Math.min(Math.max(min, width * GROWTH), (sizing.maxWidth ?? sizing.minWidth) * rem)
    columns = Math.max(MIN_COLUMNS, Math.floor((width + gap) / (wanted + gap)))
  }
  const cellWidth = Math.max(0, (width - gap * (columns - 1)) / columns)
  const cellHeight = Math.ceil(sizing.height(cellWidth / rem) * rem)
  return { columns, cellWidth, cellHeight, columnStep: cellWidth + gap, rowStep: cellHeight + sizing.rowGap * rem }
}
