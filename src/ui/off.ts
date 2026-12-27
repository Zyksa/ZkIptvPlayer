export function ignore(event: Event): void {
  event.preventDefault()
  event.stopPropagation()
}

/**
 * What a disabled button gets instead of the `disabled` attribute, which would take the focus away from it:
 * "Épisode suivant" is disabled by its own click. `onClick` takes the place of the caller's listener.
 */
export const OFF = { 'aria-disabled': true, 'data-off': '', onClick: ignore } as const
