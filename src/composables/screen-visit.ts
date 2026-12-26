const known = new Set<string>()

export interface ScreenVisit {
  id: string
  /** "Précédent" or "Suivant" led back here. False after a click on a link, and after a reload. */
  isReturn: boolean
}

/**
 * Tells two openings of one address apart: coming back gives the page as it was left, while opening it
 * again starts afresh. The id lives in the entry of the browser history, which `router.replace` keeps.
 */
export function openVisit(): ScreenVisit {
  const state = (window.history.state ?? {}) as Record<string, unknown>
  if (typeof state.visit === 'string') {
    const isReturn = known.has(state.visit)
    known.add(state.visit)
    return { id: state.visit, isReturn }
  }
  const id = Math.random().toString(36).slice(2)
  window.history.replaceState({ ...state, visit: id }, '')
  known.add(id)
  return { id, isReturn: false }
}
