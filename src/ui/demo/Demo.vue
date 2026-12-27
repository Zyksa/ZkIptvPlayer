<template>
  <a href="#contenu" class="ui-skip-link">Aller au contenu</a>

  <header v-if="desktop" class="demo-titlebar" data-ui-persistent>
    <img src="/logo.svg" alt="" class="mr-2 h-4 w-4">
    <span class="flex-1 truncate">ZkPlayer</span>
    <button type="button" aria-label="Réduire" @click="useToast().show({ message: 'La fenêtre serait réduite' })"><Minus class="mx-auto h-4 w-4" aria-hidden="true" /></button>
    <button type="button" aria-label="Fermer la fenêtre" @click="useToast().show({ message: 'La fenêtre serait fermée' })"><X class="mx-auto h-4 w-4" aria-hidden="true" /></button>
  </header>

  <main id="contenu" class="demo-page pb-32" tabindex="-1">
    <section class="demo-section">
      <div class="demo-row justify-between">
        <h1 class="text-display font-bold">Composants de ZkPlayer</h1>
        <img src="/logo.svg" alt="ZkPlayer" class="h-12 w-12">
      </div>
      <p class="max-w-prose text-lead text-muted">
        Le blanc agit, le jaune situe : page ouverte, dossier choisi, avancement, focus du clavier.
        Tout le reste est gris, pour laisser la couleur aux affiches.
      </p>
      <div class="demo-grid">
        <UiSwitch v-model="large" label="Affichage agrandi" help="Tout s'agrandit de 25 %, texte et boutons compris." />
        <UiSwitch v-model="desktop" label="Mode bureau" help="Ajoute la barre de titre, qui reste utilisable quand une fenêtre est ouverte." />
      </div>
    </section>

    <section class="demo-section" aria-labelledby="demo-screen">
      <h2 id="demo-screen" class="text-title font-bold">Ensemble</h2>
      <div class="demo-frame">
        <UiBanner v-if="banner" tone="warning" dismissible @dismiss="banner = false">
          Serveur injoignable. Catalogue du 26 déc., 18:40.
          <template #actions><UiButton>Réessayer</UiButton></template>
        </UiBanner>
        <div class="demo-screen">
          <nav class="demo-side" aria-label="Navigation principale">
            <a v-for="item in navigation" :key="item.label" href="#demo-screen" class="ui-item" :aria-current="item.current ? 'page' : undefined">
              <component :is="item.icon" aria-hidden="true" />
              <span class="ui-item-label">{{ item.label }}</span>
              <span v-if="item.count" class="ui-item-count">{{ item.count }}</span>
            </a>
          </nav>
          <nav class="demo-folders" aria-label="Dossiers">
            <button v-for="option in folders" :key="option.value" type="button" class="ui-item" :aria-current="folder === option.value ? 'true' : undefined" @click="folder = option.value">
              <span class="ui-item-label">{{ option.label }}</span>
            </button>
          </nav>
          <div class="grid gap-3 p-3 sm:p-4">
            <div class="demo-row min-h-toolbar justify-between">
              <h3 class="text-title font-bold">Films <span class="text-body font-normal text-muted tabular-nums">6 500</span></h3>
              <div class="demo-row">
                <UiSelect v-model="folder" class="demo-folder-select w-40" label="Dossier" hide-label :options="folders" />
                <UiSelect v-model="sort" class="w-40" label="Trier par" hide-label :options="sorts" />
              </div>
            </div>
            <ul class="demo-posters">
              <li v-for="poster in posters" :key="poster.title" class="grid content-start gap-1.5">
                <a href="#demo-screen" class="demo-poster" :style="{ background: poster.colors }">
                  <b>{{ poster.title }}</b>
                  <UiBadge v-if="poster.seen" tone="overlay"><Check aria-hidden="true" />Vu</UiBadge>
                  <UiProgress v-if="poster.progress" :value="poster.progress" :label="`Avancement de ${poster.title}`" />
                </a>
                <span class="line-clamp-2 leading-tight" aria-hidden="true">{{ poster.title }}</span>
              </li>
            </ul>
          </div>
        </div>
        <nav class="demo-tabbar" aria-label="Navigation principale, petit écran">
          <a v-for="item in navigation" :key="item.label" href="#demo-screen" class="ui-item" :aria-current="item.current ? 'page' : undefined">
            <component :is="item.icon" aria-hidden="true" />{{ item.short ?? item.label }}
          </a>
        </nav>
      </div>
    </section>

    <section class="demo-section" aria-labelledby="demo-type">
      <h2 id="demo-type" class="text-title font-bold">Textes et couleurs</h2>
      <div class="demo-grid">
        <div class="grid gap-2">
          <p class="text-display font-bold">Titre de page, 30 px</p>
          <p class="text-title font-bold">Section ou fenêtre, 21 px</p>
          <p class="text-lead">Titre d'un élément, 17 px</p>
          <p>Texte courant, 15 px. Identifiant : l1I0O8B, sans confusion possible.</p>
          <p class="text-caption text-muted">Information secondaire, 13 px. Ajouté le 26 déc.</p>
        </div>
        <ul class="grid grid-cols-2 gap-2 text-caption">
          <li v-for="swatch in swatches" :key="swatch.name" class="flex min-h-12 items-end rounded-control p-2" :class="swatch.classes">{{ swatch.name }}</li>
        </ul>
      </div>
    </section>

    <section class="demo-section" aria-labelledby="demo-buttons">
      <h2 id="demo-buttons" class="text-title font-bold">Boutons</h2>
      <div class="demo-row">
        <UiButton variant="primary" size="lg"><template #icon><Play aria-hidden="true" fill="currentColor" /></template>Reprendre à 42 min</UiButton>
        <UiButton size="lg">Depuis le début</UiButton>
      </div>
      <div class="demo-row">
        <UiButton variant="primary">Se connecter</UiButton>
        <UiButton>Vérifier à nouveau</UiButton>
        <UiButton variant="quiet">Plus tard</UiButton>
        <UiButton variant="danger">Supprimer le dossier</UiButton>
        <UiButton to="/films"><template #icon><Film aria-hidden="true" /></template>Voir la fiche</UiButton>
      </div>
      <div class="demo-row">
        <UiButton variant="primary" loading>Connexion…</UiButton>
        <UiButton loading>Vérification…</UiButton>
        <UiButton variant="primary" disabled>Se connecter</UiButton>
        <UiButton disabled>Épisode suivant</UiButton>
      </div>
      <div class="demo-row">
        <UiIconButton label="Ajouter aux favoris" :pressed="favorite" @click="favorite = !favorite">
          <Heart aria-hidden="true" :fill="favorite ? 'currentColor' : 'none'" />
        </UiIconButton>
        <UiIconButton label="Afficher en grille" variant="solid" :pressed="layout === 'grid'" @click="layout = 'grid'"><LayoutGrid aria-hidden="true" /></UiIconButton>
        <UiIconButton label="Afficher en liste" variant="solid" :pressed="layout === 'list'" @click="layout = 'list'"><List aria-hidden="true" /></UiIconButton>
        <UiIconButton label="Lire" variant="overlay" size="lg"><Play aria-hidden="true" fill="currentColor" /></UiIconButton>
        <UiIconButton label="Chaîne suivante" disabled><SkipForward aria-hidden="true" /></UiIconButton>
      </div>
    </section>

    <section class="demo-section" aria-labelledby="demo-fields">
      <h2 id="demo-fields" class="text-title font-bold">Champs</h2>
      <div class="demo-grid">
        <UiField v-model="message" label="Collez le lien ou le message reçu de votre fournisseur" multiline help="Un lien, ou un message avec l'adresse, l'identifiant et le mot de passe." />
        <UiField v-model="server" label="Adresse du serveur" type="url" placeholder="http://exemple.fr:8080" error="Cette adresse ne correspond pas à un serveur IPTV." />
        <UiField v-model="playlist" label="Nom de la playlist" optional placeholder="Ma playlist" />
        <UiPasswordField v-model="password" error="Identifiant ou mot de passe incorrect." />
        <UiField model-value="salon" label="Identifiant" disabled help="Verrouillé pendant la connexion." />
        <UiField v-model="search" type="search" label="Rechercher un titre, une chaîne ou un dossier" clearable>
          <template #leading><Search /></template>
        </UiField>
        <UiSelect v-model="buffer" label="Réserve de lecture" :options="buffers" help="Plus longue si votre connexion est instable. Le démarrage prend plus de temps." />
        <UiSelect v-model="sort" label="Tri" :options="sorts" disabled />
      </div>
      <div class="demo-grid">
        <div>
          <UiCheckbox v-model="remember" label="Rester connecté sur cet ordinateur" help="Vos identifiants sont enregistrés dans ce navigateur, en clair. Sur un ordinateur partagé, décochez et pensez à vous déconnecter." />
          <UiCheckbox v-model="evening" label="Soirées" />
          <UiCheckbox :model-value="true" label="Dossier du fournisseur" disabled />
        </div>
        <div>
          <UiSwitch v-model="autoplay" label="Enchaîner les épisodes" />
          <UiSwitch v-model="hardware" label="Décodage matériel" help="S'applique à la prochaine ouverture de VLC." />
          <UiSwitch :model-value="false" label="Programme TV" help="Votre fournisseur n'en propose pas." disabled />
        </div>
      </div>
    </section>

    <section class="demo-section" aria-labelledby="demo-tabs">
      <h2 id="demo-tabs" class="text-title font-bold">Onglets</h2>
      <UiTabs v-model="scope" label="Type de contenu" :tabs="scopes">
        <template #default="{ active }">
          <p class="pt-4 text-muted">Résultats affichés : {{ scopes.find((tab) => tab.id === active)?.label }}</p>
        </template>
      </UiTabs>
      <UiTabs v-model="season" label="Saisons" :tabs="seasons" />
    </section>

    <section class="demo-section" aria-labelledby="demo-overlays">
      <h2 id="demo-overlays" class="text-title font-bold">Menus, fenêtres et notifications</h2>
      <div class="demo-row">
        <UiMenu label="Compte" :items="accountItems" @select="onAccount">
          <template #trigger="{ props }">
            <UiButton v-bind="props">Salon<template #icon><CircleUser aria-hidden="true" /></template></UiButton>
          </template>
          <template #header>
            <p class="font-semibold">Salon</p>
            <p class="text-caption text-muted">Abonnement actif jusqu'au 14 mars 2027</p>
          </template>
        </UiMenu>
        <UiMenu label="Options de lecture" :items="playerItems" align="end" @select="speed = $event">
          <template #trigger="{ props }">
            <UiIconButton label="Options de lecture" variant="solid" v-bind="props"><Settings2 aria-hidden="true" /></UiIconButton>
          </template>
        </UiMenu>
      </div>
      <div class="demo-row">
        <UiButton @click="picker = true">Ajouter à un dossier</UiButton>
        <UiButton @click="confirm = true">Supprimer Soirées</UiButton>
        <UiButton @click="notes = true">Notes de version</UiButton>
        <UiButton @click="installing = true">Installer la mise à jour</UiButton>
      </div>
      <div class="demo-row">
        <UiButton @click="added">Notification avec annulation</UiButton>
        <UiButton @click="useToast().show({ message: 'Catalogue à jour' })">Notification simple</UiButton>
        <UiButton @click="useToast().show({ message: 'Cette chaîne ne répond pas', tone: 'error', action: { label: 'Réessayer', run: () => {} } })">Notification d'erreur</UiButton>
      </div>
    </section>

    <section class="demo-section" aria-labelledby="demo-states">
      <h2 id="demo-states" class="text-title font-bold">États</h2>
      <div class="demo-grid">
        <div class="demo-frame"><UiState kind="loading" title="Chargement des films" message="6 500 films reçus, séries en cours." :progress="0.6" /></div>
        <div class="demo-frame">
          <UiState kind="empty" title="Aucun film ne correspond à « interstelar »" message="Vérifiez l'orthographe ou cherchez dans tous les dossiers.">
            <template #actions><UiButton>Chercher partout</UiButton></template>
          </UiState>
        </div>
        <div class="demo-frame"><UiState kind="error" title="Impossible de charger les séries" message="Le serveur ne répond pas. Vérifiez votre connexion." detail="Erreur 500, réponse reçue en 1,2 s" :retrying="retrying" @retry="retry" /></div>
        <div class="demo-frame">
          <UiState kind="offline" title="ZkPlayer est arrêté" message="Relancez-le depuis son icône, puis revenez ici." @retry="retry" />
        </div>
      </div>
      <UiState kind="error" compact title="Impossible de charger le résumé" @retry="retry" />
      <UiState kind="loading" compact title="Chargement des épisodes" />
    </section>

    <section class="demo-section" aria-labelledby="demo-feedback">
      <h2 id="demo-feedback" class="text-title font-bold">Avancement, attente, bandeaux et étiquettes</h2>
      <div class="demo-grid">
        <div class="grid gap-4">
          <div class="grid gap-1.5">
            <p>Nosferatu <span class="text-caption text-muted">Reste 42 min</span></p>
            <UiProgress :value="0.55" label="Avancement de Nosferatu" text="Reste 42 min" />
          </div>
          <div class="grid gap-1.5">
            <p>Téléchargement du lecteur <span class="text-caption text-muted">72 Mo sur 120</span></p>
            <UiProgress :value="0.6" size="md" label="Téléchargement du lecteur" />
          </div>
          <div class="grid gap-1.5">
            <p>Ouverture dans VLC…</p>
            <UiProgress label="Ouverture dans VLC" />
          </div>
          <div class="demo-row">
            <UiBadge>S1 É3</UiBadge>
            <UiBadge tone="mark">Dernier épisode lu</UiBadge>
            <UiBadge tone="ok"><Check aria-hidden="true" />Actif</UiBadge>
            <UiBadge tone="danger">Expiré</UiBadge>
          </div>
        </div>
        <div class="grid gap-4">
          <div class="grid grid-cols-4 gap-3"><UiSkeleton v-for="index in 4" :key="index" shape="poster" /></div>
          <UiSkeleton shape="row" />
          <UiSkeleton shape="text" />
          <UiSkeleton class="block h-10" />
        </div>
      </div>
      <div class="demo-frame grid gap-px">
        <UiBanner tone="error">ZkPlayer est arrêté. Relancez-le depuis son icône.</UiBanner>
        <UiBanner tone="warning">
          VLC n'est pas installé. Il sert à lire les vidéos.
          <template #actions><UiButton variant="primary">Télécharger VLC</UiButton><UiButton>Vérifier à nouveau</UiButton></template>
        </UiBanner>
        <UiBanner dismissible>
          ZkPlayer 2.1.0 est disponible.
          <template #actions><UiButton>Voir les nouveautés</UiButton></template>
        </UiBanner>
      </div>
    </section>
  </main>

  <UiDialog v-model:open="picker" title="Ajouter à un dossier" description="Nosferatu">
    <div class="pt-2">
      <UiCheckbox v-model="evening" label="Soirées" />
      <UiCheckbox v-model="family" label="À voir en famille" />
    </div>
    <UiField v-model="folderName" class="pt-4" label="Nouveau dossier" :error="folderError" @keydown.enter="createFolder">
      <template #trailing><UiButton variant="quiet" @click="createFolder">Créer</UiButton></template>
    </UiField>
    <template #footer="{ close }"><UiButton variant="primary" @click="close">Terminé</UiButton></template>
  </UiDialog>

  <UiDialog v-model:open="confirm" alert size="sm" title="Supprimer le dossier Soirées ?" description="Les 12 contenus restent dans votre catalogue. Vous pourrez annuler juste après.">
    <template #footer="{ close }">
      <UiButton data-autofocus @click="close">Garder le dossier</UiButton>
      <UiButton variant="danger" @click="removeFolder">Supprimer</UiButton>
    </template>
  </UiDialog>

  <UiDialog v-model:open="notes" size="lg" title="Nouveautés de la version 2.1.0" description="La fenêtre se fermera pendant l'installation.">
    <ul class="grid gap-3 pt-4">
      <li v-for="index in 5" :key="index" class="grid gap-1">
        <p class="font-semibold">{{ ['Reprise dans VLC', 'Programme TV', 'Dossiers masqués', 'Recherche', 'Playlists'][index - 1] }}</p>
        <p class="text-muted">{{ [
          'ZkPlayer retient la position de lecture, même si vous fermez VLC directement. Le film reprend là où vous étiez.',
          'La liste des chaînes affiche le programme en cours et le suivant, quand votre fournisseur les donne.',
          'Un dossier que vous n\'ouvrez jamais peut être masqué. Il se réaffiche depuis le bas de la liste.',
          'Une faute de frappe ne bloque plus la recherche, et les mots peuvent être donnés dans le désordre.',
          'Les épisodes d\'une même série sont regroupés dans une seule fiche, par saison.',
        ][index - 1] }}</p>
      </li>
    </ul>
    <template #footer="{ close }">
      <UiButton variant="quiet" @click="close">Plus tard</UiButton>
      <UiButton variant="primary" @click="close(); installing = true">Installer et redémarrer</UiButton>
    </template>
  </UiDialog>

  <UiDialog v-model:open="installing" size="sm" :dismissible="false" title="Installation en cours" description="ZkPlayer va redémarrer. Ne fermez pas l'ordinateur.">
    <UiProgress class="mt-5" :value="0.35" size="md" label="Installation de la mise à jour" />
    <template #footer><UiButton @click="installing = false">Terminer la démonstration</UiButton></template>
  </UiDialog>

  <UiToastHost />
