import type { CatalogCategory, CatalogItem, CatalogSection, MediaKey, SearchQuery, SearchResult, SectionKind } from '@/contracts'
import { isInCategory } from './section'
import { foldText } from './text'

export interface SearchIndex {
  section: CatalogSection
  /** Folded titles, in the order of `section.orderByName`. */
  titles: string[]
  categories: { category: CatalogCategory; name: string }[]
}

export interface SearchOptions {
  /** Shown first among equally good results. */
  favorites?: Iterable<MediaKey>
  /** Folders to leave out, by kind. Ignored when the search is limited to one folder. */
  hidden?: Partial<Record<SectionKind, Iterable<string>>>
}

const KINDS: readonly SectionKind[] = ['live', 'movie', 'series']
const MIN_FUZZY_LENGTH = 5
const NO_MATCH = -1

/** A content is hidden when all of its folders are. Without any folder, it always shows. */
export function isHidden({ categoryId, otherCategoryIds }: CatalogItem, hidden: ReadonlySet<string>): boolean {
  return hidden.has(categoryId) && (otherCategoryIds?.every((id) => hidden.has(id)) ?? true)
}

/** Works on any section, freshly parsed or read back from the cache. */
export function buildSearchIndex(section: CatalogSection): SearchIndex {
  const titles = new Array<string>(section.orderByName.length)
  for (let i = 0; i < titles.length; i++) titles[i] = foldText(section.items[section.orderByName[i]].title)
  return { section, titles, categories: section.categories.map((category) => ({ category, name: foldText(category.name) })) }
}

/**
 * Finds the titles that contain every word, in any order. `counts` covers all matches, `items` the best
 * `limitPerKind` ones. With a `kind`, the other kinds stay empty. `categoryId` only makes sense with a
 * `kind`, as two kinds can use the same category id; folders are then left out of the results.
 */
export function searchCatalog(
  indexes: Partial<Record<SectionKind, SearchIndex>>,
  query: SearchQuery,
  { favorites = [], hidden = {} }: SearchOptions = {},
): SearchResult {
  const result: SearchResult = {
    text: query.text,
    approximate: false,
    counts: { live: 0, movie: 0, series: 0 },
    items: { live: [], movie: [], series: [] },
    categories: [],
  }
  const phrase = foldText(query.text)
  if (!phrase) return result

  const favoriteKeys = new Set(favorites)
  const searched = KINDS.flatMap((kind) => {
    const index = indexes[kind]
    if (!index || (query.kind && query.kind !== kind)) return []
    return [{ kind, index, hidden: new Set(query.categoryId === undefined ? hidden[kind] : []) }]
  })

  // Titles are visited in alphabetical order and dropped in a list per rank: no sort is needed.
  const run = (rank: Ranker) => {
    let total = 0
    for (const { kind, index, hidden } of searched) {
      const { count, items } = searchTitles(index, rank, query, favoriteKeys, hidden)
      result.counts[kind] = count
      result.items[kind] = items
      total += count
    }
    return total
  }
  const findCategories = (rank: Ranker) => {
    if (query.categoryId !== undefined) return
    const byRank: SearchResult['categories'][] = [[], [], [], []]
    for (const { kind, index, hidden } of searched) {
      for (const { category, name } of index.categories) {
        if (hidden.has(category.id)) continue
        const found = rank(name)
        if (found !== NO_MATCH) byRank[found].push({ kind, category })
      }
    }
    result.categories = byRank.flat()
  }

  const words = [...new Set(phrase.split(' '))]
  const exact = exactRanker(phrase, words)
  findCategories(exact)
  if (run(exact) > 0 || !words.some(toleratesTypo)) return result

  const fuzzy = fuzzyRanker(words)
  result.approximate = run(fuzzy) > 0
  if (result.categories.length === 0) findCategories(fuzzy)
  return result
}

