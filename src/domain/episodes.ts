import type { CatalogEpisode, SavedMedia } from '@/contracts'
import { foldText } from './text'

// The same episode is often listed several times, once per language or per quality.
const VERSION = /(?<![\p{L}\p{N}])(?:vf[fqi]?|vostfr|vost|vo|multi|truefrench|french|sd|hd|fhd|uhd|4k|\d{3,4}p)(?![\p{L}\p{N}])/giu

interface Name {
  /** What is left of the title without its version. Empty when it only gave the number of the episode. */
  subject: string
  version: Set<string>
  language: 'dubbed' | 'original' | undefined
}

function nameOf(title: string): Name {
  const version = new Set(title.toLowerCase().match(VERSION))
  const has = (word: RegExp) => [...version].some((tag) => word.test(tag))
  return {
    subject: foldText(title.replace(VERSION, ' ')).replace(/^episode \d+$/, ''),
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

function splitBy(episodes: readonly CatalogEpisode[], field: 'season' | 'number'): CatalogEpisode[][] {
  const parts = new Map<number, CatalogEpisode[]>()
  for (const episode of episodes) {
    const part = parts.get(episode[field])
    if (part) part.push(episode)
    else parts.set(episode[field], [episode])
  }
  return [...parts.values()]
}

/** The list in order, with the versions of an episode together. */
function groupVersions(episodes: readonly CatalogEpisode[]): CatalogEpisode[][] {
  return splitBy(episodes, 'season').flatMap((season) => {
    const numbers = splitBy(season, 'number')
    // Some providers give the same number to a whole season: there, only the order of the list counts.
    if (numbers.length === 1) return season.map((episode) => [episode])
    return numbers.flatMap((entries) => {
      if (entries.length === 1) return [entries]
      // One number for "Finale, partie 1" and "Finale, partie 2": two episodes, not two versions of one.
      const groups: { name: Name; versions: CatalogEpisode[] }[] = []
      for (const episode of entries) {
        const name = nameOf(episode.title)
        const group = groups.find((known) => known.name.subject === name.subject)
          ?? groups.find((known) => !known.name.subject || !name.subject || speaksAnother(known.name, name))
        if (group) group.versions.push(episode)
        else groups.push({ name, versions: [episode] })
      }
      return groups.map(({ versions }) => versions)
    })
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
