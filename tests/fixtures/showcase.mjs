// @ts-check
// A small invented catalog with drawn posters, for the screenshots of the documentation.
// Served by fake-provider.mjs to the username below, which shows on the pictures. Titles, channels and pictures
// belong to nobody: do not add a real one.

/**
 * Sky from top to bottom, far shapes, near shapes, light.
 * @typedef {readonly [string, string, string, string, string]} Palette
 */
/** @type {Record<string, Palette>} */
const PALETTES = {
  dusk: ['#1b2a4a', '#e0785a', '#7a3b4f', '#1a1626', '#ffd9a0'],
  ice: ['#e4edf1', '#9dbccb', '#5f8799', '#1f3c49', '#ffffff'],
  pine: ['#0f2a26', '#3d7d62', '#1c4a3d', '#0a1715', '#e9d58b'],
  sand: ['#f3dfb2', '#dd9a52', '#a8572f', '#4a2318', '#fff4d6'],
  night: ['#0b1030', '#33458c', '#1d2756', '#070a1c', '#f4e9c1'],
  rose: ['#f6d3ca', '#d9707d', '#8e3357', '#33122e', '#fff0e4'],
  teal: ['#0d3b45', '#2fa39a', '#146069', '#06222a', '#ffcf5c'],
  red: ['#2a0a12', '#b3262e', '#6e1420', '#170509', '#ffe1c4'],
  moss: ['#e2e4bf', '#98a45b', '#596b33', '#26301a', '#fffbe0'],
  violet: ['#241545', '#8557bb', '#4a2c7a', '#120a26', '#ffc6e5'],
}

/** @typedef {() => number} Random Between 0 and 1, always the same series for the same picture. */

/** @param {number} seed @returns {Random} */
function randomFrom(seed) {
  let state = seed * 2_654_435_761 + 1
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2_246_822_507) + 0x6d2b79f5
    return ((state ^ (state >>> 13)) >>> 0) / 4_294_967_296
  }
}

