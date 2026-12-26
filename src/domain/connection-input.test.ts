import { describe, expect, it } from 'vitest'
import { parseConnectionInput, parsePlaylistUrl, parseServerAddress, parseXtreamLink } from './connection-input'

const xtream = (server: string, username = 'demo', password = 'zk-secret') => ({ kind: 'xtream', server, username, password })

describe('parseConnectionInput', () => {
  it.each([
    'http://tv.example:8080/get.php?username=demo&password=zk-secret&type=m3u_plus&output=ts',
    '  http://tv.example:8080/get.php?username=demo&password=zk-secret \n',
    'tv.example:8080/get.php?username=demo&password=zk-secret',
    'http://tv.example:8080/player_api.php?password=zk-secret&username=demo',
    'http://tv.example:8080/get.php?username=demo&amp;password=zk-secret&amp;type=m3u',
    'Bonjour, voici votre lien : http://tv.example:8080/get.php?username=demo&password=zk-secret. Bonne soirée !',
  ])('recognizes the provider link in "%s"', (input) => {
    expect(parseConnectionInput(input)).toEqual(xtream(input.startsWith('tv.') ? 'tv.example:8080' : 'http://tv.example:8080'))
  })

  it.each([
    ['Serveur : http://tv.example:8080\nIdentifiant : demo\nMot de passe : zk-secret'],
    ['URL: http://tv.example:8080/ Username: demo Password: zk-secret'],
    ['Bonjour,\n*Host* : http://tv.example:8080\n*User*: demo\n*Pass*: zk-secret\nMerci'],
    ['🌐 Portail ➜ http://tv.example:8080\n👤 Login ➜ demo\n🔑 MDP ➜ zk-secret'],
    ["Serveur\nhttp://tv.example:8080\nNom d'utilisateur\ndemo\nMot de passe\nzk-secret"],
    ['Voici : http://tv.example:8080\nuser = demo\npass = zk-secret'],
    ['DNS: http://tv.example\nPort: 8080\nUtilisateur: demo\u200b\nMot de passe:\u00a0zk-secret'],
    ['M3U: http://tv.example/list.m3u\nServer: http://tv.example:8080\nUser: demo\nPassword: zk-secret'],
    ['http://tv.example:8080 demo zk-secret'],
  ])('reads the message %j', (message) => {
    expect(parseConnectionInput(message)).toEqual(xtream('http://tv.example:8080'))
  })

  it('keeps a missing scheme missing', () => {
    expect(parseConnectionInput('Serveur: tv.example Port: 8080 Identifiant: demo Mot de passe: zk-secret')).toEqual(xtream('tv.example:8080'))
  })

  it.each([
    ['https://tv.example/playlist/demo.m3u?token=abc', 'https://tv.example/playlist/demo.m3u?token=abc'],
    ['tv.example/liste.m3u8', 'http://tv.example/liste.m3u8'],
    ['https://court.example/x7Yz', 'https://court.example/x7Yz'],
    ['Aide : https://shop.example/aide et votre liste : https://tv.example/a.m3u.', 'https://tv.example/a.m3u'],
  ])('recognizes the playlist in "%s"', (input, url) => {
    expect(parseConnectionInput(input)).toEqual({ kind: 'm3u', url })
  })

  it.each([
    '', '   ', 'bonjour', 'Bonjour, quel est mon mot de passe ?', 'http://tv.example:8080', 'tv.example:8080',
    'http://tv.example/get.php?username=demo', 'ftp://tv.example/a.m3u', 'javascript:alert(1)',
    'Identifiant : demo\nMot de passe : zk-secret', 'Serveur : http://tv.example\nIdentifiant : demo',
    'Identifiant\nMot de passe\nServeur\nhttp://tv.example', 'Adresse : 12 rue du Port\nLogin : demo\nPass : x',
  ])('finds nothing usable in %j', (input) => {
    expect(parseConnectionInput(input)).toBeNull()
  })
})

describe('address fields', () => {
  it('cleans a server address', () => {
    expect(parseServerAddress(' http://tv.example:8080/ ')).toBe('http://tv.example:8080')
    expect(parseServerAddress('tv.example:8080//')).toBe('tv.example:8080')
    expect(parseServerAddress('https://tv.example/iptv/')).toBe('https://tv.example/iptv')
    expect(parseServerAddress('http://tv.example/iptv/get.php?username=a&password=b')).toBe('http://tv.example/iptv')
    expect(parseServerAddress('192.168.1.10:8080')).toBe('192.168.1.10:8080')
  })

  it('refuses what is not a server address', () => {
    for (const input of ['', 'serveur', 'tv example', 'ftp://tv.example', 'http://me:pw@tv.example', 'http://']) {
      expect(parseServerAddress(input), input).toBeNull()
    }
  })

  it('reads a provider link and a playlist address on their own', () => {
    expect(parseXtreamLink('http://tv.example/iptv/get.php?username=me%40mail.fr&password=p%2Fw')).toEqual(xtream('http://tv.example/iptv', 'me@mail.fr', 'p/w'))
    expect(parseXtreamLink('http://tv.example/a.m3u')).toBeNull()
    expect(parsePlaylistUrl('tv.example/a.m3u')).toBe('http://tv.example/a.m3u')
    expect(parsePlaylistUrl('http://tv.example')).toBeNull()
  })
})
