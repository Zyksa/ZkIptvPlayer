import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CatalogSection } from '@/contracts'
import { parseM3u } from '@/domain/m3u'
import { FakeCatalogs } from '@/storage/test-support'
import { createCatalogWorker } from './catalog-client'
import { fakeWorkerClass } from './test-support'

let catalogs: FakeCatalogs
beforeEach(() => {
  catalogs = new FakeCatalogs()
  vi.stubGlobal('Worker', fakeWorkerClass(catalogs))
})

const playlist = ['#EXTM3U', ...Array.from({ length: 12_001 }, (_, i) => [
  `#EXTINF:-1 group-title="Films",Film ${i}\nhttp://a/${i}.mkv`,
  `#EXTINF:-1 group-title="Séries",Série ${i % 7} S01E${i}\nhttp://a/s/${i}.mkv`,
].join('\n'))].join('\n')

describe('catalog worker', () => {
  it('gives whole sections back, although they travel in pieces, and reads them again from the cache', async () => {
    const worker = createCatalogWorker()
    const bytes = new TextEncoder().encode(playlist).buffer as ArrayBuffer
    const sections = await worker.parsePlaylist(bytes, [])
    expect(bytes.byteLength, 'the bytes are transferred, not copied').toBe(0)
    const { fetchedAt } = sections.movie
    const expected = parseM3u(playlist, { fetchedAt })
    expect(sections.movie).toEqual(expected.movie)
    expect(sections.series).toEqual(expected.series)

    expect(await worker.writeCache('a', ['live', 'movie', 'series'])).toBe(true)
    worker.dispose()
    const next = createCatalogWorker()
    const read: CatalogSection[] = []
    await next.readCache('a', (section) => read.push(section))
    expect(read.map(({ kind }) => kind)).toEqual(['live', 'movie', 'series'])
    expect(read[2]).toEqual(sections.series)
    expect((await next.search({ text: 'film 12000', limitPerKind: 5 }, { favorites: [], hidden: { live: [], movie: [], series: [] } })).counts.movie).toBe(1)
    next.dispose()
  })

  it('never leaves a request without an answer', async () => {
    const stopped = createCatalogWorker()
    const pending = stopped.readCache('a', () => undefined)
    stopped.dispose()
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' })
    await expect(stopped.writeCache('a', [])).rejects.toMatchObject({ code: 'cancelled' })

    let broken: { onerror: () => void } | undefined
    vi.stubGlobal('Worker', class {
      onerror = () => undefined
      constructor() { broken = this }
      postMessage() { /* the script never loaded */ }
      terminate() { /* nothing to stop */ }
    })
    const worker = createCatalogWorker()
    const lost = worker.parsePlaylist(new ArrayBuffer(1), [])
    broken!.onerror()
    await expect(lost).rejects.toMatchObject({ code: 'unknown' })
    await expect(worker.readCache('a', () => undefined)).rejects.toMatchObject({ code: 'unknown' })
  })
})
