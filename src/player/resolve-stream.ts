import { AppError, type CatalogEpisode, type CatalogItem, type CatalogStore, type MovieDetail, type SavedMedia } from '@/contracts'
import { resolveStreamUrl } from '@/provider'
import { activeAccount } from '@/stores/account-data'
import type { ResolvedStream } from './types'

/** The details only help to choose the best way of playing: they are not worth a longer wait. */
const DETAIL_LIMIT_MS = 1_000

type Details = Pick<CatalogStore, 'itemById' | 'movieDetail' | 'seriesDetail'>

async function findEpisode(catalog: Details, { seriesId, id }: SavedMedia, signal: AbortSignal): Promise<CatalogEpisode | undefined> {
  if (!seriesId) return undefined
  const { seasons } = await catalog.seriesDetail(seriesId, signal)
  return seasons.flatMap((season) => season.episodes).find((episode) => episode.id === id)
}

/** Address of a content, with what the provider says about it. Throws an AppError. */
export async function resolveStream(catalog: Details, media: SavedMedia): Promise<ResolvedStream> {
  const account = activeAccount.value
  if (!account) throw new AppError('cancelled')

  let source: CatalogItem | CatalogEpisode | undefined
  let movie: MovieDetail | undefined
  const signal = AbortSignal.timeout(DETAIL_LIMIT_MS)
  if (media.kind === 'episode') {
    source = await findEpisode(catalog, media, signal).catch(() => undefined)
  } else if (media.kind !== 'series') {
    source = catalog.itemById(media.kind, media.id)
    if (media.kind === 'movie') movie = await catalog.movieDetail(media.id, signal).catch(() => undefined)
  }

  const duration = movie?.durationSec ?? (source && 'durationSec' in source ? source.durationSec : undefined)
  return {
    url: resolveStreamUrl(account, media, source),
    ...(movie?.videoCodec ? { videoCodec: movie.videoCodec } : {}),
    ...(movie?.audioCodec ? { audioCodec: movie.audioCodec } : {}),
    ...(duration ? { duration } : {}),
  }
}
