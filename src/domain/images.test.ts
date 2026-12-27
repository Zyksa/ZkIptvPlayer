import { describe, expect, it } from 'vitest'
import { accountSecrets, containsSecret, safeImageUrl } from './images'

describe('safeImageUrl', () => {
  it('accepts public web addresses', () => {
    for (const url of ['https://img.example/a.jpg', 'http://8.8.8.8/a.png', 'http://[2606:4700::1]/a.png', 'http://172.32.0.1/a.png', 'http://100.128.0.1/a.png']) {
      expect(safeImageUrl(url), url).toBe(url)
    }
  })

  it.each([
    'http://localhost/a', 'http://localhost.:14221/a', 'http://app.localhost/a', 'http://127.0.0.1/a', 'http://127.0.0.1./a', 'http://127.1/a',
    'http://2130706433/a', 'http://0x7f.1/a', 'http://0.0.0.0/a', 'http://[::1]/a', 'http://[::]/a', 'http://[::ffff:127.0.0.1]:14221/a',
    'http://[::ffff:8.8.8.8]/a', 'http://[::127.0.0.1]/a', 'http://[2002:7f00:1::]/a', 'http://[64:ff9b::7f00:1]/a', 'http://[fe80::1]/a', 'http://[fd00::1]/a',
    'http://169.254.169.254/a', 'http://169.254.1.1/a', 'http://100.64.0.1/a', 'http://10.0.0.1/a', 'http://172.16.0.1/a',
    'http://192.168.1.1/a', 'http://224.0.0.1/a', 'http://router/a', 'http://nas.local/a',
  ])('refuses the private address %s', (url) => {
    expect(safeImageUrl(url)).toBeNull()
  })

  it('refuses what is not a web address', () => {
    for (const url of ['', '  ', null, undefined, 'logo.png', '//img.example/a.png', 'data:image/png;base64,AAAA', 'javascript:alert(1)', 'file:///c:/a.png', 'http://user:pass@img.example/a.png']) {
      expect(safeImageUrl(url)).toBeNull()
    }
  })

  it('accepts the server chosen by the user, wherever it is', () => {
    const lan = 'http://192.168.1.10:8080/images/a.jpg'
    expect(safeImageUrl(lan, { allowedHost: 'http://192.168.1.10:8080' })).toBe(lan)
    expect(safeImageUrl(lan, { allowedHost: '192.168.1.10' })).toBe(lan)
    expect(safeImageUrl(lan, { allowedHost: '192.168.1.11' })).toBeNull()
  })

  it('does not open the other services of this computer when the server runs on it', () => {
    const allowedHost = 'http://127.0.0.1:15000'
    expect(safeImageUrl('http://127.0.0.1:15000/a.svg', { allowedHost })).not.toBeNull()
    expect(safeImageUrl('http://127.0.0.1:14221/transcode', { allowedHost })).toBeNull()
  })

  it('asks TMDB for an adapted width', () => {
    const at = (size: string) => `https://image.tmdb.org/t/p/${size}/abc.jpg`
    expect(safeImageUrl(at('original'), { width: 300 })).toBe(at('w342'))
    expect(safeImageUrl(at('w600_and_h900_bestv2'), { width: 185 })).toBe(at('w185'))
    expect(safeImageUrl(at('original'), { width: 4_000 })).toBe(at('w1280'))
    expect(safeImageUrl(at('original'))).toBe(at('original'))
    expect(safeImageUrl('https://tmdb.org.evil.example/t/p/original/a.jpg', { width: 300 })).toContain('/original/')
  })

  it('refuses an image whose address carries the credentials', () => {
    const secrets = ['me@mail.fr', 'zk-secret']
    expect(safeImageUrl('http://tv.example/img/x/zk-secret/1.jpg', { secrets })).toBeNull()
    expect(safeImageUrl('http://tv.example/img.php?u=me%40mail.fr', { secrets })).toBeNull()
    expect(safeImageUrl('http://tv.example/img/1.jpg', { secrets })).not.toBeNull()
  })
})

describe('containsSecret', () => {
  it('looks for whole words outside the host', () => {
    expect(containsSecret('http://demo.example/images/demolition.jpg', ['demo'])).toBe(false)
    expect(containsSecret('http://tv.example/images/demo_1.jpg', ['demo'])).toBe(true)
    expect(containsSecret('http://demo:x@tv.example', ['demo'])).toBe(true)
    expect(containsSecret('http://tv.example/a.jpg', [''])).toBe(false)
  })
})

describe('accountSecrets', () => {
  it('lists what identifies the account', () => {
    expect(accountSecrets({ kind: 'xtream', username: 'demo', password: 'zk-secret' })).toEqual(['demo', 'zk-secret'])
    expect(accountSecrets({ kind: 'xtream', username: 'demo' })).toEqual(['demo'])
    expect(accountSecrets({ kind: 'm3u', url: 'http://tv.example/get.php?username=demo&password=zk%2Dsecret&type=m3u_plus' })).toEqual(['demo', 'zk-secret'])
    expect(accountSecrets({ kind: 'm3u' })).toEqual([])
    expect(accountSecrets({ kind: 'm3u', url: 'http://tv.example/playlist/demo/zk%2Dsecret/m3u_plus' })).toEqual(['demo', 'zk-secret'])
  })
})
