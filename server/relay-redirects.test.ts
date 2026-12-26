// Redirects to a closer place than the provider. The test servers are all on this
// computer: here, 127.0.0.1 counts as a public address.

import { once } from 'node:events'
import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { networkInterfaces } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { reachOf } from './reach.mjs'
import { relayCatalog } from './relay.mjs'

vi.mock('./reach.mjs', async (importActual) => {
  const actual = await importActual<typeof import('./reach.mjs')>()
  return { ...actual, reachOf: (address: string | undefined) => (address === '127.0.0.1' ? 0 : actual.reachOf(address)) }
})

const ipv6 = Object.values(networkInterfaces()).flat().some((entry) => entry?.address === '::1')
const servers: Server[] = []
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.close()
    server.closeAllConnections()
  }
})

async function listen(listener: RequestListener, host = '127.0.0.1', port = 0) {
  const server = createServer(listener).listen(port, host)
  servers.push(server)
  await once(server, 'listening')
  return (server.address() as AddressInfo).port
}

/** Status and text the browser gets. */
async function relay(target: string) {
  const port = await listen((_, res) => {
    relayCatalog(new URL(target), res).catch((error) => res.writeHead(599).end(error.code))
  })
  const response = await fetch(`http://127.0.0.1:${port}`)
  return [response.status, await response.text()]
}

describe('reachOf', () => {
  it('tells the internet from the home network and from this computer', () => {
    const classes = [
      ['93.184.216.34', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '::ffff:93.184.216.34', undefined, 'not an address'],
      ['192.168.1.10', '10.0.0.1', '172.31.0.1', '100.64.0.1', 'fd00::1', '::ffff:192.168.1.10', '::ffff:c0a8:10a'],
      ['127.9.9.9', '0.0.0.0', '169.254.169.254', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'ff02::1', '::ffff:127.0.0.2', '::ffff:7f00:2'],
    ]
    classes.forEach((addresses, reach) => {
      for (const address of addresses) expect(reachOf(address), address).toBe(reach)
    })
  })
})

describe('a redirect of a public provider', () => {
  it('is followed to another public address, given as a number or as a name', async () => {
    const cdn = await listen((_, res) => res.end('catalog'))
    for (const host of ['127.0.0.1', 'localhost']) {
      const provider = await listen((_, res) => res.writeHead(302, { Location: `http://${host}:${cdn}/` }).end())
      expect(await relay(`http://127.0.0.1:${provider}`), host).toEqual([200, 'catalog'])
    }
  })

  it.runIf(ipv6)('never reaches a service of this computer, whatever the form of the address', async () => {
    const requests: string[] = []
    const router = await listen((req, res) => { requests.push(String(req.headers.host)); res.end('router page') }, '::1')
    const mapped = await listen((req, res) => { requests.push(String(req.headers.host)); res.end('router page') }, '127.0.0.2')
    const targets = [`[::1]:${router}`, `localhost:${router}`, `127.0.0.2:${mapped}`, `2130706434:${mapped}`, `[::ffff:127.0.0.2]:${mapped}`]
    for (const target of targets) {
      const provider = await listen((_, res) => res.writeHead(302, { Location: `http://${target}/` }).end())
      expect(await relay(`http://127.0.0.1:${provider}`), target).toEqual([599, 'unreachable'])
    }
    expect(requests).toEqual([])
  })
})

describe('a provider the user entered on this computer', () => {
  it.runIf(ipv6)('may redirect to this computer', async () => {
    const other = await listen((_, res) => res.end('catalog'), '::1')
    const provider = await listen((_, res) => res.writeHead(302, { Location: `http://localhost:${other}/` }).end(), '::1')
    expect(await relay(`http://[::1]:${provider}`)).toEqual([200, 'catalog'])
  })
})
