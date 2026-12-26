import { hashText } from '@/domain/ids'

/** Colours in media.css: data-tone="0" to "10". */
const TONES = 11
/** Shapes in media.css: data-shape="0" to "4". */
const SHAPES = 5

/** "FR | ", "|FR| ", "FR - ": the country comes first in most lists. Capitals only: "Ça - " is a title. */
const COUNTRY = /^[^\p{L}\p{N}]*\p{Lu}{2,3}(?:\s*[|:┃│]|\s+[-–]\s)\s*/u
/** "4K-HDR - " */
const QUALITY_PREFIX = /^[^\p{L}\p{N}]*(?:(?:[48]k|u?hd|fhd|hdr\d*|hevc)[\s-]*)+(?:[|:┃│]|[-–]\s)\s*/iu
const BRACKETS = /\[[^\]]*\]|\([^)]*\)/g
const QUALITY = /^(?:[48]k|u?hd|fhd|sd|hdr\d*|hevc|[hx]26[45]|\d{3,4}p|multi|vf[fiq]?|vo|vost(?:fr)?|truefrench)$/i
const SMALL_WORDS = new Set(['le', 'la', 'les', 'l', 'un', 'une', 'des', 'du', 'de', 'd', 'et', 'the', 'a', 'an', 'of', 'and'])
/** Letters of these scripts join: two initials side by side would read as a word. */
const JOINED = /[\p{Script=Arabic}\p{Script=Syriac}]/u

function wordsOf(title: string): string[] {
  let text = title.normalize('NFC').replace(BRACKETS, ' ')
  for (const prefix of [COUNTRY, QUALITY_PREFIX, COUNTRY]) {
    const rest = text.replace(prefix, '')
    if (/[\p{L}\p{N}]/u.test(rest)) text = rest
  }
  const words = text.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? []
  const useful = words.filter((word) => !QUALITY.test(word))
  return useful.length > 0 ? useful : words
}

const firstLetter = (word: string) => (/^.\p{M}*/u.exec(word)?.[0] ?? '').toLocaleUpperCase('fr')

/** One to five characters that stand for the title: "SA", "1917", "TF1", "BS1". Empty when it has no letter. */
export function initialsOf(title: string, kind: 'poster' | 'logo'): string {
  const words = wordsOf(title)
  const strong = words.filter((word) => !SMALL_WORDS.has(word.toLowerCase()))
  const [first, second] = strong.length > 0 ? strong : words
  if (!first) return ''
  if (JOINED.test(first)) return firstLetter(first.length > 3 ? first.replace(/^ال/, '') : first)
  if (/^\d{1,4}$/.test(first)) return first
  if (kind === 'poster') return firstLetter(first) + (second ? firstLetter(second) : '')
  if (!second) return first.length <= 5 ? first : firstLetter(first)
  // "beIN SPORTS 1" and "beIN SPORTS 2" follow each other in the list: the number tells them apart.
  const number = strong.slice(2).find((word) => /^\d{1,2}$/.test(word)) ?? ''
  return firstLetter(first) + (/^\d{1,2}$/.test(second) ? second : firstLetter(second)) + number
}

/** Always the same for a title, whatever its quality or country tags. */
export function lookOf(title: string): { tone: number; shape: number } {
  const hash = Number.parseInt(hashText(wordsOf(title).join(' ').toLowerCase()), 36)
  return { tone: hash % TONES, shape: Math.floor(hash / TONES) % SHAPES }
}
