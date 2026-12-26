import { shallowReactive } from 'vue'

export interface ToastOptions {
  message: string
  tone?: 'info' | 'error'
  action?: { label: string; run: () => void }
  /** Milliseconds on screen. By default 5 s, 10 s with an action or an error. */
  duration?: number
}

export interface Toast extends ToastOptions {
  id: number
  tone: 'info' | 'error'
  /** Its action cancels what was just done, so Ctrl+Z triggers it too. */
  undoable: boolean
}

const MAX_VISIBLE = 3

/** Read by UiToastHost only. */
export const toasts = shallowReactive<Toast[]>([])

const timers = new Map<number, { handle: number; startedAt: number; remaining: number }>()
let lastId = 0

function start(id: number, remaining: number) {
  const handle = window.setTimeout(() => dismiss(id), remaining)
  timers.set(id, { handle, startedAt: Date.now(), remaining })
}

/** The countdown stops while someone is reading or reaching for the button. */
export function pauseToasts() {
  for (const [id, timer] of timers) {
    window.clearTimeout(timer.handle)
    timers.set(id, { ...timer, remaining: Math.max(1500, timer.remaining - (Date.now() - timer.startedAt)) })
  }
}

export function resumeToasts() {
  for (const [id, timer] of timers) {
    window.clearTimeout(timer.handle)
    start(id, timer.remaining)
  }
}

function dismiss(id: number) {
  const index = toasts.findIndex((toast) => toast.id === id)
  if (index !== -1) toasts.splice(index, 1)
  window.clearTimeout(timers.get(id)?.handle)
  timers.delete(id)
}

function add(options: ToastOptions, undoable: boolean): number {
  // Repeating an action replaces its message instead of stacking copies.
  const same = toasts.find((toast) => toast.message === options.message)
  if (same) dismiss(same.id)
  if (toasts.length >= MAX_VISIBLE) dismiss(toasts[0].id)

  const toast: Toast = { ...options, id: ++lastId, tone: options.tone ?? 'info', undoable }
  toasts.push(toast)
  start(toast.id, options.duration ?? (options.action || toast.tone === 'error' ? 10_000 : 5_000))
  return toast.id
}

export function useToast() {
  return {
    show: (options: ToastOptions) => add(options, false),
    /** "Ajouté à Soirées", with "Annuler" and Ctrl+Z. */
    undo: (message: string, run: () => void) => add({ message, action: { label: 'Annuler', run } }, true),
    dismiss,
  }
}

export function runToastAction(toast: Toast) {
  // Second half of a double click, while the notification is fading out.
  if (!toasts.includes(toast)) return
  dismiss(toast.id)
  toast.action?.run()
}
