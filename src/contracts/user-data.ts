import type { MediaKey, SavedMedia, SectionKind } from './media'

export interface CustomFolder { id: string; name: string; items: SavedMedia[]; createdAt: number; updatedAt: number }

export interface HistoryEntry {
  /** Key of the film, of the channel, or "series:<id>": a single entry per series. */
  key: MediaKey
  /** What was really played: for a series, the episode. */
  media: SavedMedia
  position: number
  duration: number
  finished: boolean
  updatedAt: number
}
export interface WatchMark { position: number; duration: number; finished: boolean; updatedAt: number }

export interface AccountData {
  schema: 2
  favorites: SavedMedia[]
  folders: CustomFolder[]
  history: HistoryEntry[]
  /** Films and episodes, by key. */
  watched: Record<MediaKey, WatchMark>
  hiddenCategories: Record<SectionKind, string[]>
}

export type SortOption = 'name_asc' | 'name_desc' | 'rating' | 'recent'
export interface Preferences {
  schema: 2
  layout: 'grid' | 'list'
  sort: Record<SectionKind, SortOption>
  autoPlayNext: boolean
  hardwareDecoding: boolean
  bufferLevel: 'short' | 'normal' | 'long' | 'very_long'
  seekStep: 10 | 15 | 30
  volume: number
  muted: boolean
  audioBoost: boolean
  speed: 0.5 | 0.75 | 1 | 1.25 | 1.5 | 2
  uiScale: 'normal' | 'large'
  showEpg: boolean
  checkUpdates: boolean
}
