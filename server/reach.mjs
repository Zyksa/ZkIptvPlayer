// @ts-check
// How close to the user an address is. A provider on the internet must not make
// ZkPlayer read a page of the home network, or of another program of this computer.

import { BlockList, isIP } from 'node:net'

/** Also finds an IPv4 address written as an IPv6 one, `::ffff:127.0.0.1`. @param {[string, number][]} subnets */
function createList(subnets) {
  const list = new BlockList()
  for (const [address, prefix] of subnets) list.addSubnet(address, prefix, isIP(address) === 6 ? 'ipv6' : 'ipv4')
  return list
}

const THIS_COMPUTER = createList([
  ['0.0.0.0', 8], ['127.0.0.0', 8], ['169.254.0.0', 16], ['224.0.0.0', 3],
  ['::', 127], ['fe80::', 10], ['ff00::', 8],
])
const HOME_NETWORK = createList([
  ['10.0.0.0', 8], ['100.64.0.0', 10], ['172.16.0.0', 12], ['192.168.0.0', 16],
  ['fc00::', 7],
])

/** @param {string | undefined} address @returns {0 | 1 | 2} Internet, home network, this computer. */
export function reachOf(address = '') {
  const version = isIP(address)
  if (version === 0) return 0
  const family = version === 6 ? 'ipv6' : 'ipv4'
  return THIS_COMPUTER.check(address, family) ? 2 : HOME_NETWORK.check(address, family) ? 1 : 0
}