const range = (/** @type {number} */ count) => Array.from({ length: count }, (_, index) => index)
/** @param {string} d @param {string} fill @param {string} [more] */
const path = (d, fill, more = '') => `<path d="${d}" fill="${fill}" ${more}/>`
/** @param {string} d @param {string} stroke @param {number} width @param {string} [more] */
const line = (d, stroke, width, more = '') => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" ${more}/>`
/** @param {number} x @param {number} y @param {number} r @param {string} fill @param {string} [more] */
const disc = (x, y, r, fill, more = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`

/** A line of hills down to the bottom. @param {number} y @param {number} height @param {string} fill @param {Random} random */
function hills(y, height, fill, random) {
  const points = range(7).map((index) => `${index * 50},${Math.round(y - random() * height)}`)
  return path(`M0,450 L${points.join(' L')} L300,450 Z`, fill)
}

/** @param {number} y @param {string} fill @param {number} [depth] */
const wave = (y, fill, depth = 14) =>
  path(`M0,${y} q37,${-depth} 75,0 t75,0 t75,0 t75,0 V450 H0 Z`, fill)

/**
 * Drawn on 300 x 450. The top stays quiet: the title goes there, below the rating that the interface adds.
 * @type {Record<string, (palette: Palette, random: Random) => string>}
 */
const SCENES = {
  lighthouse: ([, , far, near, light], random) =>
    path('M172,212 L0,150 V262 Z', light, 'opacity=".55"') + path('M172,212 L300,176 V244 Z', light, 'opacity=".3"')
    + wave(350, far) + path('M156,236 H188 L198,392 H146 Z', light) + path('M154,268 H190 L192,296 H152 Z M150,330 H195 L197,360 H148 Z', near)
    + path('M154,204 H190 V236 H154 Z M150,204 L172,184 L194,204 Z', near) + disc(172, 218, 8, light) + hills(410, 30, near, random),
  sea: ([, , far, near, light], random) =>
    disc(70 + random() * 160, 236, 44, light) + wave(286, far, 10) + wave(322, near, 18) + wave(360, far, 24) + wave(402, near, 16)
    + line('M40,302 h50 M150,310 h80 M96,340 h40 M210,346 h40', light, 3, 'opacity=".7"'),
  window: ([, , far, near, light], random) =>
    path('M0,170 H300 V450 H0 Z', near) + range(12).map((index) => {
      const lit = index === Math.floor(random() * 12) || index === 7
      return path(`M${36 + (index % 3) * 84},${196 + Math.floor(index / 3) * 62} h60 v42 h-60 Z`, lit ? light : far)
    }).join('') + path('M142,362 q8,-18 16,0 v14 h-16 Z', near),
  forest: ([, , far, near, light], random) =>
    disc(214, 210, 30, light) + range(9).map((index) => {
      const [x, top] = [index * 38 - 10, 214 + random() * 60]
      return path(`M${x},450 L${x + 26},${top} L${x + 52},450 Z`, far)
    }).join('') + range(6).map((index) => {
      const [x, top] = [index * 62 - 30, 280 + random() * 50]
      return path(`M${x},450 L${x + 40},${top} L${x + 80},450 Z`, near)
    }).join('') + path('M136,450 q20,-50 4,-86 q30,40 24,86 Z', light, 'opacity=".75"'),
  clock: ([, , far, near, light], random) =>
    disc(150, 310, 116, near) + disc(150, 310, 100, light)
    + range(12).map((index) => `<rect x="146" y="218" width="8" height="${index % 3 ? 10 : 22}" fill="${near}" transform="rotate(${index * 30} 150 310)"/>`).join('')
    + `<rect x="145" y="246" width="10" height="70" rx="5" fill="${far}" transform="rotate(${Math.round(random() * 330)} 150 310)"/>`
    + `<rect x="147" y="226" width="6" height="90" rx="3" fill="${near}" transform="rotate(${Math.round(random() * 330)} 150 310)"/>` + disc(150, 310, 10, near),
  beach: ([, , far, near, light], random) =>
    disc(150, 262, 74, light) + path('M0,300 H300 V370 H0 Z', far) + path('M0,362 q150,-26 300,0 V450 H0 Z', light, 'opacity=".85"')
    + line('M212,420 L190,318', near, 5) + path('M132,340 A62,62 0 0 1 248,308 Z', near) + path(`M${50 + random() * 30},414 h64 l8,10 h-80 Z`, near),
  road: ([, , far, near, light], random) =>
    disc(60 + random() * 180, 250, 30, light) + hills(300, 60, far, random) + path('M0,300 H300 V450 H0 Z', near)
    + path('M140,300 H160 L262,450 H38 Z', far) + path('M149,310 h2 l2,22 h-6 Z M146,346 h8 l3,34 h-14 Z M141,398 h18 l5,52 h-28 Z', light),
  islands: ([, , far, near, light], random) =>
    path('M0,270 H300 V450 H0 Z', far) + range(5).map((index) => {
      const [x, y, width] = [random() * 220 - 10, 282 + index * 34, 50 + random() * 60]
      return path(`M${x},${y} q${width / 2},${-26 - random() * 34} ${width},0 Z`, near) + line(`M${x - 8},${y + 5} h${width + 16}`, light, 2, 'opacity=".6"')
    }).join('') + disc(236, 216, 18, light),
  ship: ([, , far, near, light], random) =>
    disc(220, 216, 34, light) + wave(330, far, 12) + `<g transform="rotate(${Math.round(random() * 24 - 12)} 150 330)">`
    + path('M54,316 H246 L220,366 H80 Z', near) + path('M96,284 H172 V316 H96 Z M182,262 H204 V316 H182 Z', light) + path('M106,292 h12 v12 h-12 Z M128,292 h12 v12 h-12 Z M150,292 h12 v12 h-12 Z', near)
    + '</g>' + wave(372, near, 16),
  summit: ([, , far, near, light], random) =>
    path('M-20,400 L90,216 L190,400 Z', far) + path('M90,216 L116,264 L96,256 L82,272 L62,262 Z', light)
    + path('M100,430 L212,240 L330,430 Z', near) + path('M212,240 L240,288 L216,278 L200,296 L184,288 Z', light) + hills(420, 20, near, random)
    + range(26).map(() => disc(Math.round(random() * 300), Math.round(170 + random() * 260), 2, light, 'opacity=".8"')).join(''),
  train: ([, , far, near, light], random) =>
    hills(300, 70, far, random) + path('M0,322 H262 q30,4 38,44 H0 Z', near) + path('M0,336 H246 v18 H0 Z', light)
    + line('M44,336 v18 M92,336 v18 M140,336 v18 M188,336 v18', near, 8) + path('M0,372 H300 V450 H0 Z', far) + line('M0,386 H300 M0,416 H300', light, 4)
    + line('M20,378 l-14,46 M84,378 l-8,46 M150,378 v46 M216,378 l8,46 M280,378 l14,46', near, 7),
  rings: ([, , far, near, light], random) => {
    const [x, y] = [110 + random() * 80, 300 + random() * 20]
    return range(6).map((index) => disc(x, y, 156 - index * 26, index % 2 ? near : far, 'opacity=".9"')).join('') + disc(x, y, 14, light)
      + line(`M${x},${y} V450`, light, 4)
  },
  maze: ([, , far, near, light], random) =>
    path('M30,180 H270 V420 H30 Z', near) + range(64).map((index) => {
      const [x, y] = [30 + (index % 8) * 30, 180 + Math.floor(index / 8) * 30]
      return line(random() < 0.5 ? `M${x},${y} l30,30` : `M${x + 30},${y} l-30,30`, far, 6)
    }).join('') + disc(150 + Math.round(random() * 4 - 2) * 30, 300, 10, light),
  storm: ([, , far, near, light], random) =>
    path('M40,226 q0,-34 40,-32 q18,-32 60,-18 q34,-22 62,8 q46,-4 48,42 Z', near) + path('M160,226 L128,296 H152 L134,356 L190,276 H164 L184,226 Z', light)
    + hills(400, 20, far, random) + path('M60,392 V350 L92,322 L124,350 V392 Z', near) + path('M84,358 h16 v18 h-16 Z', light) + path('M0,390 H300 V450 H0 Z', near)
    + line(range(14).map(() => `M${Math.round(random() * 300)},${Math.round(240 + random() * 130)} l-8,22`).join(' '), light, 2, 'opacity=".5"'),
  garden: ([, , far, near, light], random) =>
    path('M0,390 H300 V450 H0 Z', near) + range(7).map((index) => {
      const [x, y, size] = [24 + index * 42, 236 + random() * 96, 13 + random() * 8]
      const petals = range(6).map((petal) => {
        const angle = (petal * Math.PI) / 3
        return disc(Math.round(x + Math.cos(angle) * size), Math.round(y + Math.sin(angle) * size), Math.round(size * 0.62), index % 2 ? light : far)
      }).join('')
      return line(`M${x},${y} Q${x + 10},${(y + 400) / 2} ${x},400`, near, 5) + path(`M${x},370 q22,-26 30,-4 q-14,14 -30,4 Z`, near) + petals + disc(x, y, Math.round(size * 0.6), near)
    }).join(''),
  city: ([, , far, near, light], random) =>
    disc(80, 214, 26, light) + range(8).map((index) => {
      const [x, y] = [index * 40 - 8, 230 + random() * 90]
      return path(`M${x},${y} h36 V450 h-36 Z`, far)
    }).join('') + range(5).map((index) => {
      const [x, y] = [index * 64 - 10, 312 + random() * 50]
      const lights = range(6).filter(() => random() < 0.6).map((window) => `M${x + 10 + (window % 2) * 22},${y + 14 + Math.floor(window / 2) * 26} h10 v12 h-10 Z`).join(' ')
      return path(`M${x},${y} h54 V450 h-54 Z`, near) + path(lights || 'M0,0', light)
    }).join(''),
}

/** @typedef {{ title: string, scene: string, palette: string, plot: string, genre: string }} Work */
/** @param {string} title @param {string} scene @param {string} palette @param {string} genre @param {string} plot @returns {Work} */
const work = (title, scene, palette, genre, plot) => ({ title, scene, palette, plot, genre })

/** The last ones are the most recently added. */
export const MOVIES = [
  work('Le Témoin du troisième', 'window', 'night', 'Policier', 'Une insomniaque voit la même lumière s’allumer chaque nuit dans un appartement vide.'),
  work('Sous les sapins noirs', 'forest', 'pine', 'Drame', 'Deux frères rouvrent la scierie de leur père et découvrent pourquoi elle avait fermé.'),
  work('Grande marée', 'sea', 'ice', 'Drame', 'Le temps d’une marée, un village entier part chercher un enfant sur l’estran.'),
  work('Minuit moins une', 'clock', 'red', 'Policier', 'Une horlogère dispose d’une nuit pour réparer la seule preuve de son innocence.'),
  work('Dernière station', 'road', 'sand', 'Aventure', 'Une pompiste traverse le désert pour livrer le dernier plein de sa carrière.'),
  work('Trois îles', 'islands', 'teal', 'Aventure', 'Trois cartographes, trois îles, et une quatrième que personne n’a dessinée.'),
  work('Cargo de nuit', 'ship', 'dusk', 'Policier', 'Une mécanicienne découvre que le navire ne suit plus la route annoncée.'),
  work('Col fermé', 'summit', 'ice', 'Drame', 'La neige bloque huit inconnus dans une auberge prévue pour quatre.'),
  work('Terminus Sud', 'train', 'sand', 'Comédie', 'Un contrôleur rate son propre train et poursuit ses passagers à vélo.'),
  work('Signal faible', 'rings', 'violet', 'Science-fiction', 'Une radio amateur capte un message envoyé le lendemain.'),
  work('Sortie B', 'maze', 'moss', 'Comédie', 'Deux agents d’entretien se perdent dans le centre commercial qu’ils ferment.'),
  work('Coupure générale', 'storm', 'night', 'Drame', 'Un orage éteint la ville. Les voisins se parlent pour la première fois.'),
  work('La Serre', 'garden', 'rose', 'Drame', 'Une botaniste hérite d’un jardin où rien ne fane.'),
  work('La Ville à l’envers', 'city', 'violet', 'Science-fiction', 'Un matin, les habitants se réveillent dans l’appartement d’un autre.'),
  work('Feu fixe', 'lighthouse', 'red', 'Policier', 'Le phare s’est éteint onze minutes. Quelqu’un a profité du noir.'),
  work('Soleil de quatre heures', 'beach', 'rose', 'Comédie', 'Une colonie de vacances est livrée à elle-même après le départ du directeur.'),
  work('Quai numéro neuf', 'train', 'night', 'Drame', 'Chaque vendredi, la même femme attend un train qui ne figure sur aucun horaire.'),
  work('Le Sentier bleu', 'forest', 'ice', 'Aventure', 'Une guide suit les marques peintes par son grand-père, bien au-delà de la carte.'),
  work('Carte muette', 'islands', 'sand', 'Aventure', 'Un géographe amnésique tente de reconnaître son propre pays.'),
  work('Avis d’orage', 'storm', 'teal', 'Drame', 'Une ferme, deux sœurs et une récolte à rentrer avant la nuit.'),
  work('Le Temps des rouages', 'clock', 'sand', 'Science-fiction', 'Dans une usine sans horloge, une ouvrière se met à compter.'),
  work('Neige de mai', 'summit', 'rose', 'Drame', 'Un mariage en altitude, une tempête, et personne pour redescendre.'),
  work('Fenêtres allumées', 'city', 'dusk', 'Comédie', 'Un livreur connaît tout l’immeuble, sauf sa voisine de palier.'),
  work('Le Jardin d’Alma', 'garden', 'moss', 'Drame', 'Alma plante une fleur pour chaque personne qui a quitté le village.'),
  work('Vent d’ouest', 'sea', 'dusk', 'Aventure', 'Une course à la voile tourne au sauvetage.'),
  work('Le Labyrinthe de craie', 'maze', 'night', 'Fantastique', 'Un dessin d’enfant sur le trottoir s’agrandit toutes les nuits.'),
  work('Borne 214', 'road', 'red', 'Policier', 'Toutes les voitures disparues sont passées par le même kilomètre.'),
  work('L’Écho', 'rings', 'teal', 'Fantastique', 'Au fond de la vallée, l’écho a commencé à répondre autre chose.'),
  work('Les Nuits du phare', 'lighthouse', 'dusk', 'Drame', 'Deux gardiens que tout oppose partagent un hiver, une radio et un secret.'),
  work('L’Hiver au refuge', 'summit', 'night', 'Aventure', 'Une gardienne de refuge accueille un randonneur que personne n’attendait.'),
]

export const SERIES = [
  work('Les Veilleurs', 'lighthouse', 'night', 'Policier', 'Sur une côte où les phares s’éteignent un à un, une ancienne garde-côte reprend du service.'),
  work('Quartier des Tilleuls', 'city', 'moss', 'Comédie', 'Cinquante ans de voisinage, vingt saisons de réunions de copropriété.'),
  work('Rouages', 'clock', 'violet', 'Science-fiction', 'Chaque épisode dure une heure. La même.'),
  work('Archipel Nord', 'islands', 'ice', 'Drame', 'Une institutrice arrive sur une île où il ne reste que quatre élèves.'),
  work('Ligne de crête', 'summit', 'dusk', 'Aventure', 'Une équipe de secours en montagne, un hiver qui ne finit pas et des disparus qui reviennent.'),
  work('Fréquence perdue', 'rings', 'red', 'Policier', 'Une émission de nuit reçoit l’appel d’un auditeur disparu depuis dix ans.'),
  work('La Route du sel', 'road', 'rose', 'Aventure', 'Une famille de transporteurs reprend la plus ancienne route du pays.'),
  work('Haute mer', 'ship', 'teal', 'Drame', 'Six mois à bord d’un navire océanographique, sans escale.'),
  work('Passage à niveau', 'train', 'dusk', 'Comédie', 'Le garde-barrière sait tout de ceux qui attendent.'),
  work('Les Voix du bois', 'forest', 'violet', 'Fantastique', 'Les arbres abattus dans l’année ont tous été plantés le même jour.'),
  work('Avant l’orage', 'storm', 'rose', 'Drame', 'Trois générations sous le même toit, et l’été le plus chaud du siècle.'),
  work('Craie', 'maze', 'teal', 'Policier', 'Une professeure de mathématiques résout les affaires que la police a rendues.'),
  work('Herbes folles', 'garden', 'dusk', 'Comédie', 'Une jardinerie en faillite, neuf employés et aucun plan.'),
  work('Équinoxe', 'sea', 'violet', 'Science-fiction', 'La marée n’est pas redescendue ce matin.'),
  work('Rue du Point-du-Jour', 'window', 'teal', 'Drame', 'Un immeuble, un étage par épisode.'),
  work('Les Beaux Restes', 'beach', 'teal', 'Comédie', 'Hors saison, une station balnéaire n’a plus que ses habitants à divertir.'),
]

const EPISODES = [
  'Premier hiver', 'La Cordée', 'Ce que dit la neige', 'Une lumière au col', 'Le Carnet rouge', 'Personne au refuge', 'La Longue Nuit', 'Redescendre',
  'Le Retour', 'Fausse piste', 'Versant nord', 'Les Absents', 'Deux heures d’avance', 'Le Vieux Pont', 'Silence radio', 'Au sommet',
]
const CHANNELS = [
  'Le Fil Info', 'Ciné Minuit', 'Grand Stade', 'Terres Lointaines', 'Les Petits Curieux', 'Scène Ouverte', 'Ma Région', 'À Table', 'Histoires Vraies',
  'Le Fil Météo', 'Ciné Matinée', 'Petit Stade', 'Fonds Marins', 'Dessins et Cie', 'Nuit Blanche', 'Bricole et Jardin', 'Séries en Boucle', 'Archives',
]
export const PROGRAMS = ['Le journal', 'Film : Vent d’ouest', 'Finale en direct', 'Au bout du fleuve', 'L’heure des histoires', 'Concert de quartier', 'Le marché du jour', 'Cuisine de saison', 'L’enquête']
/** @type {Record<string, readonly string[]>} */
const CATEGORIES = {
  get_live_categories: ['Infos', 'Cinéma', 'Sport', 'Découverte', 'Jeunesse', 'Musique'],
  get_vod_categories: ['Nouveautés', 'Drame', 'Policier', 'Aventure', 'Comédie', 'Science-fiction'],
  get_series_categories: ['Séries du moment', 'Policier', 'Comédie', 'Drame'],
}

export const SHOWCASE_USERNAME = 'salon'
export const SHOWCASE_SIZE = { live: CHANNELS.length, movies: MOVIES.length, series: SERIES.length }

// ---------------------------------------------------------------- pictures

const escape = (/** @type {string} */ text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** @param {string} title @param {number} index @param {string} color */
function lettering(title, index, color) {
  /** @type {string[]} */
  const lines = []
  for (const word of title.toLocaleUpperCase('fr').split(' ')) {
    const last = lines.at(-1)
    if (last !== undefined && `${last} ${word}`.length <= 11) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  // Width of a capital letter, compared with the size of the text.
  const [font, ratio] = /** @type {const} */ ([['Georgia, serif', 0.8], ['Arial Black, Arial, sans-serif', 0.86], ['Trebuchet MS, Verdana, sans-serif', 0.68]])[index % 3]
  const size = Math.min(44, Math.floor(256 / ratio / Math.max(...lines.map(({ length }) => length))), Math.floor(98 / lines.length))
  const [x, anchor] = index % 2 ? [150, 'middle'] : [24, 'start']
  return `<g font-family="${font}" font-weight="700" font-size="${size}" fill="${color}" text-anchor="${anchor}">`
    + lines.map((text, row) => `<text x="${x}" y="${78 + size * (row + 0.7) * 1.05}">${escape(text)}</text>`).join('') + '</g>'
}

/** @param {Work} subject @param {number} index @param {boolean} wide A picture in 16:9, without the title. */
function draw({ title, scene, palette: name }, index, wide) {
  const palette = PALETTES[name]
  const isLightSky = ['ice', 'sand', 'rose', 'moss'].includes(name)
  return `<svg xmlns="http://www.w3.org/2000/svg" ${wide ? 'width="640" height="360" viewBox="0 215 300 169"' : 'width="300" height="450"'}>`
    + `<linearGradient id="sky" x2="0" y2="1"><stop stop-color="${palette[0]}"/><stop offset=".8" stop-color="${palette[1]}"/></linearGradient>`
    + '<path d="M0,0 H300 V450 H0 Z" fill="url(#sky)"/>'
    + SCENES[scene](palette, randomFrom(index + 7)) + (wide ? '' : lettering(title, index, isLightSky ? palette[3] : palette[4])) + '</svg>'
}

/** @param {number} index */
function drawLogo(index) {
  const [, middle, , near, light] = Object.values(PALETTES)[index % 10]
  const initials = CHANNELS[index].split(' ').filter((word) => /^\p{Lu}/u.test(word)).map((word) => word[0]).slice(-2).join('')
  const shape = [disc(100, 100, 92, middle), path('M16,44 H184 V156 H16 Z', middle), path('M100,6 L194,100 L100,194 L6,100 Z', middle)][index % 3]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">${shape}`
    + `<text x="100" y="125" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="70" fill="${near}" stroke="${light}" stroke-width="10" paint-order="stroke" text-anchor="middle">${initials}</text></svg>`
}

