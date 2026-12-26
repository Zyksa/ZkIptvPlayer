import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createWebPlatform } from '@/platform/web'
import { createApiHandler } from '../../server/api.mjs'
import { PASSWORD, startFakeProvider } from '../../tests/fixtures/fake-provider.mjs'
import { createSimulatedVlc } from '../../tests/fixtures/simulated-vlc.mjs'

/** The web platform on the real local API, in front of the fake provider. */
export async function startTestPlatform(options: { slowMs?: number } = {}) {
  const provider = await startFakeProvider(options)
  const vlc = createSimulatedVlc()
  const handleApi = createApiHandler({ vlc, onQuit: () => undefined })
  const server = createServer((req, res) => { void handleApi(req, res) }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    provider,
    origin,
    platform: createWebPlatform({ origin }),
    xtream: (username: string, password = PASSWORD) => ({ kind: 'xtream' as const, server: provider.url, username, password }),
    link: (username: string) => ({ kind: 'm3u' as const, url: `${provider.url}/get.php?username=${username}&password=${PASSWORD}&type=m3u_plus` }),
    playlist: (username: string) => ({ kind: 'm3u' as const, url: `${provider.url}/playlist/${username}.m3u?token=t1` }),
    /** What the provider was asked by an account. */
    actions: (username: string) => provider.requests.filter((request) => request.username === username).map(({ action }) => action),
    async close() {
      vlc.dispose()
      server.close()
      server.closeAllConnections()
      await provider.close()
    },
  }
}
export type TestPlatform = Awaited<ReturnType<typeof startTestPlatform>>
