const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })
const dayAndYear = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })

/** "Aujourd'hui, 21:40", "Hier, 21:40", "24 déc., 21:40", "24 déc. 2025". */
export function formatPlayedAt(at: number, now = Date.now()): string {
  const [then, today] = [new Date(at), new Date(now)]
  if (then.toDateString() === today.toDateString()) return `Aujourd'hui, ${time.format(then)}`
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (then.toDateString() === yesterday.toDateString()) return `Hier, ${time.format(then)}`
  return then.getFullYear() === today.getFullYear() ? `${day.format(then)}, ${time.format(then)}` : dayAndYear.format(then)
}
