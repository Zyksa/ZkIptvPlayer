import { describe, expect, it } from 'vitest'
import type { CatalogItem } from '@/contracts'
import { buildSection, isInCategory } from './section'

const item = (id: string, title: string, categoryId = '1'): CatalogItem => ({ id, kind: 'movie', title, categoryId })

describe('buildSection', () => {
  it('sorts by French name with numbers in order, and keeps the provider order of the items', () => {
    const items = [item('a', 'Épisode 10'), item('b', 'zèbre'), item('c', 'episode 2'), item('d', 'Élan'), item('e', 'elan')]
    const section = buildSection({ kind: 'movie', items, categories: [], fetchedAt: 1 })
    expect(section.items).toBe(items)
    expect(Array.from(section.orderByName, (index) => items[index].id)).toEqual(['d', 'e', 'c', 'a', 'b'])
  })

  it('counts an item in each of its folders', () => {
    const shared = { ...item('a', 'A', '1'), otherCategoryIds: ['2'] }
    const { categories } = buildSection({
      kind: 'movie', items: [shared, item('b', 'B', '2')], fetchedAt: 1, categories: [{ id: '1', name: 'Action' }, { id: '2', name: 'Drame' }],
    })
    expect(categories.map(({ count }) => count)).toEqual([1, 2])
    expect(['1', '2', '3'].map((id) => isInCategory(shared, id))).toEqual([true, true, false])
    expect(isInCategory(item('b', 'B', '2'), '1')).toBe(false)
  })

  it('counts the items of each category, in provider order', () => {
    const { categories } = buildSection({
      kind: 'movie', items: [item('a', 'A', '2'), item('b', 'B', '2'), item('c', 'C', '9')], fetchedAt: 1,
      categories: [{ id: '3', name: 'Vide' }, { id: '2', name: 'Action' }, { id: '2', name: 'Doublon' }],
    })
    expect(categories).toEqual([{ id: '3', name: 'Vide', count: 0 }, { id: '2', name: 'Action', count: 2 }])
  })
})
