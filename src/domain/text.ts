const LIGATURES: Record<string, string> = { œ: 'oe', æ: 'ae', ß: 'ss', ø: 'o', ł: 'l', đ: 'd', ð: 'd', ı: 'i' }

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }

/** Many panels store texts escaped for a web page: "Tom &amp; Jerry". Decoded once, so what was meant literally stays. */
export function decodeEntities(text: string): string {
  // Almost no title has one, and there can be 200,000 of them.
  if (!text.includes('&')) return text
  return text.replace(/&(?:(amp|quot|apos|lt|gt)|#0*39|#x0*27);/gi, (_, name?: string) => ENTITIES[name?.toLowerCase() ?? 'apos'])
}

/** One line, single spaces, no control characters, at most `max` characters, HTML entities decoded. */
export function cleanLine(text: string, max = 300): string {
  // Providers can send megabytes in a title: cut before the replacement, then again after it.
  const line = decodeEntities(text.length > max * 4 ? text.slice(0, max * 4) : text).replace(/[\s\p{Cc}]+/gu, ' ').trim()
  return line.length > max ? line.slice(0, max).trimEnd() : line
}

/**
 * Search form of a text: lower case, no accents, words separated by one space.
 * "Spider-Man : l'Été" gives "spider man l ete"; "ᴴᴰ" gives "hd".
 */
export function foldText(text: string): string {
  // Most titles are plain ASCII, and Unicode normalization is the slow part.
  if (!/[^\x00-\x7f]/.test(text)) return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  return text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}+/gu, '')
    .replace(/[œæßøłđðı]/g, (letter) => LIGATURES[letter])
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Year written at the end of a title: "Heat (1995)", "Heat - 1995". */
export function yearInTitle(title: string): number | undefined {
  const match = /[([\-–] ?((?:19|20)\d\d)[)\]]?$/.exec(title)
  return match ? Number(match[1]) : undefined
}

/** `value` when it is an absolute web address of reasonable length. */
export function webUrl(value: string): string | undefined {
  const url = value.trim()
  return url.length <= 2_048 && /^https?:\/\/[^\s/]/i.test(url) ? url : undefined
}
