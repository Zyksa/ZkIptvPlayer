import type { CatalogCategory, CatalogItem, CatalogSection, MediaKey, SearchQuery, SearchResult, SectionKind } from '@/contracts'
import { isInCategory } from './section'
import { foldText } from './text'

export interface SearchIndex {
  section: CatalogSection
  /** Folded titles, in the order of `section.orderByName`. */
  titles: string[]
  /** Where the name itself starts and ends in each title, see `nameIn`. */
  starts: Uint16Array
  ends: Uint16Array
  categories: { category: CatalogCategory; name: string; start: number; end: number }[]
}

export interface SearchOptions {
  /** Shown first among equally good results. */
  favorites?: Iterable<MediaKey>
  /** Folders to leave out, by kind. Ignored when the search is limited to one folder. */
  hidden?: Partial<Record<SectionKind, Iterable<string>>>
}

const KINDS: readonly SectionKind[] = ['live', 'movie', 'series']
const MIN_FUZZY_LENGTH = 5
const MIN_GLUED_LENGTH = 5
const NO_MATCH = -1

/** From the most to the least likely. */
const RANK = {
  /** "matrix" for "FR | Matrix (1999)". */
  exact: 0,
  /** "lion roi" for "Le Roi Lion", "tf 1" for "TF1 HD". */
  sameWords: 1,
  /** "matrix" for "Matrix Reloaded". */
  start: 2,
  /** "inter" for "Interstellar". */
  startOfWord: 3,
  /** "seigneur anneaux" for "Le Seigneur des anneaux". */
  almostWhole: 4,
  wholeWords: 5,
  startOfWords: 6,
  anywhere: 7,
} as const
const RANKS = 8
/** Letters that a title may have besides the words asked for, and still be mostly them. */
const FEW_LETTERS = 8

/** A content is hidden when all of its folders are. Without any folder, it always shows. */
export function isHidden({ categoryId, otherCategoryIds }: CatalogItem, hidden: ReadonlySet<string>): boolean {
  return hidden.has(categoryId) && (otherCategoryIds?.every((id) => hidden.has(id)) ?? true)
}

// ---------------------------------------------------------------- index

/** Folds, and writes in one way what comes in several: "Canal+" and "Canal Plus", "S.W.A.T." and "SWAT". */
function foldTitle(text: string): string {
  if (text.includes('+')) text = text.replace(/(\p{L}) ?\+/gu, '$1 plus ')
  if (text.includes('.')) text = text.replace(/(?<![\p{L}\d])\p{L}(?:\.\p{L})+(?![\p{L}\d])/gu, (initials) => initials.replaceAll('.', ''))
  return foldText(text)
}

/** "FR | ", "[EN] ", "|AR| ", "4K-FR - ", "VOSTFR : ". */
const TAG = '(?:[A-Z\\d]{2,4}|VOSTFR|MULTI|TRUEFRENCH|FRENCH)'
const TAGS_BEFORE = new RegExp(`^(?:[^\\p{L}\\d]*${TAG}(?:[\\s/&+-]+${TAG})*(?:\\s*[^\\p{L}\\d\\s'’.,&+/-]+|\\s+[-–]+(?=\\s))+\\s*){1,3}`, 'u')
/** The same without any separator: "VOSTFR Le Phare". Read on a folded title. */
const FOLDED_TAGS_BEFORE = /(?:(?:fr|vf|vff|vostfr|vost|multi|4k|uhd|fhd|hd) )+(?=.)/y
const TAGS_AFTER = new Set([
  '4k', '8k', 'uhd', 'fhd', 'hd', 'sd', 'hdr', 'hevc', 'h264', 'h265', 'x264', 'x265', '2160p', '1080p', '720p', '50fps', '60fps',
  'multi', 'vf', 'vff', 'vfq', 'vost', 'vostfr', 'fr', 'french', 'truefrench',
])

/**
 * Providers write "FR | Matrix (1999) 4K" where people type "matrix". Finds the name inside the folded title.
 * A wrong guess, as with "24 : Legacy", costs nothing: the whole title is always compared too.
 */
