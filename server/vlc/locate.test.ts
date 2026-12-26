import { describe, expect, it } from 'vitest'
import { locateVlc, parseRegistry, queryRegistry } from './locate.mjs'

const REGISTRY = `
HKEY_LOCAL_MACHINE\\SOFTWARE\\VideoLAN\\VLC
    InstallDir    REG_SZ    D:\\Mes logiciels\\VLC
    Version    REG_SZ    3.0.24
    (par défaut)    REG_SZ    D:\\Mes logiciels\\VLC\\vlc.exe
`

type Setup = Parameters<typeof locateVlc>[0] & { files: string[] }
const locate = ({ files, ...options }: Setup) => locateVlc({
  platform: 'win32',
  env: {},
  readRegistry: async () => null,
  isFile: (path) => files.includes(path),
  ...options,
})

describe('parseRegistry', () => {
  it('reads the folder and the version printed by reg.exe', () => {
    expect(parseRegistry(REGISTRY)).toEqual({ installDir: 'D:\\Mes logiciels\\VLC', version: '3.0.24' })
    expect(parseRegistry('')).toBeNull()
  })
})

describe('queryRegistry', () => {
  // The names of the Japanese eras, present on every Windows, are in no code page of a western or Russian one.
  it.runIf(process.platform === 'win32')('reads characters outside the code page of Windows', async () => {
    const eras = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\Calendars\\Japanese\\Eras'
    expect(await queryRegistry(eras, 64)).toMatch(/REG_SZ\s+明治_明_Meiji_M/)
    await expect(queryRegistry('HKLM\\SOFTWARE\\ZkPlayer\\Missing', 64)).rejects.toThrow()
  })
})

describe('locateVlc', () => {
  const inRegistry = 'D:\\Mes logiciels\\VLC\\vlc.exe'
  const inProgramFiles = 'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe'
  const readRegistry = async (view: 32 | 64) => (view === 32 ? parseRegistry(REGISTRY) : null)

  it('prefers the environment variable, then the registry in both views, then the usual folders', async () => {
    const env = { ZKPLAYER_VLC_PATH: 'E:\\vlc.exe' }
    expect(await locate({ env, readRegistry, files: ['E:\\vlc.exe', inRegistry, inProgramFiles] })).toEqual({ path: 'E:\\vlc.exe', version: null })
    expect(await locate({ env, readRegistry, files: [inRegistry, inProgramFiles] })).toEqual({ path: inRegistry, version: '3.0.24' })
    expect(await locate({ readRegistry, files: [inProgramFiles] })).toEqual({ path: inProgramFiles, version: null })
  })

  it('searches PATH, but never the current folder', async () => {
    const env = { Path: '.;"C:\\Outils divers";D:\\bin' }
    expect(await locate({ env, files: ['vlc.exe', 'C:\\Outils divers\\vlc.exe'] })).toEqual({ path: 'C:\\Outils divers\\vlc.exe', version: null })
    expect(await locate({ env, files: ['vlc.exe'] })).toBeNull()
  })

  it('finds VLC on macOS and Linux', async () => {
    const mac = '/Applications/VLC.app/Contents/MacOS/VLC'
    expect(await locate({ platform: 'darwin', files: [mac] })).toEqual({ path: mac, version: null })
    expect(await locate({ platform: 'linux', env: { PATH: '/opt/bin:/usr/bin' }, files: ['/opt/bin/vlc'] })).toEqual({ path: '/opt/bin/vlc', version: null })
  })
})