</template>

<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import {
  Check, CircleUser, Clapperboard, Film, Heart, House, LayoutGrid, List, LogOut, Minus, Play, RefreshCw, Search,
  Settings, Settings2, SkipForward, Star, Tv, Users, X,
} from 'lucide-vue-next'
import {
  UiBadge, UiBanner, UiButton, UiCheckbox, UiDialog, UiField, UiIconButton, UiMenu, UiPasswordField, UiProgress,
  UiSelect, UiSkeleton, UiState, UiSwitch, UiTabs, UiToastHost, useToast, type MenuItem, type TabItem,
} from '@/ui'

const large = ref(false)
const desktop = ref(false)
watchEffect(() => {
  document.documentElement.dataset.scale = large.value ? 'large' : 'normal'
  document.documentElement.dataset.platform = desktop.value ? 'desktop' : 'web'
})

const navigation = [
  { label: 'Accueil', icon: House },
  { label: 'TV en direct', short: 'TV', icon: Tv, count: '3 200' },
  { label: 'Films', icon: Film, count: '6 500', current: true },
  { label: 'Séries', icon: Clapperboard, count: '1 800' },
  { label: 'Ma liste', icon: Star, count: '27' },
]
const folder = ref('horreur')
const folders = [
  { value: '', label: 'Tous' }, { value: 'action', label: 'Action' }, { value: 'comedie', label: 'Comédie' },
  { value: 'documentaire', label: 'Documentaire' }, { value: 'horreur', label: 'Horreur' },
  { value: 'muet', label: 'Muet et patrimoine' }, { value: 'sf', label: 'Science-fiction' }, { value: 'western', label: 'Western' },
]
const sort = ref('recent')
const sorts = [
  { value: 'name_asc', label: 'Nom A-Z' }, { value: 'name_desc', label: 'Nom Z-A' },
  { value: 'recent', label: 'Ajouts récents' }, { value: 'rating', label: 'Note' },
]
// Loud on purpose: the interface has to hold next to them.
const posters = [
  { title: 'Nosferatu', colors: 'linear-gradient(160deg,#0b3b2e,#c4ff3d 70%,#063)', progress: 0.55 },
  { title: 'Metropolis', colors: 'linear-gradient(200deg,#ffb300,#ff3d00 55%,#4a0014)' },
  { title: 'Le Voyage dans la Lune', colors: 'linear-gradient(170deg,#00b8ff,#5a00ff)', seen: true },
  { title: 'Safety Last!', colors: 'linear-gradient(180deg,#ffe600,#ff9100)', progress: 0.2 },
  { title: "La Passion de Jeanne d'Arc", colors: 'linear-gradient(150deg,#fff,#c7c7c7 60%,#777)' },
  { title: 'Le Fantôme de l\'Opéra', colors: 'linear-gradient(190deg,#ff0050,#3a0016)' },
  { title: 'Le Cuirassé Potemkine', colors: 'linear-gradient(170deg,#e60000,#8a0000)' },
  { title: 'Häxan', colors: 'linear-gradient(140deg,#7a00ff,#ff00c8)', progress: 0.8 },
  { title: 'Le Mécano de la « General »', colors: 'linear-gradient(200deg,#ffd9a0,#b3541e)' },
  { title: 'Les Vampires', colors: 'linear-gradient(180deg,#111,#0a4bff)', seen: true },
  { title: 'Aelita', colors: 'linear-gradient(160deg,#00ffd5,#006c7a)' },
  { title: 'Fantômas', colors: 'linear-gradient(180deg,#ff5cad,#ffdd00)' },
]
const banner = ref(true)
const swatches = [
  { name: 'well', classes: 'bg-well text-ink' }, { name: 'ground', classes: 'bg-ground text-ink ring-1 ring-inset ring-line' },
  { name: 'panel', classes: 'bg-panel text-ink' }, { name: 'raised', classes: 'bg-raised text-ink' },
  { name: 'ink', classes: 'bg-ink text-on-light' }, { name: 'mark', classes: 'bg-mark text-on-light' },
  { name: 'muted sur panel', classes: 'bg-panel text-muted' }, { name: 'faint sur raised', classes: 'bg-raised text-faint' },
  { name: 'danger', classes: 'bg-panel text-danger' }, { name: 'warn', classes: 'bg-panel text-warn' },
]