function nameIn(raw: string, folded: string, year: number | undefined): { start: number; end: number } {
  const before = TAGS_BEFORE.exec(raw)
  let start = before ? foldTitle(before[0]).length + 1 : 0
  if (start >= folded.length) start = 0
  FOLDED_TAGS_BEFORE.lastIndex = start
  start += FOLDED_TAGS_BEFORE.exec(folded)?.[0].length ?? 0

  const years = [String(year), /[([]((?:19|20)\d\d)[)\]]/.exec(raw)?.[1]]
  const isExtra = (word: string) => TAGS_AFTER.has(word) || years.includes(word)
  const endFrom = (from: number): number => {
    for (let end = folded.length; ;) {
      const space = folded.lastIndexOf(' ', end - 1)
      if (space <= from || !isExtra(folded.slice(space + 1, end))) return end
      end = space
    }
  }
  const end = endFrom(start)
  // "HEAT - 1995": what looked like a tag was the name.
  return start > 0 && isExtra(folded.slice(start, end)) ? { start: 0, end: endFrom(0) } : { start, end }
}

/** Works on any section, freshly parsed or read back from the cache. */
export function buildSearchIndex(section: CatalogSection): SearchIndex {
  const { items, orderByName } = section
  const titles = new Array<string>(orderByName.length)
  const starts = new Uint16Array(titles.length)
  const ends = new Uint16Array(titles.length)
  for (let i = 0; i < titles.length; i++) {
    const { title, year } = items[orderByName[i]]
    titles[i] = foldTitle(title)
    const { start, end } = nameIn(title, titles[i], year)
    starts[i] = start
    ends[i] = end
  }
  const categories = section.categories.map((category) => {
    const name = foldTitle(category.name)
    return { category, name, ...nameIn(category.name, name, undefined) }
  })
  return { section, titles, starts, ends, categories }
}

// ---------------------------------------------------------------- search

/**
 * Finds the titles that contain every word, in any order. `counts` covers all matches, `items` the best
 * `limitPerKind` ones. With a `kind`, the other kinds stay empty. `categoryId` only makes sense with a
 * `kind`, as two kinds can use the same category id; folders are then left out of the results.
 * When no title has every word, looser comparisons are tried one after the other, see `rankersFor`.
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
    const byRank = Array.from({ length: RANKS }, (): SearchResult['categories'] => [])
    for (const { kind, index, hidden } of searched) {
      for (const { category, name, start, end } of index.categories) {
        if (hidden.has(category.id)) continue
        const found = rank(name, start, end, undefined)
        if (found !== NO_MATCH) byRank[found].push({ kind, category })
      }
    }
    result.categories = byRank.flat()
  }

  let isExact = true
  for (const rank of rankersFor(query.text)) {
    const total = run(rank)
    if (result.categories.length === 0) findCategories(rank)
    if (total > 0) {
      result.approximate = !isExact
      break
    }
    isExact = false
  }
  return result
}

function searchTitles(
  { section, titles, starts, ends }: SearchIndex,
  rank: Ranker,
  { categoryId, limitPerKind }: SearchQuery,
  favorites: ReadonlySet<MediaKey>,
  hidden: ReadonlySet<string>,
): { count: number; items: CatalogItem[] } {
  const byRank = Array.from({ length: RANKS * 2 }, (): CatalogItem[] => [])
  let count = 0
  for (let i = 0; i < titles.length; i++) {
    const item = section.items[section.orderByName[i]]
    const found = rank(titles[i], starts[i], ends[i], item.year)
    if (found === NO_MATCH) continue
    if (categoryId !== undefined && !isInCategory(item, categoryId)) continue
    if (hidden.size > 0 && isHidden(item, hidden)) continue
    count++
    const isFavorite = favorites.size > 0 && favorites.has(`${item.kind}:${item.id}`)
    const list = byRank[found * 2 + (isFavorite ? 0 : 1)]
    if (list.length < limitPerKind) list.push(item)
  }
  return { count, items: byRank.flat().slice(0, Math.max(0, limitPerKind)) }
}

export type ResultGroup = SectionKind | 'folders'

/** Groups that have results, starting with the one whose first result is the closest to what was typed. */
export function groupsByRelevance({ text, items, categories }: SearchResult): ResultGroup[] {
  const rankers = [...rankersFor(text)]
  const distance = (title: string, year?: number) => {
    const folded = foldTitle(title)
    const { start, end } = nameIn(title, folded, year)
    const ranks = rankers.map((rank) => rank(folded, start, end, year))
    const first = ranks.findIndex((rank) => rank !== NO_MATCH)
    return first < 0 ? Infinity : first * RANKS + ranks[first]
  }
  const groups = KINDS.flatMap((kind): { group: ResultGroup; rank: number }[] => {
    const [first] = items[kind]
    return first ? [{ group: kind, rank: distance(first.title, first.year) }] : []
  })
  if (categories.length > 0) groups.push({ group: 'folders', rank: distance(categories[0].category.name) })
  return groups.sort((a, b) => a.rank - b.rank).map(({ group }) => group)
}

