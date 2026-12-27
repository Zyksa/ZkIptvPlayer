import { describe, expect, it } from 'vitest'
import type { SectionKind } from '@/contracts'
import { sortsOf } from './texts'

describe('sortsOf', () => {
  it('offers the ratings only when a film or a series has one', () => {
    const rated = (...kinds: SectionKind[]) => (kind: SectionKind) => kinds.includes(kind)
    expect(sortsOf(['live', 'movie', 'series'], rated('series'))).toContain('rating')
    expect(sortsOf(['movie'], rated('series'))).not.toContain('rating')
    expect(sortsOf(['live'], rated('live'))).toEqual(['name_asc', 'name_desc', 'recent'])
  })
})
