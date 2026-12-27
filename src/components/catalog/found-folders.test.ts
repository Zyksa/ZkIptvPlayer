import { describe, expect, it } from 'vitest'
import { findOwnFolders } from './found-folders'

const folders = ['Soirées entre amis', 'Enfants', 'Noël 2025'].map((name) => ({ id: name, name, items: [], createdAt: 0, updatedAt: 0 }))
const find = (text: string) => findOwnFolders(folders, text).map((found) => ('folder' in found ? found.folder.name : ''))

describe('findOwnFolders', () => {
  it('finds a folder by the words of its name, without accents and in any order', () => {
    expect(find('amis soiree')).toEqual(['Soirées entre amis'])
    expect(find('NOEL')).toEqual(['Noël 2025'])
  })

  it('finds nothing for another word, nor for an empty text', () => {
    expect(find('soirées sport')).toEqual([])
    expect(find(' - ')).toEqual([])
  })
})