// ---------------------------------------------------------------- comparing

/** One of RANK, or NO_MATCH. `start` and `end` come from `nameIn`, `year` from the provider. */
type Ranker = (title: string, start: number, end: number, year: number | undefined) => number

/** Ignored when something else is typed: "Fast & Furious" has neither. */
const CONNECTORS = new Set(['and', 'et'])
/** What people add to a title, or what a provider leaves out of it. */
const OPTIONAL = new Set([
  ...CONNECTORS, ...TAGS_AFTER,
  'l', 'le', 'la', 'les', 'un', 'une', 'de', 'des', 'du', 'd', 'the', 'a', 'an', 'of', 'en',
  'film', 'films', 'serie', 'series', 'chaine', 'tv', 'saison', 'season', 'episode',
])
/** Typed as they are written before a title: "fr matrix". */
const TAGS = new Set([...TAGS_AFTER, 'en', 'us', 'uk', 'ar', 'es', 'it', 'pt', 'nl', 'tr'])
/** "rocky 4" for "Rocky IV", and the other way round. */
const SAME_NUMBER = new Map(['ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii']
  .flatMap((roman, i): [string, string][] => [[roman, String(i + 2)], [String(i + 2), roman]]))
const isYear = (word: string) => /^(?:19|20)\d\d$/.test(word)
const isNumber = (word: string) => /^\d+$/.test(word)
const isNumbered = (word: string | undefined) => word === 'saison' || word === 'season' || word === 'episode'

/** The comparisons to try, from the strictest: the next one only serves when the previous one finds no title. */
function* rankersFor(text: string): Generator<Ranker> {
  const typed = foldTitle(text).split(' ').filter(Boolean)
  if (typed.length === 0) return
  const words = without(typed, (word) => CONNECTORS.has(word))

  yield exactRanker(typed.join(' '), words)
  if (words.some(toleratesTypo)) yield fuzzyRanker(words)
  if (typed.join('').length >= MIN_GLUED_LENGTH) yield gluedRanker(typed.join(''))
  const essential = without(words, (word, i) => OPTIONAL.has(word) || isYear(word) || (isNumber(word) && isNumbered(words[i - 1])))
  // "Harry Potter 3" is called "Harry Potter et le Prisonnier d'Azkaban".
  const unnumbered = without(essential, (word) => /^\d\d?$/.test(word))
  let previous = words
  for (const fewer of [essential, unnumbered]) {
    if (fewer.length === previous.length) continue
    yield exactRanker(fewer.join(' '), fewer)
    if (fewer.some(toleratesTypo)) yield fuzzyRanker(fewer)
    previous = fewer
  }
}

/** Everything is kept when nothing would be left. */
function without(words: string[], isExtra: (word: string, index: number) => boolean): string[] {
  const kept = words.filter((word, i) => !isExtra(word, i))
  return kept.length > 0 ? kept : words
}

