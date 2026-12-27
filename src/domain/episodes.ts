import type { CatalogEpisode, SavedMedia } from '@/contracts'

// The same episode is often listed several times, once per language or per quality.
const VERSION = /(?<![\p{L}\p{N}])(?:vf[fqi]?|vostfr|vost|vo|multi|truefrench|french|sd|hd|fhd|uhd|4k|\d{3,4}p)(?![\p{L}\p{N}])/giu

function versionOf(title: string): Set<string> {
  return new Set(title.toLowerCase().match(VERSION))
}

/** The one closest to the version named by `title`. The first one when the titles do not tell. */
function sameVersion(candidates: CatalogEpisode[], title: string): CatalogEpisode | undefined {
  const wanted = versionOf(title)
  const differences = (episode: CatalogEpisode) => {
    const version = versionOf(episode.title)
    return [...wanted].filter((tag) => !version.has(tag)).length + [...version].filter((tag) => !wanted.has(tag)).length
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

/**
 * What to watch after `media`, whether it is still in the list or was removed.
 * `episodes` is in order, seasons included. Everything that chains episodes goes through here.
 */
export function nextEpisode(episodes: readonly CatalogEpisode[], media: SavedMedia): CatalogEpisode | undefined {
  // Some providers give the same number to a whole season: there, only the order of the list counts.
  const isNumbered = (season: number) => new Set(episodes.filter((episode) => episode.season === season).map(({ number }) => number)).size > 1
  const isAfter = ({ season, number }: CatalogEpisode, than: { season?: number; number?: number }) =>
    season > (than.season ?? 0) || (season === than.season && number > (than.number ?? 0))

  const found = findEpisode(episodes, media)
  const next = found
    ? episodes.slice(episodes.indexOf(found) + 1).find((episode) => !isNumbered(found.season) || isAfter(episode, found))
    : episodes.find((episode) => isAfter(episode, { season: media.season, number: media.episode }))
  if (!next || !isNumbered(next.season)) return next
  return sameVersion(episodes.filter(({ season, number }) => season === next.season && number === next.number), media.title)
}
