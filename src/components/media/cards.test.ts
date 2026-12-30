// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h, nextTick, type VNode } from 'vue'
import type { VueWrapper } from '@vue/test-utils'
import { AppError, type CatalogItem, type HistoryEntry, type SeriesDetail } from '@/contracts'
import { useFolderPicker } from '@/composables/useFolderPicker'
import { episodeToSavedMedia, toSavedMedia } from '@/domain/media'
import { useCatalogStore } from '@/stores/catalog'
import { useEpgStore } from '@/stores/epg'
import { useHistoryStore } from '@/stores/history'
import { useLibraryStore } from '@/stores/library'
import { usePlaybackStore } from '@/stores/playback'
import { UiToastHost } from '@/ui'
import { toasts, useToast } from '@/ui/toast'
import ChannelCard from './ChannelCard.vue'
import ChannelRow from './ChannelRow.vue'
import EpisodeRow from './EpisodeRow.vue'
import MediaRail from './MediaRail.vue'
import PosterCard from './PosterCard.vue'
import PosterRow from './PosterRow.vue'
import RatingBadge from './RatingBadge.vue'
import ResumeCard from './ResumeCard.vue'
import { item, mountInShell, openSession, press, settle, stubLayout } from './test-support'

vi.mock('@/platform', () => ({ getPlatform: vi.fn(() => ({ vlc: null })) }))

const film = item('movie', '1', { title: "FR | 4K - Le Seigneur des Anneaux (2001)", rating: 7.84, year: 2001 })
const series = item('series', '7', { title: 'Les Falaises' })
const channel = item('live', '12', { title: 'TF1 FHD', number: 1, epgId: 'tf1.fr' })
const episode = { id: '31', season: 1, number: 3, title: 'Le départ', durationSec: 2_700 }
const saved = episodeToSavedMedia(series, episode)

let wrapper: VueWrapper
let pinia: ReturnType<typeof openSession>
let play: ReturnType<typeof vi.fn>
let visibility: (isIntersecting: boolean) => void

async function show(render: () => VNode | VNode[]) {
  wrapper = await mountInShell(() => [h(UiToastHost), ...[render()].flat()], pinia)
}
const button = (name: string | RegExp) => [...document.querySelectorAll<HTMLElement>('main button, main a, [role^="menuitem"]')]
  .find((element) => {
    const label = element.getAttribute('aria-label') ?? element.textContent!.trim()
    return typeof name === 'string' ? label === name : name.test(label)
  })!
async function click(element: HTMLElement) {
  element.click()
  await settle()
}

