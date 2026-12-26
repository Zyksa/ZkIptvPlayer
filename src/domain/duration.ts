const MAX_SECONDS = 7 * 86_400
/** A bare number above this cannot be minutes: some panels write seconds there. */
const MAX_BARE_MINUTES = 600

/**
 * Seconds, or undefined when nothing usable is given.
 * A number is a count of seconds; a text is read as people write it ("01:45", "1h 45min", "105").
 */
export function parseDuration(value: string | number | null | undefined): number | undefined {
  if (value === null || value === undefined) return undefined
  const seconds = Math.round(typeof value === 'number' ? value : readText(value.trim().toLowerCase()))
  return seconds > 0 && seconds <= MAX_SECONDS ? seconds : undefined
}

function readText(text: string): number {
  if (/^\d+(?:[.,]\d+)?$/.test(text)) {
    const amount = Number(text.replace(',', '.'))
    return amount > MAX_BARE_MINUTES ? amount : amount * 60
  }

  const clock = /^(\d{1,3}):(\d{1,2})(?::(\d{1,2})(?:[.,]\d+)?)?$/.exec(text)
  if (clock) {
    const first = Number(clock[1])
    const second = Number(clock[2])
    if (second > 59) return NaN
    if (clock[3] !== undefined) return Number(clock[3]) > 59 ? NaN : first * 3_600 + second * 60 + Number(clock[3])
    // "01:45" is a film of 1 h 45, "42:10" an episode of 42 minutes.
    return first <= 4 ? first * 3_600 + second * 60 : first * 60 + second
  }

  const units = /^(?:(\d+)\s*h(?:eures?|ours?|rs?)?\.?)?\s*(?:(\d+)(?!\d)\s*(?:m(?:n|in(?:ute)?s?)?\.?|$))?\s*(?:(\d+)\s*s(?:ec(?:onde?)?s?)?\.?)?$/.exec(text)
  if (!units || !text) return NaN
  return Number(units[1] ?? 0) * 3_600 + Number(units[2] ?? 0) * 60 + Number(units[3] ?? 0)
}

const twoDigits = (value: number) => String(value).padStart(2, '0')

/** Player clock: "0:05", "42:10", "1:45:00". */
export function formatClock(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const hours = Math.floor(total / 3_600)
  const minutes = Math.floor(total / 60) % 60
  const rest = twoDigits(total % 60)
  return hours > 0 ? `${hours}:${twoDigits(minutes)}:${rest}` : `${minutes}:${rest}`
}

/** Length in words: "45 s", "42 min", "2 h", "1 h 45". Empty when unknown. */
export function formatDuration(seconds: number | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return ''
  if (seconds < 59.5) return `${Math.max(1, Math.round(seconds))} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return rest === 0 ? `${minutes / 60} h` : `${Math.floor(minutes / 60)} h ${twoDigits(rest)}`
}

/** "Reste 42 min". Empty when the length is unknown or nothing is left. */
export function formatRemaining(position: number, duration: number): string {
  const left = duration - position
  if (!(duration > 0) || !(left > 0)) return ''
  return left < 59.5 ? "Reste moins d'une minute" : `Reste ${formatDuration(left)}`
}
