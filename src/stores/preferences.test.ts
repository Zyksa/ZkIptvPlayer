// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import { usePreferencesStore } from './preferences'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})

it('keeps every setting for the next start', () => {
  usePreferencesStore().update({ bufferLevel: 'long', volume: 0.4, layout: 'list' })
  usePreferencesStore().setSort('movie', 'rating')
  setActivePinia(createPinia())
  const { values } = usePreferencesStore()
  expect(values).toMatchObject({ bufferLevel: 'long', volume: 0.4, layout: 'list', audioBoost: false })
  expect(values.sort).toEqual({ live: 'name_asc', movie: 'rating', series: 'name_asc' })
})

it('does not undo the change of another tab', () => {
  const preferences = usePreferencesStore()
  localStorage.setItem('zkplayer.prefs', JSON.stringify({ ...preferences.values, showEpg: false }))
  preferences.update({ uiScale: 'large' })
  expect(preferences.values).toMatchObject({ showEpg: false, uiScale: 'large' })
  localStorage.setItem('zkplayer.prefs', JSON.stringify({ ...preferences.values, seekStep: 30 }))
  window.dispatchEvent(new StorageEvent('storage', { key: 'zkplayer.prefs' }))
  expect(preferences.values.seekStep).toBe(30)
})