beforeEach(() => {
  localStorage.clear()
  stubLayout(860, 664)
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) { visibility = (isIntersecting) => callback([{ isIntersecting }]) }
    observe() {}
    disconnect() {}
  })
  pinia = openSession({ movie: [film], series: [series], live: [channel] })
  const playback = usePlaybackStore()
  play = vi.fn(async () => {})
  playback.play = play as unknown as typeof playback.play
})
afterEach(() => {
  wrapper?.unmount()
  for (const toast of [...toasts]) useToast().dismiss(toast.id)
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('main control', () => {
  const cards: [string, string, () => VNode, 'A' | 'BUTTON'][] = [
    ['PosterCard', film.title, () => h(PosterCard, { item: film, to: '/films/1' }), 'A'],
    ['PosterRow', film.title, () => h(PosterRow, { item: film, to: '/films/1' }), 'A'],
    ['ChannelRow', 'TF1 FHD', () => h(ChannelRow, { item: channel }), 'BUTTON'],
    ['ChannelCard', 'TF1 FHD', () => h(ChannelCard, { item: channel }), 'BUTTON'],
    ['EpisodeRow', 'S1 É3, Le départ', () => h(EpisodeRow, { episode, series }), 'BUTTON'],
    ['ResumeCard', 'Les Falaises', () => h(ResumeCard, { entry: { key: 'series:7', media: saved, position: 60, duration: 600, finished: false, updatedAt: 1 }, to: '/films/1' }), 'A'],
  ]

  // A real link or button: the browser itself opens it with Enter.
  it.each(cards)('%s is a native control named by the title, first of the card', async (_name, title, render, tag) => {
    await show(render)
    const first = document.querySelector<HTMLElement>('main a, main button')!
    expect(first.tagName).toBe(tag)
    if (tag === 'A') expect(first.getAttribute('href')).toBe('/films/1')
    const visible = first.querySelector('.media-title')!
    expect(visible.textContent).toBe(title)
    expect(first.hasAttribute('aria-label') || first.hasAttribute('aria-labelledby')).toBe(false)
    expect(first.querySelector('button, a')).toBeNull()
  })

  it.each(cards)('%s names every action', async (_name, _title, render) => {
    await show(render)
    const actions = [...document.querySelectorAll('main .ui-icon-button')]
    expect(actions.length).toBeGreaterThan(0)
    for (const action of actions) expect(action.getAttribute('aria-label')).toBeTruthy()
  })

  it('starts a channel with the list on screen', async () => {
    const siblings: CatalogItem[] = [channel, item('live', '13')]
    await show(() => h(ChannelRow, { item: channel, siblings }))
    await click(button('TF1 FHD'))
    expect(play).toHaveBeenCalledWith(toSavedMedia(channel), { siblings })
  })

  it('starts an episode', async () => {
    await show(() => h(EpisodeRow, { episode, series }))
    await click(button(/Le départ/))
    expect(play).toHaveBeenCalledWith(saved, {})
  })
})

describe('Play button', () => {
  it('starts the film directly', async () => {
    await show(() => h(PosterCard, { item: film, to: '/films/1' }))
    await click(button('Lire'))
    expect(play).toHaveBeenCalledWith(toSavedMedia(film), {})
  })

  it('ignores clicks while the content opens, and keeps the focus', async () => {
    await show(() => h(PosterCard, { item: film, to: '/films/1' }))
    button('Lire').focus()
    // A setup store lets a test write what it exposes as computed.
    Object.defineProperty(usePlaybackStore(), 'openingKey', { get: () => 'movie:1' })
    wrapper.unmount()
    await show(() => h(PosterCard, { item: film, to: '/films/1' }))
    const opening = button('Ouverture en cours')
    expect(opening.getAttribute('aria-disabled')).toBe('true')
    opening.focus()
    await click(opening)
    expect(play).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(opening)
  })

  it('resumes a series at the episode where it was left', async () => {
    useHistoryStore().recordStart(saved)
    useHistoryStore().recordProgress(saved, 600, 2_700)
    await show(() => h(PosterCard, { item: series, to: '/series/7' }))
    await click(button('Reprendre S1 É3'))
    expect(play).toHaveBeenCalledWith(saved, {})
  })

  it('starts an unknown series at its first episode, specials aside', async () => {
    const detail: SeriesDetail = { seasons: [{ number: 0, episodes: [{ ...episode, id: '9', season: 0 }] }, { number: 1, episodes: [episode] }] }
    useCatalogStore().seriesDetail = vi.fn(async () => detail)
    await show(() => h(PosterCard, { item: series, to: '/series/7' }))
    await click(button('Lire'))
    expect(play).toHaveBeenCalledWith(saved, {})
  })

  it('goes on after an episode seen to the end, and starts a finished series again', async () => {
    const next = { ...episode, id: '32', number: 4 }
    let episodes = [episode, next]
    useCatalogStore().seriesDetail = vi.fn(async () => ({ seasons: [{ number: 1, episodes }] }))
    useHistoryStore().recordStart(saved)
    useHistoryStore().recordProgress(saved, 2_690, 2_700)
    await show(() => h(PosterCard, { item: series, to: '/series/7' }))
    const main = () => document.querySelector<HTMLElement>('main button[aria-label^="Lire"], main button[aria-label^="Reprendre"]')!
    await click(main())
    expect(play).toHaveBeenLastCalledWith(episodeToSavedMedia(series, next), {})
    episodes = [episode]
    await click(main())
    expect(play).toHaveBeenLastCalledWith(saved, { startAt: 0 })
  })

  it('starts the episode offered by the history, even one already seen, when the series is watched again', async () => {
    const seriesDetail = vi.fn(async () => ({ seasons: [{ number: 1, episodes: [episode, { ...episode, id: '32', number: 4 }] }] }))
    useCatalogStore().seriesDetail = seriesDetail
    useHistoryStore().recordStart(saved)
    useHistoryStore().recordProgress(saved, 2_690, 2_700)
    useHistoryStore().recordStart(saved)
    await show(() => h(PosterCard, { item: series, to: '/series/7' }))
    await click(button('Lire S1 É3'))
    expect(play).toHaveBeenLastCalledWith(saved, {})
    expect(seriesDetail).not.toHaveBeenCalled()
  })

  it('drops the answer for a series once something else was started', async () => {
    let answer = (_detail: SeriesDetail) => {}
    useCatalogStore().seriesDetail = vi.fn(() => new Promise<SeriesDetail>((resolve) => { answer = resolve }))
    await show(() => [h(PosterCard, { item: series, to: '/series/7' }), h(ChannelRow, { item: channel })])
    await click(button('Lire'))
    expect(button('Ouverture en cours')).toBeTruthy()
    await click(button('TF1 FHD'))
    answer({ seasons: [{ number: 1, episodes: [episode] }] })
    await settle()
    expect(play).toHaveBeenCalledTimes(1)
    expect(play.mock.calls[0][0]).toMatchObject({ key: 'live:12' })
  })

  it('explains why a series cannot start', async () => {
    const seriesDetail = vi.fn(async (): Promise<SeriesDetail> => ({ seasons: [] }))
    useCatalogStore().seriesDetail = seriesDetail
    await show(() => h(PosterCard, { item: series, to: '/series/7' }))
    await click(button('Lire'))
    expect(toasts.at(-1)).toMatchObject({ tone: 'error', message: 'Aucun épisode disponible : Les Falaises' })
    seriesDetail.mockRejectedValue(new AppError('timeout'))
    await click(button('Lire'))
    expect(toasts.at(-1)!.message).toContain('Le serveur ne répond pas')
    expect(button('Lire')).toBeTruthy()
  })
})

describe('favourites and folders', () => {
  it('adds, then undoes from the notification', async () => {
    await show(() => h(PosterCard, { item: film, to: '/films/1' }))
    await click(button('Ajouter aux favoris'))
    expect(useLibraryStore().isFavorite('movie:1')).toBe(true)
    expect(button('Ajouter aux favoris').getAttribute('aria-pressed')).toBe('true')
    expect(toasts[0].message).toMatch(/^Ajouté aux favoris : FR \| 4K/)
    toasts[0].action!.run()
    await nextTick()
    expect(button('Ajouter aux favoris').getAttribute('aria-pressed')).toBe('false')
  })

  it('says when the favourites are full', async () => {
    useLibraryStore().toggleFavorite = () => ({ ok: false, reason: 'full' })
    await show(() => h(ChannelRow, { item: channel }))
    await click(button('Ajouter aux favoris'))
    expect(toasts[0]).toMatchObject({ tone: 'error', message: expect.stringContaining('limite') })
  })

  it('opens the folder dialog for this content', async () => {
    await show(() => h(ChannelRow, { item: channel }))
    await click(button('Ajouter à un dossier'))
    const picker = useFolderPicker()
    expect(picker.isOpen.value).toBe(true)
    expect(picker.media.value).toMatchObject({ key: 'live:12' })
    picker.close()
  })
})

describe('what a card tells', () => {
  it.each([[7.84, '7,8'], [10, '10,0'], [0, ''], [Number.NaN, ''], [undefined, ''], [73, '']])('rating %s', async (rating, text) => {
    await show(() => h(RatingBadge, { rating }))
    expect(document.querySelector('.ui-badge')?.textContent?.replace(/\D*Note|sur 10| /g, '') ?? '').toBe(text)
  })

  it('marks a film as seen, or shows how far it went', async () => {
    const history = useHistoryStore()
    history.recordStart(toSavedMedia(film))
    history.recordProgress(toSavedMedia(film), 3_600, 7_200)
    await show(() => h(PosterCard, { item: film, to: '/films/1' }))
    expect(document.querySelector('[role="progressbar"]')!.getAttribute('aria-valuetext')).toBe('Reste 1 h')
    history.recordProgress(toSavedMedia(film), 7_100, 7_200)
    await settle()
    expect(document.querySelector('[role="progressbar"]')).toBeNull()
    expect(document.querySelector('main')!.textContent).toContain('Vu')
  })

  it('falls back to the drawn poster when the picture is dead', async () => {
    const poster = 'https://images.example/a.jpg'
    await show(() => h(PosterCard, { item: { ...film, poster }, to: '/films/1' }))
    const picture = document.querySelector('img')!
    expect(picture.getAttribute('loading')).toBe('lazy')
    expect(picture.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(document.querySelector('.safe-image-fallback')!.textContent).toBe('SA')
    picture.dispatchEvent(new Event('error'))
    await settle()
    expect(document.querySelector('img')).toBeNull()
    // Back on screen a little later: not asked again.
    wrapper.unmount()
    await show(() => h(PosterCard, { item: { ...film, poster }, to: '/films/1' }))
    expect(document.querySelector('img')).toBeNull()
  })
})

describe('guide', () => {
  it('is asked once the channel stayed visible for half a second', async () => {
    const now = Date.now() / 1_000
    const nowNext = vi.fn(() => ({
      now: { title: 'Le journal', startsAt: now - 600, endsAt: now + 600 },
      next: { title: 'Météo', startsAt: now + 600, endsAt: now + 900 },
    }))
    useEpgStore().nowNext = nowNext
    await show(() => h(ChannelRow, { item: channel }))
    vi.useFakeTimers()
    visibility(true)
    vi.advanceTimersByTime(400)
    await nextTick()
    visibility(false)
    vi.advanceTimersByTime(1_000)
    await nextTick()
    expect(nowNext).not.toHaveBeenCalled()
    visibility(true)
    vi.advanceTimersByTime(500)
    await nextTick()
    expect(nowNext).toHaveBeenCalledWith('12')
    expect(document.querySelector('main')!.textContent).toContain('Le journal')
    expect(document.querySelector('main')!.textContent).toContain('Météo')
  })
})

describe('resuming', () => {
  const Rail = () => h(MediaRail<HistoryEntry>, {
    title: 'Reprendre', items: useHistoryStore().resumable, itemKey: (entry: HistoryEntry) => entry.key, itemWidth: 18,
  }, { default: ({ item: entry }: { item: HistoryEntry }) => h(ResumeCard, { entry, to: '/fiche' }) })

  beforeEach(async () => {
    const history = useHistoryStore()
    for (const media of [toSavedMedia(film), saved]) {
      history.recordStart(media)
      history.recordProgress(media, 600, 2_700)
    }
    HTMLElement.prototype.scrollIntoView = vi.fn()
    await show(Rail)
  })

  it('moves with the arrow keys', async () => {
    button('Les Falaises').focus()
    await press('ArrowRight')
    expect(document.activeElement?.textContent).toBe(film.title)
    await press('Home')
    expect(document.activeElement?.textContent).toBe('Les Falaises')
  })

  it('resumes from the picture, and opens the page from the rest of the card', async () => {
    const page = button('Les Falaises')
    expect(page.getAttribute('href')).toBe('/fiche')
    await click(page)
    expect(play).not.toHaveBeenCalled()

    const resume = button('Reprendre')
    expect(resume.closest('.resume-card-art')).toBeTruthy()
    const described = resume.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)!.textContent)
    expect(described.join(' ')).toMatch(/Les Falaises.*S1 É3.*Reste 35 min/)
    await click(resume)
    expect(play).toHaveBeenCalledWith(saved, {})
  })

  it('starts over, or removes with a way back', async () => {
    button('Autres actions').focus()
    await click(button('Autres actions'))
    await click(button('Depuis le début'))
    expect(play).toHaveBeenCalledWith(saved, { startAt: 0 })

    await click(button('Autres actions'))
    await click(button('Retirer de Reprendre'))
    expect(document.querySelectorAll('.resume-card')).toHaveLength(1)
    expect(document.activeElement?.textContent).toBe(film.title)
    toasts[0].action!.run()
    await settle()
    expect(document.querySelectorAll('.resume-card')).toHaveLength(2)
  })
})
