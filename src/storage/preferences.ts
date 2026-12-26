import type { Preferences, SectionKind, SortOption } from '@/contracts'
import { isFields } from './account-data'

const SORTS = ['name_asc', 'name_desc', 'rating', 'recent'] as const satisfies readonly SortOption[]

function oneOf<T>(allowed: readonly T[], value: unknown, fallback: T): T {
  return allowed.find((option) => option === value) ?? fallback
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

/** Every missing or invalid field takes its default value. */
export function cleanPreferences(value: unknown): Preferences {
  const fields = isFields(value) ? value : {}
  const sorts = isFields(fields.sort) ? fields.sort : {}
  const sort = (kind: SectionKind) => oneOf(SORTS, sorts[kind], 'name_asc')
  const { volume } = fields
  return {
    schema: 2,
    layout: oneOf(['grid', 'list'], fields.layout, 'grid'),
    sort: { live: sort('live'), movie: sort('movie'), series: sort('series') },
    autoPlayNext: flag(fields.autoPlayNext, true),
    hardwareDecoding: flag(fields.hardwareDecoding, true),
    bufferLevel: oneOf(['short', 'normal', 'long', 'very_long'], fields.bufferLevel, 'normal'),
    seekStep: oneOf([10, 15, 30], fields.seekStep, 10),
    volume: typeof volume === 'number' && volume >= 0 && volume <= 1 ? volume : 1,
    muted: flag(fields.muted, false),
    audioBoost: flag(fields.audioBoost, false),
    speed: oneOf([0.5, 0.75, 1, 1.25, 1.5, 2], fields.speed, 1),
    uiScale: oneOf(['normal', 'large'], fields.uiScale, 'normal'),
    showEpg: flag(fields.showEpg, true),
    checkUpdates: flag(fields.checkUpdates, true),
  }
}