const favorite = ref(true)
const layout = ref<'grid' | 'list'>('grid')

const message = ref('')
const server = ref('http://exemple.fr')
const playlist = ref('')
const password = ref('l1I0O8B')
const search = ref('dune')
const buffer = ref('normal')
const buffers = [
  { value: 'short', label: 'Courte' }, { value: 'normal', label: 'Normale' },
  { value: 'long', label: 'Longue' }, { value: 'very_long', label: 'Très longue' },
]
const remember = ref(true)
const autoplay = ref(true)
const hardware = ref(false)

const scope = ref('all')
const scopes: TabItem[] = [
  { id: 'all', label: 'Tout' }, { id: 'live', label: 'Chaînes', count: 91 }, { id: 'movie', label: 'Films', count: 3682 },
  { id: 'series', label: 'Séries' }, { id: 'folder', label: 'Dossiers', count: 0, disabled: true },
]
const season = ref('7')
const seasons: TabItem[] = Array.from({ length: 18 }, (_, index) => ({ id: `${index + 1}`, label: `Saison ${index + 1}` }))

const accountItems: MenuItem[] = [
  { id: 'refresh', label: 'Actualiser le catalogue', hint: 'Dernière actualisation le 26 déc., 18:40', icon: RefreshCw },
  { id: 'switch', label: 'Changer de compte', icon: Users },
  { id: 'settings', label: 'Réglages', icon: Settings },
  { id: 'signout', label: 'Se déconnecter', icon: LogOut, separated: true, danger: true },
]
function onAccount(id: string) {
  if (id === 'signout') confirm.value = true
  else useToast().show({ message: accountItems.find((item) => item.id === id)!.label })
}

