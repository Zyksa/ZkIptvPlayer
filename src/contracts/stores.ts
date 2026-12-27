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
  /** Vérifie la nouvelle connexion du compte actif avant de l'enregistrer. Garde favoris et historique. */
  editConnection(draft: AccountDraft): Promise<boolean>
  /** Oublie un compte mémorisé qui n'est pas le compte actif, avec ses données. */
  removeAccount(accountId: string): Promise<void>
}
export interface CatalogStore {
  sections: Record<SectionKind, SectionState>
  /** Dossiers à proposer : ceux du fournisseur, sans les dossiers masqués. */
  visibleCategories(kind: SectionKind): readonly CatalogCategory[]
  /** Faux quand aucun titre n'a de note : trier par note ne sert alors à rien. */
  hasRatings(kind: SectionKind): boolean
  refresh(): Promise<void>
  itemById(kind: SectionKind, id: string): CatalogItem | undefined
  /**
   * Liste filtrée et triée ; mise en cache par (catégorie, tri).
   * Sans catégorie, les contenus dont tous les dossiers sont masqués sont absents, comme dans la recherche.
   */
  list(kind: SectionKind, categoryId: string | null, sort: SortOption): readonly CatalogItem[]
  search(query: SearchQuery): Promise<SearchResult>
  movieDetail(id: string, signal?: AbortSignal): Promise<MovieDetail>
  seriesDetail(id: string, signal?: AbortSignal): Promise<SeriesDetail>
}
/** Ce que le catalogue lit ailleurs, fourni au démarrage par `configureCatalog()`. Fonctions réactives. */
export interface CatalogSources {
  hiddenCategories(): Record<SectionKind, readonly string[]>
  favoriteKeys(): Iterable<MediaKey>
  showEpg(): boolean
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
  /**
   * `full` : limite de favoris atteinte. `gone` : compte effacé, dans un autre onglet par exemple. Rien n'a changé.
   * Sinon `favorite` est le nouvel état. Ici et plus bas, `undo` agit dans le compte d'origine, et seulement si l'état est resté le même.
   */
  toggleFavorite(media: SavedMedia): { ok: true; favorite: boolean; undo: () => void } | { ok: false; reason: 'full' | 'gone' }
  /** `undo` supprime le dossier s'il ne contient rien d'autre que `firstItem`, sinon retire seulement cet élément. */
  createFolder(name: string, firstItem?: SavedMedia): { ok: true; id: string; undo: () => void } | { ok: false; reason: 'empty' | 'duplicate' | 'gone' }
  renameFolder(id: string, name: string): { ok: true } | { ok: false; reason: 'empty' | 'duplicate' | 'gone' }
  /** Renvoie une fonction d'annulation. */
  deleteFolder(id: string): () => void
  /** `isIn` est le nouvel état. */
  toggleInFolder(folderId: string, media: SavedMedia): { isIn: boolean; undo: () => void }
  isInFolder(folderId: string, key: MediaKey): boolean
  hiddenCategories: Record<SectionKind, readonly string[]>
  setCategoryHidden(kind: SectionKind, categoryId: string, hidden: boolean): { undo: () => void }
  /** Favoris, dossiers, historique et dossiers masqués du compte, sans aucun secret. */
  exportData(): string
  /** Fusionne avec les données du compte. Lève AppError si le fichier n'est pas utilisable. */
  importData(json: string): void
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
  /** true si `lastEpisode` a été vu jusqu'au bout sans suite connue. Sa marque ne suffit pas : elle peut dater d'un ancien visionnage. */
  isLastEpisodeFinished(seriesId: string): boolean
  recordStart(media: SavedMedia): void
  recordProgress(media: SavedMedia, position: number, duration: number): void
  /** Renvoie une fonction d'annulation. */
  remove(key: MediaKey): () => void
  /** Vide l'historique et les marques de lecture. Renvoie une fonction d'annulation. */
  clear(): () => void
}
/** Ce que la lecture lit dans le catalogue, fourni au démarrage par `configurePlayback()`. */
export interface PlaybackSources {
  /** Élément du catalogue, s'il y est encore. */
  itemById(kind: SectionKind, id: string): CatalogItem | undefined
  seriesDetail(seriesId: string): Promise<SeriesDetail>
}
export interface PlaybackStore {
  current: { media: SavedMedia; phase: VlcSession['phase']; position: number; duration: number; tracked: boolean; next: SavedMedia | null } | null
  error: AppError | null
  /** Clé en cours d'ouverture, pour désactiver le bouton. */
  openingKey: MediaKey | null
  /** `siblings` : liste affichée au moment du clic, que `zap` parcourt. */
  play(media: SavedMedia, options?: { startAt?: number | 'resume'; siblings?: readonly CatalogItem[] }): Promise<void>
  playNext(): Promise<void>
  /** Chaîne précédente ou suivante du même dossier. */
  zap(direction: 1 | -1): Promise<void>
  toggle(): Promise<void>
  seekBy(seconds: number): Promise<void>
  seekTo(position: number): Promise<void>
  stop(): Promise<void>
}
