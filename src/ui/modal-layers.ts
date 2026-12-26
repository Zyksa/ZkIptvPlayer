// Keeps everything behind an open dialog out of reach.
//
// `showModal()` would do it for free, but it makes the whole document inert
// with no exception: the desktop title bar could no longer move or close the
// window, and the "Annuler" of a notification could not be clicked. So the
// dialog is not modal for the browser. This module sets `inert` on everything
// else, minus the elements marked `data-ui-persistent`.

export interface ModalLayer {
  element: HTMLElement
  /** Escape was pressed while this layer is on top. */
  onEscape: () => void
}

const PERSISTENT = '[data-ui-persistent]'

const layers: ModalLayer[] = []
const inerted = new Set<Element>()
let observer: MutationObserver | null = null

function inertAround(parent: Element, top: HTMLElement) {
  // A screen can change behind an open dialog: its new elements must be inert too.
  observer?.observe(parent, { childList: true })
  for (const child of parent.children) {
    if (child === top || child.matches(PERSISTENT)) continue
    if (child.contains(top) || child.querySelector(PERSISTENT)) {
      inertAround(child, top)
    } else if (!child.hasAttribute('inert')) {
      child.setAttribute('inert', '')
      inerted.add(child)
    }
  }
}

function sync() {
  observer?.disconnect()
  for (const element of inerted) element.removeAttribute('inert')
  inerted.clear()
  const top = layers.at(-1)
  if (!top) return
  observer ??= new MutationObserver(sync)
  inertAround(document.body, top.element)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
  event.preventDefault()
  layers.at(-1)?.onEscape()
}

export function pushLayer(layer: ModalLayer) {
  if (layers.length === 0) document.addEventListener('keydown', onKeydown)
  layers.push(layer)
  // Dialogs are attached to <body> in the order they were created, not opened.
  layer.element.style.zIndex = `calc(var(--z-dialog) + ${layers.length})`
  sync()
}

export function removeLayer(layer: ModalLayer) {
  const index = layers.indexOf(layer)
  if (index === -1) return
  layers.splice(index, 1)
  if (layers.length === 0) document.removeEventListener('keydown', onKeydown)
  sync()
}

/** For global shortcuts such as Ctrl+K, which must stay quiet behind a dialog. */
export function hasOpenDialog(): boolean {
  return layers.length > 0
}
