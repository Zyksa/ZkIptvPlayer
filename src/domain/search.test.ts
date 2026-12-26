import { describe, expect, it } from 'vitest'
import type { CatalogItem, SearchQuery, SearchResult, SectionKind } from '@/contracts'
import { buildSearchIndex, groupsByRelevance, searchCatalog, type SearchIndex, type SearchOptions } from './search'
import { buildSection } from './section'

function indexOf(kind: SectionKind, titles: string[], categories = [{ id: '1', name: 'Divers' }]): SearchIndex {
  const items: CatalogItem[] = titles.map((title, i) => ({ id: String(i + 1), kind, title, categoryId: categories[i % categories.length].id }))
  return buildSearchIndex(buildSection({ kind, items, categories, fetchedAt: 1 }))
}
const movies = (...titles: string[]) => ({ movie: indexOf('movie', titles) })
function titlesFor(indexes: Partial<Record<SectionKind, SearchIndex>>, text: string, query: Partial<SearchQuery> = {}, options?: SearchOptions) {
  return searchCatalog(indexes, { text, limitPerKind: 50, ...query }, options).items.movie.map(({ title }) => title)
}

describe('matching', () => {
  const catalog = movies('Le Seigneur des anneaux', 'Spider-Man : New Generation', "L'Été en Cœur", 'Interstellar', 'beIN Sports ᴴᴰ', 'Война и мир')

  it.each([
    ['anneaux seigneur', 'Le Seigneur des anneaux'],
    ['  SEIGNEUR   anneaux!', 'Le Seigneur des anneaux'],
    ['spider man', 'Spider-Man : New Generation'],
    ['ete coeur', "L'Été en Cœur"],
    ["l'été", "L'Été en Cœur"],
    ['bein hd', 'beIN Sports ᴴᴰ'],
    ['война', 'Война и мир'],
  ])('"%s" finds "%s"', (text, title) => {
    const result = searchCatalog(catalog, { text, limitPerKind: 10 })
    expect(result.items.movie.map((item) => item.title)).toEqual([title])
    expect(result.approximate).toBe(false)
  })

  it('finds nothing for an empty text or punctuation', () => {
    for (const text of ['', '   ', '...']) expect(searchCatalog(catalog, { text, limitPerKind: 10 }).counts.movie).toBe(0)
  })
})

describe('typos', () => {
  const catalog = movies('Interstellar', 'Le Seigneur des anneaux', 'Spider-Man', 'Lost', 'Phare 12345')

  it.each([
    ['interstelar', 'Interstellar'], ['interstelllar', 'Interstellar'], ['imterstellar', 'Interstellar'], ['intersetllar', 'Interstellar'],
    ['interstl', 'Interstellar'], ['seigneur aneaux', 'Le Seigneur des anneaux'], ['siegneur anneau', 'Le Seigneur des anneaux'], ['spiderman', 'Spider-Man'],
  ])('"%s" finds "%s"', (text, title) => {
    const result = searchCatalog(catalog, { text, limitPerKind: 10 })
    expect(result.items.movie.map((item) => item.title)).toEqual([title])
    expect(result).toMatchObject({ approximate: true, counts: { movie: 1 } })
  })

  it.each(['lots', 'intrestelar', '12346', 'xyzxyz'])('"%s" finds nothing', (text) => {
    expect(searchCatalog(catalog, { text, limitPerKind: 10 })).toMatchObject({ approximate: false, counts: { movie: 0 } })
  })

  it('is not used when an exact match exists in any kind', () => {
    const indexes = { movie: indexOf('movie', ['Phase finale']), live: indexOf('live', ['Phare TV']) }
    expect(searchCatalog(indexes, { text: 'phare', limitPerKind: 10 })).toMatchObject({ approximate: false, counts: { live: 1, movie: 0 } })
  })

  it('puts whole words before beginnings', () => {
    expect(titlesFor(movies('Pharmacie de nuit', 'Vieux phase'), 'pharz')).toEqual(['Pharmacie de nuit'])
    expect(titlesFor(movies('Marchand', 'Un marchx'), 'marchz')).toEqual(['Un marchx', 'Marchand'])
  })
})