/** @param {string} pathname @returns {string | null} */
export function showcaseImage(pathname) {
  const match = /^\/showcase\/(live|movie|series|backdrop|episode)\/(\d+)(?:-(\d+))?\.svg$/.exec(pathname)
  if (!match) return null
  const [, kind, id, episode] = match
  const index = Number(id)
  if (kind === 'live') return index < CHANNELS.length ? drawLogo(index) : null
  const subject = (kind === 'movie' || kind === 'backdrop' ? MOVIES : SERIES)[index]
  if (!subject) return null
  return draw(subject, index + (kind === 'series' ? 100 : 0) + Number(episode ?? 0) * 31, kind === 'backdrop' || kind === 'episode')
}

// ---------------------------------------------------------------- answers

/** @typedef {Record<string, unknown>} Fields */
/** @typedef {{ info: Fields, movie_data: Fields & { stream_id: number } }} MovieAnswer */
/** @typedef {Fields & { id: string, episode_num: number, info: Fields }} Episode */
/** @typedef {{ info: Fields, seasons: Fields[], episodes: Record<string, Episode[]> }} SeriesAnswer */

const EPISODES_PER_SEASON = 8

/**
 * Puts the invented titles and pictures in the usual answers of the fake provider.
 * @param {string} action @param {unknown} answer @param {string} origin @param {number} firstVodId
 */
