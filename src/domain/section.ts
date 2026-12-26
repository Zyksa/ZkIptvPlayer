import type { CatalogCategory, CatalogEpisode, CatalogItem, CatalogSection, SectionKind } from '@/contracts'

const byName = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' })

export interface SectionInput {
  kind: SectionKind
  items: CatalogItem[]
  /** Provider order, which is kept. */
  categories: readonly { id: string; name: string }[]
  /** Unix milliseconds. Now by default. */
  fetchedAt?: number
  m3uEpisodes?: Record<string, CatalogEpisode[]>
}

export function isInCategory(item: CatalogItem, categoryId: string): boolean {
  return item.categoryId === categoryId || (item.otherCategoryIds?.includes(categoryId) ?? false)
}

/** Puts an item in one more folder. An empty id means no folder. */
export function addCategory(item: CatalogItem, categoryId: string): void {
  if (!categoryId || isInCategory(item, categoryId)) return
  if (!item.categoryId) item.categoryId = categoryId
  else if (item.otherCategoryIds) item.otherCategoryIds.push(categoryId)
  else item.otherCategoryIds = [categoryId]
}

export function buildSection({ kind, items, categories, fetchedAt = Date.now(), m3uEpisodes }: SectionInput): CatalogSection {
  const counts = new Map<string, number>()
  const count = (id: string) => counts.set(id, (counts.get(id) ?? 0) + 1)
  for (const item of items) {
    count(item.categoryId)
    item.otherCategoryIds?.forEach(count)
  }

  const listed = new Map<string, CatalogCategory>()
  for (const { id, name } of categories) {
    if (!listed.has(id)) listed.set(id, { id, name, count: counts.get(id) ?? 0 })
  }

  const orderByName = new Uint32Array(items.length)
  for (let i = 0; i < orderByName.length; i++) orderByName[i] = i
  // Equal names keep the provider order.
  orderByName.sort((a, b) => byName.compare(items[a].title, items[b].title) || a - b)

  return { kind, items, categories: [...listed.values()], orderByName, fetchedAt, ...(m3uEpisodes ? { m3uEpisodes } : {}) }
}
