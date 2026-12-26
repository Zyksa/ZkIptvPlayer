import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CatalogSection } from '@/contracts'
import { FakeBrowser } from './test-support'

const section = (kind: CatalogSection['kind'], title = 'A'): CatalogSection => ({
  kind,
  items: [{ id: '1', kind, title, categoryId: '1' }],
  categories: [{ id: '1', name: 'Tout', count: 1 }],
  orderByName: new Uint32Array([0]),
  fetchedAt: 1,
})
const playlist = { kind: 'm3u', url: 'http://tv.example/a.m3u' } as const

let browser: FakeBrowser
beforeEach(() => { browser = new FakeBrowser() })

describe('catalog cache', () => {
  it('returns the sections of one account only', async () => {
    const { storage, catalogs } = browser.open()
    const first = storage.saveAccount(playlist, { remember: true })
    const second = storage.saveAccount({ ...playlist, url: 'http://tv.example/b.m3u' }, { remember: true })
    expect(await catalogs.write(first.id, section('live'))).toBe(true)
    await catalogs.write(first.id, section('movie'))
    await catalogs.write(second.id, section('live', 'B'))
    expect(await catalogs.read(first.id)).toEqual({ live: section('live'), movie: section('movie') })
    await catalogs.delete(first.id)
    expect(await catalogs.read(first.id)).toBeNull()
    expect(await catalogs.read(second.id)).toEqual({ live: section('live', 'B') })
  })

  it('ignores a damaged section', async () => {
    const { storage, catalogs } = browser.open()
    const { id } = storage.saveAccount(playlist, { remember: true })
    await catalogs.write(id, section('live'))
    browser.catalogs.values.set(`${id}/movie`, { ...section('movie'), orderByName: new Uint32Array(5) })
    browser.catalogs.values.set(`${id}/series`, 'x')
    expect(await catalogs.read(id)).toEqual({ live: section('live') })
  })

  it('leaves no playlist behind when the user signs out during a refresh', async () => {
    const { storage, catalogs } = browser.open()
    const { id } = storage.saveAccount(playlist, { remember: true })
    const before = catalogs.write(id, section('live'))
    storage.forgetSecrets(id)
    const after = catalogs.write(id, section('movie'))
    await Promise.all([before, after])
    await catalogs.delete('none')
    expect(browser.catalogs.values.size).toBe(0)
  })

  it('removes orphans at startup, for example after a crash during a sign-out', async () => {
    const { storage, catalogs } = browser.open()
    const { id } = storage.saveAccount(playlist, { remember: true })
    await catalogs.write(id, section('live'))
    browser.catalogs.values.set('gone/live', section('live'))
    await browser.open().catalogs.delete('none')
    expect([...browser.catalogs.values.keys()]).toEqual([`${id}/live`])
  })

  it('reports a refused write without throwing', async () => {
    const { storage, catalogs, onStorageProblem } = browser.open()
    const problem = vi.fn()
    onStorageProblem(problem)
    const { id } = storage.saveAccount(playlist, { remember: true })
    browser.catalogs.failure = new DOMException('quota', 'QuotaExceededError')
    expect(await catalogs.write(id, section('live'))).toBe(false)
    expect(await catalogs.read(id)).toBeNull()
    expect(problem).toHaveBeenCalledExactlyOnceWith({ target: 'catalog', reason: 'full' })
  })
})