export function dressShowcase(action, answer, origin, firstVodId) {
  /** @param {string} kind @param {number | string} name */
  const image = (kind, name) => `${origin}/showcase/${kind}/${name}.svg`
  const names = CATEGORIES[action]
  if (names) return names.map((name, index) => ({ category_id: String(index + 1), category_name: name, parent_id: 0 }))

  switch (action) {
    case 'get_live_streams':
      return dressList(answer, (index) => ({ name: CHANNELS[index], stream_icon: image('live', index), category_id: categoryAt('get_live_categories', index) }))
    case 'get_vod_streams':
      return dressList(answer, (index) => ({ ...movieFields(index), stream_icon: image('movie', index), category_id: categoryAt('get_vod_categories', index) }))
    case 'get_series':
      return dressList(answer, (index) => seriesFields(index, image))
    case 'get_vod_info': {
      if (hasNoDetail(answer)) return answer
      const { info, movie_data: data } = /** @type {MovieAnswer} */ (answer)
      const index = data.stream_id - firstVodId
      const { name, rating } = movieFields(index)
      const { plot, genre } = MOVIES[index]
      return {
        info: { ...info, plot, genre, rating, movie_image: image('movie', index), backdrop_path: [image('backdrop', index)], releasedate: `${yearAt(index)}-03-08` },
        movie_data: { ...data, name },
      }
    }
    case 'get_series_info': {
      if (hasNoDetail(answer)) return answer
      const { info, seasons, episodes } = /** @type {SeriesAnswer} */ (answer)
      const index = Math.floor(Number(episodes['1'][0].id) / 10_000) - firstVodId
      const fields = seriesFields(index, image)
      /** @param {string} season @param {Episode} episode */
      const dressEpisode = (season, episode) => {
        const position = (Number(season) - 1) * EPISODES_PER_SEASON + episode.episode_num - 1
        const code = `S${season.padStart(2, '0')}E${String(episode.episode_num).padStart(2, '0')}`
        return {
          ...episode,
          title: `${fields.name} - ${code} - ${EPISODES[position % EPISODES.length]}`,
          info: { ...episode.info, movie_image: image('episode', `${index}-${episode.episode_num}`) },
        }
      }
      return {
        info: { ...info, ...fields },
        seasons: seasons.map((season) => ({ ...season, cover: fields.cover })),
        episodes: Object.fromEntries(Object.entries(episodes).map(([season, list]) => [season, list.map((episode) => dressEpisode(season, episode))])),
      }
    }
    case 'get_short_epg': {
      const { epg_listings: programs } = /** @type {{ epg_listings: { id: string }[] }} */ (answer)
      return {
        epg_listings: programs.map((program, position) => {
          const channel = Math.floor(Number(program.id) / 100)
          return { ...program, title: Buffer.from(PROGRAMS[(channel + position * 4) % PROGRAMS.length], 'utf8').toString('base64') }
        }),
      }
    }
    default:
      return answer
  }
}