function searchTitles(
  { section, titles }: SearchIndex,
  rank: Ranker,
  { categoryId, limitPerKind }: SearchQuery,
  favorites: ReadonlySet<MediaKey>,
  hidden: ReadonlySet<string>,
): { count: number; items: CatalogItem[] } {
  const byRank: CatalogItem[][] = [[], [], [], [], [], [], [], []]
  let count = 0
  for (let i = 0; i < titles.length; i++) {
    const found = rank(titles[i])
    if (found === NO_MATCH) continue
    const item = section.items[section.orderByName[i]]
    if (categoryId !== undefined && !isInCategory(item, categoryId)) continue
    if (hidden.size > 0 && isHidden(item, hidden)) continue
    count++
    const isFavorite = favorites.size > 0 && favorites.has(`${item.kind}:${item.id}`)
    const list = byRank[found * 2 + (isFavorite ? 0 : 1)]
    if (list.length < limitPerKind) list.push(item)
  }
  return { count, items: byRank.flat().slice(0, Math.max(0, limitPerKind)) }
}

/** 0 exact title, 1 start of the title, 2 start of words, 3 anywhere; NO_MATCH otherwise. */
type Ranker = (title: string) => number

function exactRanker(phrase: string, words: readonly string[]): Ranker {
  const wordStarts = words.map((word) => ` ${word}`)
  return (title) => {
    for (let i = 0; i < words.length; i++) if (!title.includes(words[i])) return NO_MATCH
    if (title.startsWith(phrase)) {
      // Providers add the year to the title: "Heat (1995)" is what "heat" asks for.
      return title.length === phrase.length || /^ (?:19|20)\d\d$/.test(title.slice(phrase.length)) ? 0 : 1
    }
    for (let i = 0; i < words.length; i++) {
      if (!title.startsWith(words[i]) && !title.includes(wordStarts[i])) return 3
    }
    return 2
  }
}

const toleratesTypo = (word: string) => word.length >= MIN_FUZZY_LENGTH && !/^\d+$/.test(word)

/** One typo per long word. Whole words come before beginnings of words. */
function fuzzyRanker(words: readonly string[]): Ranker {
  const long = words.filter(toleratesTypo)
  const short = words.filter((word) => !toleratesTypo(word))
  return (title) => {
    for (const word of short) if (!title.includes(word)) return NO_MATCH
    let rank = 2
    for (const word of long) {
      let best = NO_MATCH
      for (let start = 0; ;) {
        const found = compareWithTypo(title, start, word)
        if (found !== NO_MATCH && (best === NO_MATCH || found < best)) best = found
        if (best === 2) break
        const space = title.indexOf(' ', start)
        if (space < 0) break
        start = space + 1
      }
      if (best === NO_MATCH) return NO_MATCH
      if (best > rank) rank = best
    }
    return rank
  }
}

/**
 * Compares `word` with the text at `start`, with at most one letter missing, added, replaced or swapped
 * with the next one. Returns 2 when the text word ends there too, 3 when it goes on.
 * A missing letter can be a space, so "spiderman" finds "spider man".
 */
function compareWithTypo(title: string, start: number, word: string): number {
  let i = 0
  while (i < word.length && title.charCodeAt(start + i) === word.charCodeAt(i)) i++
  if (i === word.length) return endsWord(title, start + i) ? 2 : 3

  let best = NO_MATCH
  const consider = (matches: boolean, end: number) => {
    if (matches && end <= title.length && best !== 2) best = endsWord(title, end) ? 2 : 3
  }
  consider(sameTail(title, start + i, word, i + 1), start + word.length - 1) // added
  consider(sameTail(title, start + i + 1, word, i), start + word.length + 1) // missing
  consider(sameTail(title, start + i + 1, word, i + 1), start + word.length) // replaced
  consider(
    title.charCodeAt(start + i) === word.charCodeAt(i + 1) && title.charCodeAt(start + i + 1) === word.charCodeAt(i)
      && sameTail(title, start + i + 2, word, i + 2),
    start + word.length,
  ) // swapped
  return best
}

function sameTail(title: string, at: number, word: string, from: number): boolean {
  for (let i = from; i < word.length; i++) if (title.charCodeAt(at + i - from) !== word.charCodeAt(i)) return false
  return true
}

const endsWord = (title: string, end: number) => end === title.length || title.charCodeAt(end) === 32
