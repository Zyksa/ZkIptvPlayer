import { expect, it } from 'vitest'
import { readReleaseNotes } from './release-notes'

it('keeps the text and the structure, without any mark', () => {
  expect(readReleaseNotes([
    '## Nouveautés', '', '- **Lecteur** plus `rapide`', '* Voir [le site](https://example.com/a_(b))', '1. Premier point', '---',
    'Une phrase avec un nom_de_fichier et _un accent_.', '<!-- caché', 'sur deux lignes -->', '![capture](https://example.com/x.png)',
  ].join('\r\n'))).toEqual([
    { kind: 'heading', text: 'Nouveautés' },
    { kind: 'bullet', text: 'Lecteur plus rapide' },
    { kind: 'bullet', text: 'Voir le site' },
    { kind: 'bullet', text: 'Premier point' },
    { kind: 'text', text: 'Une phrase avec un nom_de_fichier et un accent.' },
  ])
})

it('shows tags and addresses to nobody', () => {
  expect(readReleaseNotes('<img src=x onerror=alert(1)>Bonjour <b>vous</b>\nDétails : https://example.com/notes'))
    .toEqual([{ kind: 'text', text: 'Bonjour vous' }, { kind: 'text', text: 'Détails :' }])
  expect(readReleaseNotes(' \n\n')).toEqual([])
})
