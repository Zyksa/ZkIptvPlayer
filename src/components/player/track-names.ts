import type { PlayerTrack } from '@/player/types'

export interface TrackName { label: string; hint?: string }

const languages = new Intl.DisplayNames(['fr'], { type: 'language', fallback: 'none' })

/** "fre", "fr" and "fr-FR" all give "Français". Undefined for what is not a language, such as "und". */
function languageName(code: string | undefined): string | undefined {
  if (!code || /^(und|mul|zxx|mis|q[a-t][a-z])$/i.test(code)) return undefined
  try {
    const name = languages.of(code.trim())
    return name && name[0].toLocaleUpperCase('fr') + name.slice(1)
  } catch {
    // Files carry any text there.
    return undefined
  }
}

/** Names shown in the audio and subtitle menus, in the same order. No two of them read the same. */
export function nameTracks(tracks: readonly PlayerTrack[]): TrackName[] {
  const names = tracks.map(({ language, title }, index): TrackName => {
    const label = languageName(language)
    const own = title?.trim().slice(0, 80)
    if (!label) return { label: own || `Piste ${index + 1}` }
    return own && own.toLocaleLowerCase('fr') !== label.toLocaleLowerCase('fr') ? { label, hint: own } : { label }
  })
  return names.map((name, index) => {
    const isAlone = names.every((other, position) => position === index || other.label !== name.label || other.hint !== name.hint)
    return isAlone ? name : { label: name.label, hint: [name.hint, `Piste ${index + 1}`].filter(Boolean).join(', ') }
  })
}