describe('ranking', () => {
  it('goes from the exact title to the middle of a word, alphabetically within a rank', () => {
    const catalog = movies('Theatre', 'Un Heat perdu', 'Heather', 'Cheat', 'Heat 2', 'Heat (1995)', 'Dernier heat', 'Heat')
    expect(titlesFor(catalog, 'heat')).toEqual(['Heat', 'Heat (1995)', 'Heat 2', 'Heather', 'Dernier heat', 'Un Heat perdu', 'Cheat', 'Theatre'])
  })

  it('puts favorites first within a rank, even past the limit', () => {
    const catalog = movies('Heat 2', 'Heat 3', 'Heat 4', 'Heat')
    expect(titlesFor(catalog, 'heat', { limitPerKind: 2 }, { favorites: ['movie:3', 'live:1'] })).toEqual(['Heat', 'Heat 4'])
  })

  it('counts everything and returns the requested number', () => {
    const result = searchCatalog(movies('Heat 1', 'Heat 2', 'Heat 3'), { text: 'heat', limitPerKind: 2 })
    expect([result.counts.movie, result.items.movie.length]).toEqual([3, 2])
    expect(titlesFor(movies('Heat'), 'heat', { limitPerKind: 0 })).toEqual([])
  })
})

describe('titles as providers write them', () => {
  const channels = indexOf('live', [
    'AR| beIN SPORTS 10 HD', 'FR| beIN SPORTS 1 FHD', 'FR| beIN SPORTS 11', 'FR| TF1 SERIES FILMS', 'FR| TF1 HD', 'CANAL+ SPORT 360', 'FR| CANAL+ SPORT FHD',
  ])
  const films = indexOf('movie', [
    'Animatrix', '4K-FR - Matrix (1999)', 'FR - Matrix Reloaded (2003)', 'EN - The Matrix Resurrections (2021)', 'HEAT - 1995', 'S.W.A.T. (2003)',
    'Blade Runner (1982)', 'Blade Runner 2049 (2017)', 'Fast and Furious : Hobbs & Shaw', 'FR - Fast & Furious (2009)', 'Le Roi Lion 2', 'Le Roi Lion (1994)',
    'Un lion pour un roi', 'La science d’Interstellar', 'Interstellar (2014) [MULTI]', "Harry Potter et le Prisonnier d'Azkaban", 'Évadés',
  ])
  const first = (text: string) => {
    const { items } = searchCatalog({ live: channels, movie: films }, { text, limitPerKind: 5 })
    return (items.live[0] ?? items.movie[0])?.title
  }

  it.each([
    ['matrix', '4K-FR - Matrix (1999)'], ['the matrix', '4K-FR - Matrix (1999)'], ['fr matrix', '4K-FR - Matrix (1999)'], ['FR | Matrix', '4K-FR - Matrix (1999)'],
    ['matrix 1999', '4K-FR - Matrix (1999)'], ['matrix 1998', '4K-FR - Matrix (1999)'], ['matrx', '4K-FR - Matrix (1999)'], ['heat', 'HEAT - 1995'],
    ['blade runner', 'Blade Runner (1982)'], ['blade runner 2049', 'Blade Runner 2049 (2017)'], ['swat', 'S.W.A.T. (2003)'], ['les evades', 'Évadés'],
    ['fast and furious', 'FR - Fast & Furious (2009)'], ['lion roi', 'Le Roi Lion (1994)'], ['roi lion', 'Le Roi Lion (1994)'],
    ['interstelar', 'Interstellar (2014) [MULTI]'], ['film interstellar', 'Interstellar (2014) [MULTI]'], ['harry potter 3', "Harry Potter et le Prisonnier d'Azkaban"],
    ['bein sport 1', 'FR| beIN SPORTS 1 FHD'], ['beinsports1', 'FR| beIN SPORTS 1 FHD'], ['tf1', 'FR| TF1 HD'], ['tf 1', 'FR| TF1 HD'],
    ['canal plus sport', 'FR| CANAL+ SPORT FHD'], ['canal+ sport', 'FR| CANAL+ SPORT FHD'], ['canal sport', 'FR| CANAL+ SPORT FHD'],
  ])('"%s" gives "%s" first', (text, title) => expect(first(text)).toBe(title))

  it('uses the year of the provider when the title has none', () => {
    const items: CatalogItem[] = [['Dune', 1984], ['Dune : Première partie', 2021]].map(([title, year], i) => ({ id: String(i), kind: 'movie', title: String(title), year: Number(year), categoryId: '1' }))
    const catalog = { movie: buildSearchIndex(buildSection({ kind: 'movie', items, categories: [], fetchedAt: 1 })) }
    expect(titlesFor(catalog, 'dune 2021')).toEqual(['Dune : Première partie'])
    expect(titlesFor(catalog, 'dune')).toEqual(['Dune', 'Dune : Première partie'])
  })

  it('reads the same number in Roman and in Arabic numerals', () => {
    const catalog = movies('Rocky', 'FR | Rocky II 4K', 'Rocky III', 'FR | Rocky IV (1985) 4K', 'Rocky V', 'Fast X', 'Henry 5')
    expect(titlesFor(catalog, 'rocky 4')[0]).toBe('FR | Rocky IV (1985) 4K')
    expect(titlesFor(catalog, 'rocky iv')).toEqual(['FR | Rocky IV (1985) 4K'])
    expect(titlesFor(catalog, 'rocky 5')[0]).toBe('Rocky V')
    expect(titlesFor(catalog, 'fast 10')).toEqual(['Fast X'])
    expect(titlesFor(catalog, 'henry v')).toEqual(['Henry 5'])
  })

  it('says that the results are approximate as soon as something typed was left out', () => {
    const approximate = (text: string) => searchCatalog({ movie: films }, { text, limitPerKind: 5 }).approximate
    expect(['matrix 1999', 'the matrix', 'matrix 1998', 'harry potter 3'].map(approximate)).toEqual([false, false, true, true])
  })
})