/** The provider answers `info: []` when it does not know the content. @param {unknown} answer */
const hasNoDetail = (answer) => Array.isArray(/** @type {{ info: unknown }} */ (answer).info)
/** @param {unknown} answer @param {(index: number) => Fields} fields */
const dressList = (answer, fields) => /** @type {Fields[]} */ (answer).map((entry, index) => ({ ...entry, ...fields(index) }))
/** @param {string} action @param {number} index */
const categoryAt = (action, index) => String((index % CATEGORIES[action].length) + 1)
/** @param {number} index */
const yearAt = (index) => 2025 - ((index * 3) % 14)
/** @param {number} index */
const ratingAt = (index) => (6 + ((index * 7) % 29) / 10).toFixed(1)
/** @param {number} day */
const addedOn = (day) => String(1_760_000_000 + day * 86_400)

/** @param {number} index */
const movieFields = (index) => ({ name: `${MOVIES[index].title} (${yearAt(index)})`, rating: ratingAt(index), added: addedOn(index) })

/** @param {number} index @param {(kind: string, name: number) => string} image */
function seriesFields(index, image) {
  const { title, plot, genre } = SERIES[index]
  return {
    name: title, plot, genre, cover: image('series', index), releaseDate: `${yearAt(index)}-09-12`, rating: ratingAt(index + 3),
    last_modified: addedOn((index * 5) % SERIES.length), category_id: categoryAt('get_series_categories', index),
  }
}