/** The year is often a separate piece of data: "dune 2021" has to find "Dune". */
function splitYear(words: string[]): { names: string[]; year: string | undefined } {
  const year = words.length > 1 ? words.filter(isYear).at(-1) : undefined
  return { names: year ? words.filter((word) => word !== year) : words, year }
}
const hasYear = (title: string, year: string, known: number | undefined) => title.includes(year) || known === Number(year)

function exactRanker(phrase: string, words: string[]): Ranker {
  const { names, year } = splitYear(words)
  const whole = createPhrase(phrase, words)
  const { bare, text } = whole
  const required = bare === text ? names : names.slice(1)
  const article = bare === text ? '' : names[0]
  // The language, the quality and the year are often apart from the name: "fr matrix 1999".
  const titleWords = without(names, (word) => TAGS.has(word))
  const name = titleWords.length === words.length ? null : createPhrase(titleWords.join(' '), titleWords)

  return (title, start, end, known) => {
    for (const word of required) {
      if (!title.includes(word) && !(isYear(word) && known === Number(word)) && !hasSameNumber(title, word)) return NO_MATCH
    }
    if (year && !hasYear(title, year, known)) return NO_MATCH
    // "the matrix" also finds "Matrix", but not everything with this word in it.
    if (article && !title.includes(article) && !startsWithWords(title, start, bare)) return NO_MATCH
    const rank = rankPhrase(whole, title, start, end)
    return name && rank > RANK.exact ? Math.min(rank, rankPhrase(name, title, start, end)) : rank
  }
}

const startsWithWords = (title: string, at: number, text: string) => title.startsWith(text, at) && endsWord(title, at + text.length)

interface Phrase {
  text: string
  /** Without its first article. */
  bare: string
  /** Without any space. */
  glued: string
  words: string[]
  /** Length of the words and of the spaces between them, without the first article. */
  length: number
  /** "rocky 4" is not the beginning of "Rocky 4K". */
  endsWithNumber: boolean
}

function createPhrase(text: string, words: string[]): Phrase {
  const unique = [...new Set(words)]
  const bare = text.slice(articleLength(text, 0))
  return { text, bare, glued: text.replaceAll(' ', ''), words: unique, length: unique.join(' ').length - (text.length - bare.length), endsWithNumber: / \d+$/.test(text) }
}

/** Length of "le ", "the " and the like at this place, unless nothing follows. */
function articleLength(text: string, at: number): number {
  const first = text.charCodeAt(at)
  if (first !== 108 && first !== 116) return 0 // l, t
  for (const article of ['le ', 'la ', 'les ', 'l ', 'the ']) {
    if (text.startsWith(article, at) && text.length > at + article.length) return article.length
  }
  return 0
}

/** For a title that contains all the words. */
function rankPhrase({ text, bare, glued, words, length, endsWithNumber }: Phrase, title: string, start: number, end: number): number {
  let best: number = RANKS
  for (const at of start === 0 ? [0] : [start, 0]) {
    if (!title.startsWith(text, at)) continue
    const stop = at + text.length
    if (stop === end || stop === title.length) return RANK.exact
    if (title.charCodeAt(stop) === 32) best = Math.min(best, RANK.start)
    else if (!endsWithNumber) best = Math.min(best, RANK.startOfWord)
  }
  const bareStart = start + articleLength(title, start)
  if ((bare !== text || bareStart !== start) && title.startsWith(bare, bareStart)) {
    const stop = bareStart + bare.length
    if (stop === end || stop === title.length) return RANK.sameWords
    if (title.charCodeAt(stop) === 32) best = Math.min(best, RANK.start)
    else if (bare === text && !endsWithNumber) best = Math.min(best, RANK.startOfWord)
  }
  if (best < RANKS) return best

  best = RANK.wholeWords
  for (const word of words) best = Math.max(best, rankWord(title, word))
  if (best === RANK.wholeWords) {
    const extra = end - bareStart - length
    return extra === 0 ? RANK.sameWords : extra <= FEW_LETTERS ? RANK.almostWhole : best
  }
  // Compared only when the lengths are close enough to be worth a copy.
  if (Math.abs(end - start - text.length) <= words.length + 2 && title.slice(start, end).replaceAll(' ', '') === glued) return RANK.sameWords
  return best
}