describe('groupsByRelevance', () => {
  const folders = [{ id: '1', name: 'FR| Horreur' }]
  const indexes = {
    live: indexOf('live', ['Dune TV', 'Sport Horreur']), movie: indexOf('movie', ['FR - Dune (2021)', "L'horreur est humaine"], folders), series: indexOf('series', ['Prophétie de Dune']),
  }
  const groups = (text: string) => groupsByRelevance(searchCatalog(indexes, { text, limitPerKind: 5 }))

  it('starts with the closest first result, and leaves out empty groups', () => {
    expect(groups('dune')).toEqual(['movie', 'live', 'series'])
    expect(groups('horreur')).toEqual(['folders', 'movie', 'live'])
    expect(groups('horeur')).toEqual(['folders', 'movie', 'live'])
    expect(groups('')).toEqual([])
  })
})

describe('scope', () => {
  const folders = [{ id: '1', name: 'HORREUR' }, { id: '2', name: 'Comédie FR' }]
  const indexes = { movie: indexOf('movie', ['Nuit A', 'Nuit B', 'Nuit C'], folders), series: indexOf('series', ['Nuit D'], folders) }

  it('limits to a kind and to a folder', () => {
    expect(searchCatalog(indexes, { text: 'nuit', limitPerKind: 9 }).counts).toEqual({ live: 0, movie: 3, series: 1 })
    expect(searchCatalog(indexes, { text: 'nuit', kind: 'movie', limitPerKind: 9 }).counts).toEqual({ live: 0, movie: 3, series: 0 })
    expect(titlesFor(indexes, 'nuit', { kind: 'movie', categoryId: '1' })).toEqual(['Nuit A', 'Nuit C'])
  })

  it('finds a content from each of its folders', () => {
    const items: CatalogItem[] = [{ id: '1', kind: 'movie', title: 'Nuit', categoryId: '1', otherCategoryIds: ['2'] }]
    const shared = { movie: buildSearchIndex(buildSection({ kind: 'movie', items, categories: folders, fetchedAt: 1 })) }
    expect(['1', '2', '3'].map((categoryId) => titlesFor(shared, 'nuit', { kind: 'movie', categoryId }).length)).toEqual([1, 1, 0])
  })

  it('leaves out a content only when all of its folders are hidden', () => {
    const item = (id: string, categoryId: string, others?: string[]): CatalogItem => ({
      id, kind: 'movie', title: `Nuit ${id}`, categoryId, ...(others ? { otherCategoryIds: others } : {}),
    })
    const items = [item('1', '1'), item('2', '1', ['2']), item('3', '2'), item('4', '')]
    const catalog = { movie: buildSearchIndex(buildSection({ kind: 'movie', items, categories: folders, fetchedAt: 1 })) }
    const found = (text: string, hidden: string[], query: Partial<SearchQuery> = {}) => titlesFor(catalog, text, query, { hidden: { movie: hidden } })

    expect(found('nuit', ['1'])).toEqual(['Nuit 2', 'Nuit 3', 'Nuit 4'])
    expect(found('nuit', ['1', '2'])).toEqual(['Nuit 4'])
    expect(titlesFor(catalog, 'nuit', {}, { hidden: { series: ['1', '2'] } })).toHaveLength(4)
    // Inside a hidden folder that was opened on purpose, everything can be found.
    expect(found('nuit', ['1'], { kind: 'movie', categoryId: '1' })).toEqual(['Nuit 1', 'Nuit 2'])
    expect(searchCatalog(catalog, { text: 'horreur', limitPerKind: 9 }, { hidden: { movie: ['1'] } }).categories).toEqual([])
  })

  it('finds folders too, except from inside one', () => {
    const names = (query: Partial<SearchQuery>) => searchCatalog(indexes, { text: 'fr comedie', limitPerKind: 9, ...query }).categories.map(({ kind, category }) => `${kind} ${category.name}`)
    expect(names({})).toEqual(['movie Comédie FR', 'series Comédie FR'])
    expect(names({ text: 'horeur', kind: 'movie' })).toEqual(['movie HORREUR'])
    expect(names({ kind: 'movie', categoryId: '1' })).toEqual([])
  })
})

