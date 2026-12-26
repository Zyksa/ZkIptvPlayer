import { expect, it } from 'vitest'
import { describeFailure } from './failure'
import type { FailureCode } from './types'

it('names what does not work, never a technology', () => {
  expect(describeFailure({ code: 'timeout' }, 'live').title).toBe('Cette chaîne ne répond pas')
  expect(describeFailure({ code: 'http', status: 404 }, 'vod').title).toBe('Cette vidéo est introuvable')
  expect(describeFailure({ code: 'not_in_playlist' }, 'live').message).toContain("n'est plus dans votre playlist")
  const codes: FailureCode[] = ['http', 'timeout', 'network', 'unsupported', 'decode', 'ffmpeg_missing', 'invalid_url', 'unknown']
  for (const code of codes) for (const kind of ['live', 'vod'] as const) {
    const { title, message } = describeFailure({ code, status: 500 }, kind)
    expect(`${title} ${message}`).not.toMatch(/ffmpeg|hls|codec|http|undefined/i)
  }
})