const speed = ref('1')
const playerItems = computed<MenuItem[]>(() => [
  ...[['0.5', '0,5×'], ['1', 'Normale'], ['1.5', '1,5×'], ['2', '2×']].map(([id, label]) => (
    { id, label, group: 'Vitesse', kind: 'radio' as const, checked: speed.value === id })),
  { id: 'boost', label: 'Amplifier le son', kind: 'checkbox', checked: false },
  { id: 'pip', label: "Image dans l'image", disabled: true },
])

const picker = ref(false)
const confirm = ref(false)
const notes = ref(false)
const installing = ref(false)
const evening = ref(true)
const family = ref(false)
const folderName = ref('')
const folderError = ref<string | null>(null)

function createFolder() {
  folderError.value = folderName.value.trim() === 'Soirées' ? 'Vous avez déjà un dossier de ce nom.' : null
  if (folderError.value || !folderName.value.trim()) return
  useToast().show({ message: `Dossier ${folderName.value.trim()} créé` })
  folderName.value = ''
}

const added = () => useToast().undo('Ajouté à Soirées', () => { evening.value = false })
function removeFolder() {
  confirm.value = false
  useToast().undo('Dossier Soirées supprimé', () => {})
}

const retrying = ref(false)
function retry() {
  retrying.value = true
  setTimeout(() => { retrying.value = false }, 1500)
}
</script>
