# Construire et modifier ZkPlayer

Merci de votre intérêt ! Ce document s'adresse aux personnes qui modifient le code. Pour utiliser ZkPlayer, le [README](README.md) suffit. Les échanges suivent le [code de conduite](CODE_OF_CONDUCT.md).

Pour un changement important, [ouvrez d'abord une demande](https://github.com/Zyksa/ZkIptvPlayer/issues/new/choose) : on en parle avant que vous y passiez du temps.

## Démarrer

Il faut [Git](https://git-scm.com/) et [Node.js](https://nodejs.org/) 20.19 ou plus récent. L'intégration continue utilise Node 24.

```bash
git clone https://github.com/Zyksa/ZkIptvPlayer.git
cd ZkIptvPlayer
npm ci
npm run dev:test
```

`dev:test` ouvre un serveur de développement avec un faux fournisseur et un VLC simulé : aucun abonnement n'est nécessaire, et le vrai VLC n'est jamais lancé. Il affiche l'adresse à ouvrir et les identifiants. Le nom d'utilisateur choisit le comportement du fournisseur (panne, abonnement expiré, 200 000 titres) : la liste est en tête de [fake-provider.mjs](tests/fixtures/fake-provider.mjs).

| Commande | Effet |
|---|---|
| `npm run dev:test` | Développement, avec le faux fournisseur et le VLC simulé, sur des ports libres |
| `npm run dev` | Développement sur `localhost:1420`, avec le vrai VLC et votre fournisseur |
| `npm run web` | Construit l'interface, démarre le serveur local et ouvre le navigateur |
| `npm run web:start` | Démarre le serveur sans reconstruire |
| `npm run serve:test` | Sert l'interface construite, avec le faux fournisseur et le VLC simulé |

Pendant `npm run dev:test`, deux pages montrent chaque composant dans tous ses états : `/demo/ui.html` et `/demo/media.html?provider=<adresse du fournisseur>`. L'adresse du fournisseur s'affiche au démarrage.

Sous Windows, `start-web.bat` installe les dépendances puis lance `npm run web`.

`npm run web -- --no-open` n'ouvre pas le navigateur. Deux variables d'environnement changent le serveur : `PORT` (14300 par défaut) et `ZKPLAYER_VLC_PATH`, le chemin complet de VLC. Le navigateur rattache les données à l'adresse : un autre port montre un ZkPlayer vide.

## Organisation

ZkPlayer a deux modes, avec la même interface Vue 3 :

- **navigateur**, le mode principal : `server/`, un serveur Node sans dépendance, lit les catalogues, que le navigateur ne peut pas lire lui-même, et pilote VLC par son interface HTTP ;
- **bureau**, expérimental : `src-tauri/`, une application Tauri 2 dont le relais local utilise FFmpeg.

| Dossier | Contenu |
|---|---|
| `src/contracts/` | Types partagés par l'interface, le serveur et l'application de bureau |
| `src/domain/` | Analyse des playlists et des réponses, recherche, messages d'erreur. Sans Vue ni réseau |
| `src/storage/` | Données de l'utilisateur, une clé par compte, et reprise des données de la version 1 |
| `src/provider/`, `src/workers/` | Téléchargement et analyse du catalogue, hors du fil principal |
| `src/platform/` | Ce qui diffère entre le navigateur et le bureau |
| `src/stores/`, `src/views/`, `src/components/`, `src/ui/` | État, écrans et composants |
| `src/player/` | Lecteur intégré de l'application de bureau |
| `packaging/windows/` | Lanceur, installation et désinstallation |
| `tests/` | Faux fournisseur, VLC simulé et tests dans le navigateur |
| `demo/` | Galeries de composants, pour le développement seulement |

## Vérifier une modification

```bash
npm run check                      # types, tests unitaires, construction
npx playwright install chromium    # une seule fois
npm run test:e2e                   # tests dans Chromium, sur l'interface construite
npm run test:scripts               # scripts de publication
npm run test:perf                  # facultatif : temps mesurés avec 200 000 titres
```

Pour l'archive Windows, sous Windows seulement :

```bash
npm run package:web                # écrit dist-web/
npm run test:package               # lanceur, installation, désinstallation, dans un dossier temporaire
```

Pour l'application de bureau, dans `src-tauri/`, après `npm run build:web` :

```bash
cargo fmt --all -- --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked --all-targets
```

L'intégration continue relance tout cela sous Windows et Ubuntu.

Quelques règles :

- les textes de l'interface sont en français, le code et les commentaires en anglais ;
- une adresse de lecture, un identifiant ou un mot de passe ne va jamais dans la console, un message d'erreur, les favoris ou l'historique ;
- un test ne lance jamais le vrai VLC ;
- les données d'un fournisseur sont recopiées champ par champ, après vérification.

## Captures de la documentation

```bash
npm run screenshots
```

La commande construit l'interface, la remplit avec un catalogue inventé ([showcase.mjs](tests/fixtures/showcase.mjs)) et réécrit `docs/images/`. `npm run screenshots -- --only home,series` en refait une partie. N'ajoutez ni marque, ni logo de chaîne, ni affiche réelle.

## Application de bureau

Il faut en plus [Rust](https://www.rust-lang.org/tools/install) et les [outils demandés par Tauri](https://v2.tauri.app/start/prerequisites/). Sous Debian et Ubuntu :

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev \
  librsvg2-dev build-essential \
  gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad \
  gstreamer1.0-plugins-ugly gstreamer1.0-libav
```

```bash
npm run tauri dev                  # développement
npm run build:tauri                # installeurs, dans src-tauri/target/release/bundle/
```

`npm run build:tauri:signed` signe en plus les installeurs pour la mise à jour automatique. La clé se lit dans `src-tauri/tauri.key`, ignoré par Git, ou dans les variables de [.env.example](.env.example). Cette signature sert à l'application pour vérifier ses mises à jour : Windows ne la connaît pas.

## Publier une version

1. Écrivez la section `## [x.y.z]` de [CHANGELOG.md](CHANGELOG.md). Elle devient le texte de la version sur GitHub et dans l'application de bureau.
2. Fusionnez dans `main` et attendez que l'intégration continue réussisse.
3. Sur `main`, lancez `npm run release:bump -- x.y.z` : la version est écrite dans les cinq fichiers, enregistrée et étiquetée, sans rien envoyer. Le script affiche les deux commandes `git push` à lancer. Si les fichiers portent déjà le bon numéro, il indique la commande `git tag`.
4. L'étiquette lance [release.yml](.github/workflows/release.yml). Approuvez l'environnement `release` pour signer l'application de bureau. Si elle échoue, la version navigateur est préparée quand même.
5. Relisez le brouillon créé sur GitHub, puis publiez-le. La commande d'installation ne trouve que les versions publiées.

Le script d'installation est lu sur `main` : une modification de `packaging/windows/install.ps1` vaut pour tout le monde dès sa fusion, avant toute version.
