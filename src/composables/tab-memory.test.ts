// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { createTabMemory, forgetTabMemory } from './tab-memory'

beforeEach(() => sessionStorage.clear())

describe('createTabMemory', () => {
  it('finds its values again after a reload', () => {
    createTabMemory<number>('test', 10).set('a', 1)
    expect(createTabMemory<number>('test', 10).get('a')).toBe(1)
  })

  it('drops the oldest value beyond its limit', () => {
    const memory = createTabMemory<number>('test', 2)
    for (const id of ['a', 'b', 'a', 'c']) memory.set(id, 1)
    expect(['a', 'b', 'c'].map((id) => memory.get(id))).toEqual([1, undefined, 1])
  })

  it('ignores what it cannot read', () => {
    sessionStorage.setItem('zkplayer:tab:test', '{"a":')
    expect(createTabMemory<number>('test', 10).get('a')).toBeUndefined()
  })

  it('leaves nothing after a sign-out', () => {
    const memory = createTabMemory<number>('test', 10)
    memory.set('a', 1)
    forgetTabMemory()
    expect(memory.get('a')).toBeUndefined()
    expect(sessionStorage.length).toBe(0)
  })
})