describe('200,000 titles', () => {
  const NOUNS = ['Phare', 'Marée', 'Témoin', 'Forêt', 'Horloger', 'Été', 'Frontière', 'Archipel', 'Naufrage', 'Cœur', 'Hiver', 'Voyageuse', 'Écho', 'Labyrinthe', 'Orage', 'Jardin']
  const PREFIXES = ['FR - Le ', '', 'FR| ', 'VOSTFR ', 'EN - The ', '4K ', 'La ']
  const items: CatalogItem[] = Array.from({ length: 200_000 }, (_, i) => ({
    id: String(i), kind: 'movie', categoryId: String(i % 40), title: `${PREFIXES[i % 7]}${NOUNS[i % 16]} ${NOUNS[(i >> 4) % 16]} ${(i * 7919) % 200_000} (${1980 + (i % 45)})`,
  }))
  const section = buildSection({ kind: 'movie', items, categories: [], fetchedAt: 1 })
  // What the cache gives back.
  const index = buildSearchIndex(structuredClone(section))

  /**
   * Best of several tries: another program can only make a try slower, never faster. A search that became slow by
   * itself is slow every time, and still fails.
   */
  function measure(text: string, options?: SearchOptions) {
    let duration = Infinity
    let result!: SearchResult
    for (let attempt = 0; attempt < 8; attempt++) {
      const startedAt = performance.now()
      result = searchCatalog({ movie: index }, { text, limitPerKind: 60 }, options)
      duration = Math.min(duration, performance.now() - startedAt)
    }
    console.log(`search "${text}"${options ? ' with favorites' : ''} on 200,000 titles: ${duration.toFixed(1)} ms, ${result.counts.movie} results`)
    return { duration, result }
  }

  it('answers a frequent search in less than 100 ms', () => {
    const { duration, result } = measure('fr')
    expect(result.counts.movie).toBeGreaterThan(80_000)
    expect(result.items.movie).toHaveLength(60)
    expect(duration).toBeLessThan(100)
  })

  it.each([
    ['with 1,000 favorites', 'fr', { favorites: Array.from({ length: 1_000 }, (_, i) => `movie:${i * 3}`) }],
    ['of two words', 'voyageuse labyrinthe', undefined],
    ['with a typo', 'labyrinte', undefined],
  ])('answers a search %s in less than 400 ms', (_, text, options) => {
    const { duration, result } = measure(text, options)
    expect(result.counts.movie).toBeGreaterThan(0)
    expect(duration).toBeLessThan(400)
  })
})
