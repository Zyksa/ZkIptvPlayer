import { expect, it } from 'vitest'
import { nameTracks } from './track-names'

const names = (...tracks: { language?: string; title?: string }[]) => nameTracks(tracks.map((track, id) => ({ id, ...track })))

it('names languages in French, whatever code the file uses', () => {
  expect(names({ language: 'fre' }, { language: 'en' }, { language: 'ger' }, { language: 'dut' }, { language: 'ara' }).map(({ label }) => label))
    .toEqual(['Français', 'Anglais', 'Allemand', 'Néerlandais', 'Arabe'])
})

it('falls back to the title, then to the number of the track', () => {
  expect(names({ language: 'und', title: 'Commentaire' }, { language: 'not a code' }, {}, { language: 'qaa' }))
    .toEqual([{ label: 'Commentaire' }, { label: 'Piste 2' }, { label: 'Piste 3' }, { label: 'Piste 4' }])
})

it('tells two tracks of the same language apart', () => {
  expect(names({ language: 'fre' }, { language: 'fra' }, { language: 'fre', title: 'Audiodescription' }, { language: 'eng', title: 'anglais' })).toEqual([
    { label: 'Français', hint: 'Piste 1' }, { label: 'Français', hint: 'Piste 2' }, { label: 'Français', hint: 'Audiodescription' }, { label: 'Anglais' },
  ])
})