function hasSameNumber(title: string, word: string): boolean {
  const other = SAME_NUMBER.get(word)
  return other !== undefined && placeOf(title, other) === RANK.wholeWords
}

/** Best place of a word in a title that contains it, whichever way its number is written. */
function rankWord(title: string, word: string): number {
  const place = placeOf(title, word)
  return place !== RANK.wholeWords && hasSameNumber(title, word) ? RANK.wholeWords : place
}

/** "1" is not the beginning of "10". */
function placeOf(title: string, word: string): number {
  let best: number = RANK.anywhere
  for (let at = title.indexOf(word); at >= 0; at = title.indexOf(word, at + 1)) {
    if (at > 0 && title.charCodeAt(at - 1) !== 32) continue
    if (endsWord(title, at + word.length)) return RANK.wholeWords
    if (!isNumber(word)) best = RANK.startOfWords
  }
  return best
}

/** Ignores spaces: "beinsports1" for "beIN SPORTS 1". */
function gluedRanker(glued: string): Ranker {
  return (title, start, end) => {
    if (title.length < glued.length) return NO_MATCH
    const at = title.replaceAll(' ', '').indexOf(glued)
    if (at < 0) return NO_MATCH
    const name = title.slice(start, end).replaceAll(' ', '')
    return name === glued ? RANK.sameWords : name.startsWith(glued) ? RANK.startOfWord : RANK.anywhere
  }
}

const toleratesTypo = (word: string) => word.length >= MIN_FUZZY_LENGTH && !isNumber(word)

/** One typo per long word. Whole words come before beginnings of words. */
function fuzzyRanker(words: string[]): Ranker {
  const { names, year } = splitYear(words)
  const long = names.filter(toleratesTypo)
  const short = names.filter((word) => !toleratesTypo(word))
  const [first] = names
  const length = names.join(' ').length
  return (title, start, end, known) => {
    for (const word of short) if (!title.includes(word)) return NO_MATCH
    if (year && !hasYear(title, year, known)) return NO_MATCH
    let rank: number = RANK.wholeWords
    for (const word of long) {
      let best = NO_MATCH
      for (let at = 0; ;) {
        const found = compareWithTypo(title, at, word)
        if (found !== NO_MATCH && (best === NO_MATCH || found < best)) best = found
        if (best === RANK.wholeWords) break
        const space = title.indexOf(' ', at)
        if (space < 0) break
        at = space + 1
      }
      if (best === NO_MATCH) return NO_MATCH
      if (best > rank) rank = best
    }
    for (const word of short) rank = Math.max(rank, rankWord(title, word))
    if (rank !== RANK.wholeWords) return rank

    const bareStart = start + articleLength(title, start)
    for (const at of [start, bareStart]) if (Math.abs(end - at - length) <= long.length) return RANK.exact
    const startsHere = (at: number) => (toleratesTypo(first) ? compareWithTypo(title, at, first) === RANK.wholeWords : title.startsWith(`${first} `, at))
    return startsHere(start) || startsHere(bareStart) ? RANK.start : rank
  }
}

/**
 * Compares `word` with the text at `start`, with at most one letter missing, added, replaced or swapped
 * with the next one. Returns `wholeWords` when the text word ends there too, `startOfWords` when it goes on.
 * A missing letter can be a space, so "spiderman" finds "spider man".
 */
function compareWithTypo(title: string, start: number, word: string): number {
  let i = 0
  while (i < word.length && title.charCodeAt(start + i) === word.charCodeAt(i)) i++
  if (i === word.length) return endsWord(title, start + i) ? RANK.wholeWords : RANK.startOfWords

  let best = NO_MATCH
  const consider = (matches: boolean, end: number) => {
    if (matches && end <= title.length && best !== RANK.wholeWords) best = endsWord(title, end) ? RANK.wholeWords : RANK.startOfWords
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
