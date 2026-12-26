import { describe, expect, it } from 'vitest'
import { initialsOf, lookOf } from './image-fallback'

describe('initialsOf', () => {
  it.each([
    ["FR | 4K-HDR - Le Seigneur des Anneaux : La Communauté de l'Anneau (2001) [MULTI]", 'SA'],
    ['|FR| Le Fabuleux Destin d’Amélie Poulain FHD VOSTFR', 'FD'],
    ['FR - Les Enfants du Paradis', 'EP'],
    ['Ça - Chapitre 2', 'ÇC'],
    ['1917', '1917'],
    ['M', 'M'],
    ['Преступление и наказание [RUS] (1970)', 'ПИ'],
    ['البؤساء - الجزء الثاني (2019)', 'ب'],
    ['千と千尋の神隠し', '千'],
    ['4K HDR', '4H'],
    ['The', 'T'],
    ['', ''],
    ['★★★ !!!', ''],
  ])('poster: %s', (title, expected) => {
    expect(initialsOf(title, 'poster')).toBe(expected)
  })

  it.each([
    ['FR| TF1 FHD', 'TF1'],
    ['ARTE', 'ARTE'],
    ['beIN SPORTS 1 FHD', 'BS1'],
    ['beIN SPORTS 2 4K', 'BS2'],
    ['FR: FRANCE 24 HD', 'F24'],
    ['Eurosport', 'E'],
  ])('logo: %s', (title, expected) => {
    expect(initialsOf(title, 'logo')).toBe(expected)
  })
})

describe('lookOf', () => {
  it('is the same for every version of a title', () => {
    expect(lookOf('FR | Nosferatu [MULTI] 4K')).toEqual(lookOf('Nosferatu (1922)'))
  })

  it('uses all the colours and shapes', () => {
    const looks = Array.from({ length: 500 }, (_, index) => lookOf(`Film ${index}`))
    expect(new Set(looks.map(({ tone }) => tone)).size).toBe(11)
    expect(new Set(looks.map(({ shape }) => shape)).size).toBe(5)
  })
})
