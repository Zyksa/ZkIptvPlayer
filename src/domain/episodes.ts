import type { CatalogEpisode, SavedMedia } from '@/contracts'
import { foldText } from './text'

// The same episode is often listed several times, once per language or per quality.
const VERSION = /(?<![\p{L}\p{N}])(?:vf[fqi]?|vostfr|vost|vo|multi|truefrench|french|sd|hd|fhd|uhd|4k|\d{3,4}p)(?![\p{L}\p{N}])/giu

// "Finale, partie 1" and "Finale, partie 2" are two episodes, even under the same number.
const PART = /(?<![\p{L}\p{N}])(?:partie|part|pt)[ .]*(\d{1,2}|i{1,3})(?![\p{L}\p{N}])/iu

interface Name {
  version: Set<string>
  language: 'dubbed' | 'original' | undefined
}

function nameOf(title: string): Name {
  const version = new Set(title.toLowerCase().match(VERSION))
  const has = (word: RegExp) => [...version].some((tag) => word.test(tag))
  return {
    version,
    language: has(/^vo/) ? 'original' : has(/^vf|french/) ? 'dubbed' : undefined,
  }
}

const speaksAnother = (a: Name, b: Name) => a.language !== undefined && b.language !== undefined && a.language !== b.language

/** The one closest to the version named by `title`, the language first. The first one when the titles do not tell. */
function sameVersion(candidates: readonly CatalogEpisode[], title: string): CatalogEpisode | undefined {
  if (candidates.length < 2) return candidates[0]
  const wanted = nameOf(title)
  const differences = (episode: CatalogEpisode) => {
    const name = nameOf(episode.title)
    return (speaksAnother(name, wanted) ? 10 : 0)
      + [...wanted.version].filter((tag) => !name.version.has(tag)).length
      + [...name.version].filter((tag) => !wanted.version.has(tag)).length
  }
  const [first, ...others] = candidates
  return others.reduce((best, other) => (differences(other) < differences(best) ? other : best), first)
}

/** The episode in the list, even if the provider gave it another id since. */
export function findEpisode(episodes: readonly CatalogEpisode[], media: SavedMedia): CatalogEpisode | undefined {
  const sameId = episodes.find(({ id }) => id === media.id)
  if (sameId) return sameId
  const sameNumber = episodes.filter(({ season, number }) => season === media.season && number === media.episode)
  return sameNumber.find(({ title }) => title === media.title) ?? sameVersion(sameNumber, media.title)
}

function splitBy(episodes: readonly CatalogEpisode[], keyOf: (episode: CatalogEpisode) => unknown): CatalogEpisode[][] {
  const groups = new Map<unknown, CatalogEpisode[]>()
  for (const episode of episodes) {
    const key = keyOf(episode)
    const group = groups.get(key)
    if (group) group.push(episode)
    else groups.set(key, [episode])
  }
  return [...groups.values()]
}

function partOf({ title }: CatalogEpisode): number {
  const part = PART.exec(title)?.[1]
  return part === undefined ? 0 : Number(part) || part.length
}

/** Versions share a number. Only two titles that name different parts are two episodes. */
function groupNumbered(versions: CatalogEpisode[]): CatalogEpisode[][] {
  const parts = new Set(versions.map(partOf).filter((part) => part > 0))
  return parts.size > 1 ? splitBy(versions, partOf) : [versions]
}

/** Without a useful number, only neighbours with one title in two languages are one episode. */
function groupUnnumbered(season: readonly CatalogEpisode[]): CatalogEpisode[][] {
  const subjectOf = ({ title }: CatalogEpisode) => foldText(title.replace(VERSION, ' '))
  const groups: CatalogEpisode[][] = []
  for (const episode of season) {
    const last = groups.at(-1)
    const isVersion = last && subjectOf(last[0]) === subjectOf(episode) && last.every((known) => speaksAnother(nameOf(known.title), nameOf(episode.title)))
    if (isVersion) last.push(episode)
    else groups.push([episode])
  }
  return groups
}

/** The list in order, with the versions of an episode together. */
function groupVersions(episodes: readonly CatalogEpisode[]): CatalogEpisode[][] {
  return splitBy(episodes, ({ season }) => season).flatMap((season) => {
    const numbers = splitBy(season, ({ number }) => number)
    // Some providers give the same number to a whole season: there, the order of the list counts.
    if (numbers.length === 1) return groupUnnumbered(season)
    return numbers.flatMap(groupNumbered)
  })
}

/**
 * What to watch after `media`, whether it is still in the list or was removed: each episode once, in the
 * version of `media` whenever it exists. `episodes` is in order, seasons included.
 * Everything that chains episodes goes through here.
 */
export function followingEpisodes(episodes: readonly CatalogEpisode[], media: SavedMedia, max = Infinity): CatalogEpisode[] {
  const groups = groupVersions(episodes)
  const found = findEpisode(episodes, media)
  const { season = 0, episode = 0 } = media
  const start = found
    ? groups.findIndex((versions) => versions.includes(found)) + 1
    : groups.findIndex(([first]) => first.season > season || (first.season === season && first.number > episode))
  if (start < 0) return []
  return groups.slice(start, start + max).map((versions) => sameVersion(versions, media.title)!)
}

export const nextEpisode = (episodes: readonly CatalogEpisode[], media: SavedMedia): CatalogEpisode | undefined =>
  followingEpisodes(episodes, media, 1)[0]
