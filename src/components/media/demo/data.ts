import type { CatalogCategory, CatalogEpisode, CatalogItem, CatalogSection, SectionKind } from '@/contracts'

// The first ones are copied from the habits of real providers.
const FILMS = [
  "FR | 4K-HDR - Le Seigneur des Anneaux : La Communauté de l'Anneau (2001) [MULTI]",
  'Nosferatu',
  '1917',
  'البؤساء - الجزء الثاني (2019)',
  'Преступление и наказание [RUS] (1970) полная версия',
  'FR - Les Enfants du Paradis',
  'Dr. Strangelove or: How I Learned to Stop Worrying and Love the Bomb',
  '|FR| Le Fabuleux Destin d’Amélie Poulain FHD VOSTFR',
  'M',
  'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft',
  '千と千尋の神隠し',
  'Vingt mille lieues sous les mers',
]
const CHANNELS = [
  'FR| TF1 FHD', 'FR| FRANCE 2 4K', 'FR| M6 HD', 'beIN SPORTS 1 FHD', 'beIN SPORTS 1 4K HDR 50FPS HEVC (BACKUP) [VIP]',
  'ARTE', 'RMC Sport 1', 'قناة الجزيرة الإخبارية', 'Первый канал', 'CANAL+ SPORT 360', 'LCI', 'ZDF',
]
const SERIES = ['FR - Les Falaises (2022)', 'Twin Peaks', 'Le Bureau des légendes [MULTI] 4K', 'باب الحارة', 'Dark', 'Тихий Дон']
const FOLDERS = ['HORREUR', 'ACTION & AVENTURE', 'COMÉDIE FRANÇAISE', 'FR | NOUVEAUTÉS CINÉMA 2026 (4K HDR DOLBY)', 'DOCUMENTAIRES', 'أفلام عربية', 'РУССКИЕ ФИЛЬМЫ']

const TITLES: Record<SectionKind, string[]> = { live: CHANNELS, movie: FILMS, series: SERIES }
const PICTURES: Record<SectionKind, string> = { live: 'live', movie: 'movie', series: 'series' }

/** One picture out of three is missing, one out of seven is dead. */
function picture(provider: string, kind: SectionKind, index: number): string | undefined {
  if (index % 3 === 0) return undefined
  return `${provider}/images/${index % 7 === 2 ? 'missing' : PICTURES[kind]}/${index + 1}.svg`
}

export function section(kind: SectionKind, count: number, folderCount: number, provider: string): CatalogSection {
  const titles = TITLES[kind]
  const categories: CatalogCategory[] = Array.from({ length: folderCount }, (_, index) => ({
    id: String(index),
    name: index < FOLDERS.length ? FOLDERS[index] : `Dossier ${index + 1}`,
    count: Math.ceil((count - index) / folderCount),
  }))
  const items = Array.from({ length: count }, (_, index): CatalogItem => ({
    // The fake provider knows channels 1 to 3200.
    id: String(kind === 'live' ? index + 1 : 100_001 + index),
    kind,
    title: index < titles.length ? titles[index] : `${titles[index % titles.length]} ${index + 1}`,
    categoryId: String(index % folderCount),
    poster: picture(provider, kind, index),
    addedAt: 1_700_000_000 + index * 60,
    ...(kind === 'live'
      ? { number: index + 1, ...(index % 5 === 4 ? {} : { epgId: `channel.${index + 1}` }) }
      : { year: 1960 + (index % 65), ...(index % 4 === 3 ? {} : { rating: (index % 100) / 10 }) }),
  }))
  return { kind, items, categories, orderByName: Uint32Array.from(items.keys()), fetchedAt: Date.now() }
}

export const EPISODES: CatalogEpisode[] = Array.from({ length: 60 }, (_, index) => ({
  id: String(index + 1),
  season: 1,
  number: index + 1,
  title: ['La Falaise', 'Le jour où tout a basculé pour les habitants de la vallée et leurs voisins', 'الحلقة الثالثة', 'Épisode 4'][index % 4],
  ...(index % 5 === 4 ? {} : { durationSec: 1_500 + index * 60 }),
}))
