import type { CatalogDriver } from './catalog-cache'
import { openStorage, type LocalStorage } from './index'
import type { KeyValueDriver } from './key-value'

/** Web Storage double: same quota rule as browsers, counted on the size after the write. */
export class FakeKeyValue implements KeyValueDriver {
  readonly values = new Map<string, string>()
  quota = 5_000_000
  /** Runs before each write or removal, and may throw to cut a sequence short. */
  beforeChange: (key: string) => void = () => {}

  get size(): number {
    return [...this.values].reduce((total, [key, value]) => total + key.length + value.length, 0)
  }
  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    this.beforeChange(key)
    const previous = this.values.has(key) ? key.length + this.values.get(key)!.length : 0
    if (this.size - previous + key.length + value.length > this.quota) {
      throw new DOMException('quota', 'QuotaExceededError')
    }
    this.values.set(key, value)
  }
  removeItem(key: string): void {
    this.beforeChange(key)
    this.values.delete(key)
  }
  dump(): string {
    return JSON.stringify([...this.values])
  }
}

export class FakeCatalogs implements CatalogDriver {
  readonly values = new Map<string, unknown>()
  failure: unknown = null

  async get(key: string): Promise<unknown> {
    if (this.failure) throw this.failure
    return this.values.get(key)
  }
  async put(key: string, value: unknown): Promise<void> {
    if (this.failure) throw this.failure
    this.values.set(key, structuredClone(value))
  }
  async delete(keys: string[]): Promise<void> {
    for (const key of keys) this.values.delete(key)
  }
  async keys(): Promise<string[]> {
    return [...this.values.keys()]
  }
}

/** One browser profile: `open` starts the application, `closeTab` ends the private session. */
export class FakeBrowser {
  readonly local = new FakeKeyValue()
  session = new FakeKeyValue()
  readonly catalogs = new FakeCatalogs()
  legacyCatalogsDeleted = 0
  private ids = 0

  open(): LocalStorage {
    return openStorage({
      local: () => this.local,
      session: () => this.session,
      catalogs: this.catalogs,
      deleteLegacyCatalogs: async () => { this.legacyCatalogsDeleted++ },
      now: () => 1_790_000_000_000,
      createId: () => `account-${++this.ids}`,
    })
  }
  closeTab(): void {
    this.session = new FakeKeyValue()
  }
  /** Everything a person could find by searching the profile. */
  dump(): string {
    return this.local.dump() + this.session.dump() + JSON.stringify([...this.catalogs.values])
  }
}

export interface V1Entry extends Record<string, unknown> {
  id: string
  streamUrl: string
  nextEpisode?: V1Entry
}

export class V1Provider {
  constructor(readonly server: string, readonly username: string, readonly password: string) {}

  private url(kind: string, id: number, ext: string): string {
    return `${this.server}/${kind}/${encodeURIComponent(this.username)}/${encodeURIComponent(this.password)}/${id}.${ext}`
  }
  live(id: number, title: string): V1Entry {
    return { id: `live_${id}`, title, streamUrl: this.url('live', id, 'ts'), type: 'live', icon: `https://img.example/${id}.png`, categoryId: '3' }
  }
  movie(id: number, title: string): V1Entry {
    return {
      id: `movie_${id}`, title, streamUrl: this.url('movie', id, 'mkv'), type: 'movie',
      poster: `https://image.tmdb.org/t/p/w600/${id}.jpg`, containerExtension: 'mkv', categoryId: '7',
    }
  }
  /** Version 1 saved a series card without any address. */
  series(id: number, title: string): V1Entry {
    return { id: `series_${id}`, title, streamUrl: '', type: 'series', poster: `https://image.tmdb.org/t/p/w600/s${id}.jpg`, categoryId: '9', seriesId: id }
  }
  /** Episodes chained by `nextEpisode`, ten per season, as version 1 saved them. */
  episodes(seriesId: number, title: string, count: number): V1Entry[] {
    const chain: V1Entry[] = []
    for (let index = count - 1; index >= 0; index--) {
      const season = Math.floor(index / 10) + 1
      const number = (index % 10) + 1
      const id = seriesId * 1000 + index + 1
      chain.unshift({
        id: `series_${seriesId}_e${id}`,
        title: `${title} - S${season}E${number}: Chapitre ${index + 1}`,
        streamUrl: this.url('series', id, 'mp4'),
        type: 'series',
        poster: `https://image.tmdb.org/t/p/w600/s${seriesId}.jpg`,
        containerExtension: 'mp4',
        categoryId: '9',
        seriesId,
        seasonNum: season,
        episodeNum: number,
        episodeTitle: `Chapitre ${index + 1}`,
        duration: 2700,
        ...(chain[0] ? { nextEpisode: chain[0], nextEpisodeLabel: 'Épisode suivant' } : {}),
      })
    }
    return chain
  }
  session() {
    return { mode: 'xtream', xtreamCreds: { serverUrl: `${this.server}/`, username: this.username, password: this.password }, rememberMe: true }
  }
}

export function watchedV1(media: V1Entry, currentTime: number, duration: number, lastWatched: number) {
  return { id: media.id, media, currentTime, duration, lastWatched }
}

export function saveV1(local: FakeKeyValue, data: Partial<Record<
  'auth_session' | 'favorites' | 'continue_watching' | 'custom_folders_v1' | 'series_progress_v1' | 'settings' | 'm3u_cache', unknown
>>): void {
  for (const [name, value] of Object.entries(data)) {
    local.values.set(`zkplayer_${name}`, typeof value === 'string' ? value : JSON.stringify(value))
  }
}
