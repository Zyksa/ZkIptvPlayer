// Public surface of the Pinia stores, which the screens rely on.
import type { Account, AccountStatus } from './account'
import type { AppError } from './errors'
import type {
  CatalogCategory, CatalogItem, CatalogSection, EpgProgram, MediaKey, MovieDetail, SavedMedia, SectionKind, SeriesDetail,
} from './media'
import type { AccountDraft } from './storage'
import type { CustomFolder, HistoryEntry, SortOption, WatchMark } from './user-data'
import type { VlcSession } from './vlc'

export interface SectionState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  /** An update is running while data is on screen. */
  refreshing: boolean
  /** Can come with `data`: an old catalog whose update failed. */
  error: AppError | null
  data: CatalogSection | null
}
export interface SessionStore {
  phase: 'starting' | 'signed_out' | 'connecting' | 'ready'
  account: Account | null
  accounts: Account[]
  status: AccountStatus | null
  /** Last connection error. With `phase: 'ready'`: kept catalog, server out of reach. */
  error: AppError | null
  start(): Promise<void>
  signIn(draft: AccountDraft, options: { remember: boolean }): Promise<boolean>
  cancel(): void
  retry(): Promise<void>
  switchTo(accountId: string): Promise<boolean>
  signOut(options: { eraseData: boolean }): Promise<void>
  /** Checks the new connection of the active account before saving it. Keeps favourites and history. */
  editConnection(draft: AccountDraft): Promise<boolean>
  /** Forgets a saved account that is not the active one, along with its data. */
  removeAccount(accountId: string): Promise<void>
}
export interface CatalogStore {
  sections: Record<SectionKind, SectionState>
  /** Folders to offer: those of the provider, without the hidden ones. */
  visibleCategories(kind: SectionKind): readonly CatalogCategory[]
  /** False when no title has a rating: sorting by rating is useless then. */
  hasRatings(kind: SectionKind): boolean
  refresh(): Promise<void>
  itemById(kind: SectionKind, id: string): CatalogItem | undefined
  /**
   * Filtered and sorted list, kept in memory for each folder and sort order.
   * Without a folder, contents whose folders are all hidden are left out, as in the search.
   */
  list(kind: SectionKind, categoryId: string | null, sort: SortOption): readonly CatalogItem[]
  search(query: SearchQuery): Promise<SearchResult>
  movieDetail(id: string, signal?: AbortSignal): Promise<MovieDetail>
  seriesDetail(id: string, signal?: AbortSignal): Promise<SeriesDetail>
}
/** What the catalog reads elsewhere, given at startup by `configureCatalog()`. Reactive functions. */
export interface CatalogSources {
  hiddenCategories(): Record<SectionKind, readonly string[]>
  favoriteKeys(): Iterable<MediaKey>
  showEpg(): boolean
}
export interface SearchQuery { text: string; kind?: SectionKind; categoryId?: string; limitPerKind: number }
export interface SearchResult {
  text: string
  /** True when no exact title was found and typing mistakes had to be accepted. */
  approximate: boolean
  counts: Record<SectionKind, number>
  items: Record<SectionKind, CatalogItem[]>
  categories: { kind: SectionKind; category: CatalogCategory }[]
}
export interface EpgStore {
  /** Starts the download when needed. At most 2 requests at a time, kept for 5 minutes. */
  nowNext(channelId: string): { now: EpgProgram | null; next: EpgProgram | null } | 'loading' | 'unavailable'
}
export interface LibraryStore {
  favorites: SavedMedia[]
  folders: CustomFolder[]
  isFavorite(key: MediaKey): boolean
  /**
   * `full`: too many favourites. `gone`: account erased, in another tab for instance. Nothing changed.
   * Otherwise `favorite` is the new state. Here and below, `undo` acts on the original account, and only if
   * the state is still the same.
   */
  toggleFavorite(media: SavedMedia): { ok: true; favorite: boolean; undo: () => void } | { ok: false; reason: 'full' | 'gone' }
  /** `undo` deletes the folder when it holds nothing but `firstItem`, otherwise it only takes this item out. */
  createFolder(name: string, firstItem?: SavedMedia): { ok: true; id: string; undo: () => void } | { ok: false; reason: 'empty' | 'duplicate' | 'gone' }
  renameFolder(id: string, name: string): { ok: true } | { ok: false; reason: 'empty' | 'duplicate' | 'gone' }
  /** Returns a function that undoes it. */
  deleteFolder(id: string): () => void
  /** `isIn` is the new state. */
  toggleInFolder(folderId: string, media: SavedMedia): { isIn: boolean; undo: () => void }
  isInFolder(folderId: string, key: MediaKey): boolean
  hiddenCategories: Record<SectionKind, readonly string[]>
  setCategoryHidden(kind: SectionKind, categoryId: string, hidden: boolean): { undo: () => void }
  /** Favourites, folders, history and hidden folders of the account, without any secret. */
  exportData(): string
  /** Merges with the data of the account. Throws AppError when the file cannot be used. */
  importData(json: string): void
}
export interface HistoryStore {
  /** Films and series to resume, latest first, without the finished ones. */
  resumable: HistoryEntry[]
  recentChannels: HistoryEntry[]
  entries: HistoryEntry[]
  mark(key: MediaKey): WatchMark | undefined
  /** 0 when there is nothing to resume: less than 10 s, or finished. */
  resumePosition(key: MediaKey): number
  lastEpisode(seriesId: string): SavedMedia | undefined
  /**
   * True when `lastEpisode` was watched to the end and nothing is known to follow. Its mark is not enough: it can
   * come from an earlier viewing.
   */
  isLastEpisodeFinished(seriesId: string): boolean
  recordStart(media: SavedMedia): void
  recordProgress(media: SavedMedia, position: number, duration: number): void
  /** Returns a function that undoes it. */
  remove(key: MediaKey): () => void
  /** Clears the history and the playback marks. Returns a function that undoes it. */
  clear(): () => void
}
/** What the playback reads in the catalog, given at startup by `configurePlayback()`. */
export interface PlaybackSources {
  /** Item of the catalog, if it is still there. */
  itemById(kind: SectionKind, id: string): CatalogItem | undefined
  seriesDetail(seriesId: string): Promise<SeriesDetail>
}
export interface PlaybackStore {
  current: { media: SavedMedia; phase: VlcSession['phase']; position: number; duration: number; tracked: boolean; next: SavedMedia | null } | null
  error: AppError | null
  /** Key being opened, to disable the button. */
  openingKey: MediaKey | null
  /** `siblings`: list on screen at the time of the click, which `zap` goes through. */
  play(media: SavedMedia, options?: { startAt?: number | 'resume'; siblings?: readonly CatalogItem[] }): Promise<void>
  playNext(): Promise<void>
  /** Previous or next channel of the same folder. */
  zap(direction: 1 | -1): Promise<void>
  toggle(): Promise<void>
  seekBy(seconds: number): Promise<void>
  seekTo(position: number): Promise<void>
  stop(): Promise<void>
}
