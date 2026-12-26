// Surface publique des stores Pinia, dont les écrans dépendent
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
  /** Un rafraîchissement est en cours alors que des données sont affichées. */
  refreshing: boolean
  /** Peut coexister avec `data` : catalogue ancien, actualisation ratée. */
  error: AppError | null
  data: CatalogSection | null
}
export interface SessionStore {
  phase: 'starting' | 'signed_out' | 'connecting' | 'ready'
  account: Account | null
  accounts: Account[]
  status: AccountStatus | null
  /** Dernière erreur de connexion ; non nulle avec `phase: 'ready'` = catalogue en cache, serveur injoignable. */
  error: AppError | null
  start(): Promise<void>
  signIn(draft: AccountDraft, options: { remember: boolean }): Promise<boolean>
  cancel(): void
  retry(): Promise<void>
  switchTo(accountId: string): Promise<boolean>
  signOut(options: { eraseData: boolean }): Promise<void>
}
export interface CatalogStore {
  sections: Record<SectionKind, SectionState>
  refresh(): Promise<void>
  itemById(kind: SectionKind, id: string): CatalogItem | undefined
  /** Liste filtrée et triée ; mise en cache par (catégorie, tri). */
  list(kind: SectionKind, categoryId: string | null, sort: SortOption): readonly CatalogItem[]
  search(query: SearchQuery): Promise<SearchResult>
  movieDetail(id: string, signal?: AbortSignal): Promise<MovieDetail>
  seriesDetail(id: string, signal?: AbortSignal): Promise<SeriesDetail>
}
export interface SearchQuery { text: string; kind?: SectionKind; categoryId?: string; limitPerKind: number }
export interface SearchResult {
  text: string
  /** true si aucun titre exact n'a été trouvé et que la tolérance aux fautes a servi. */
  approximate: boolean
  counts: Record<SectionKind, number>
  items: Record<SectionKind, CatalogItem[]>
  categories: { kind: SectionKind; category: CatalogCategory }[]
}
export interface EpgStore {
  /** Déclenche le chargement si besoin, au plus 2 requêtes simultanées, mémoire de 5 minutes. */
  nowNext(channelId: string): { now: EpgProgram | null; next: EpgProgram | null } | 'loading' | 'unavailable'
}
export interface LibraryStore {
  favorites: SavedMedia[]
  folders: CustomFolder[]
  isFavorite(key: MediaKey): boolean
  toggleFavorite(media: SavedMedia): boolean
  createFolder(name: string): { ok: true; id: string } | { ok: false; reason: 'empty' | 'duplicate' }
  renameFolder(id: string, name: string): { ok: true } | { ok: false; reason: 'empty' | 'duplicate' }
  /** Renvoie une fonction d'annulation. */
  deleteFolder(id: string): () => void
  toggleInFolder(folderId: string, media: SavedMedia): boolean
  isInFolder(folderId: string, key: MediaKey): boolean
}
export interface HistoryStore {
  /** Films et séries à reprendre, du plus récent au plus ancien, sans les contenus terminés. */
  resumable: HistoryEntry[]
  recentChannels: HistoryEntry[]
  entries: HistoryEntry[]
  mark(key: MediaKey): WatchMark | undefined
  /** 0 si rien à reprendre : moins de 10 s, ou terminé. */
  resumePosition(key: MediaKey): number
  lastEpisode(seriesId: string): SavedMedia | undefined
  recordStart(media: SavedMedia): void
  recordProgress(media: SavedMedia, position: number, duration: number): void
  /** Renvoie une fonction d'annulation. */
  remove(key: MediaKey): () => void
}
export interface PlaybackStore {
  current: { media: SavedMedia; phase: VlcSession['phase']; position: number; duration: number; tracked: boolean; next: SavedMedia | null } | null
  error: AppError | null
  /** Clé en cours d'ouverture, pour désactiver le bouton. */
  openingKey: MediaKey | null
  play(media: SavedMedia, options?: { startAt?: number | 'resume' }): Promise<void>
  playNext(): Promise<void>
  /** Chaîne précédente ou suivante du même dossier. */
  zap(direction: 1 | -1): Promise<void>
  toggle(): Promise<void>
  seekBy(seconds: number): Promise<void>
  stop(): Promise<void>
}
