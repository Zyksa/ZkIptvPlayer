# Construire et modifier ZkPlayer

Merci de votre intérêt ! Ce document s'adresse aux personnes qui modifient le code. Pour utiliser ZkPlayer, le [README](README.md) suffit.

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

ZkPlayer a trois parties :

- **l'interface**, en Vue 3, s'affiche dans le navigateur et garde les données de l'utilisateur ;
- **le serveur local**, `server/`, en Node et sans dépendance, lit les catalogues, que le navigateur ne peut pas lire lui-même, et pilote VLC par son interface HTTP ;
- **VLC** lit les vidéos. ZkPlayer ne contient aucun lecteur.

| Dossier | Contenu |
|---|---|
| `src/contracts/` | Types partagés par l'interface et le serveur |
| `src/domain/` | Analyse des playlists et des réponses, recherche, messages d'erreur. Sans Vue ni réseau |
| `src/storage/` | Données de l'utilisateur, une clé par compte, et reprise des données de la version 1 |
| `src/provider/`, `src/workers/` | Téléchargement et analyse du catalogue, hors du fil principal |
| `src/platform/` | Appels au serveur local |
| `src/stores/`, `src/views/`, `src/components/`, `src/ui/` | État, écrans et composants |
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

## Publier une version

1. Dans [CHANGELOG.md](CHANGELOG.md), donnez à la section `## [À venir]` le titre `## [x.y.z]`. Elle devient le texte de la version sur GitHub.
2. Fusionnez dans `main` et attendez que l'intégration continue réussisse.
3. Sur `main`, lancez `npm run release:bump -- x.y.z` : la version est écrite dans `package.json` et `package-lock.json`, enregistrée et étiquetée, sans rien envoyer. Le script affiche les deux commandes `git push` à lancer. Si les fichiers portent déjà le bon numéro, il indique la commande `git tag`.
4. L'étiquette lance [release.yml](.github/workflows/release.yml), qui refait toutes les vérifications puis prépare un brouillon avec l'archive et ses empreintes.
5. Relisez le brouillon créé sur GitHub, puis publiez-le. La commande d'installation et les mises à jour automatiques ne trouvent que les versions publiées. Dès la publication, chaque ZkPlayer sous Windows installe cette version à sa prochaine ouverture.

Le brouillon contient aussi `latest.json`, copie de [desktop-latest.json](packaging/desktop-latest.json) : l'ancienne application de bureau cherche ce fichier dans la dernière version. Les versions 1 y trouvent la 2.0.0, la dernière à exister.

Le script d'installation est lu sur `main` : une modification de `packaging/windows/install.ps1`, ou de `install.ps1` qui l'appelle, vaut pour toute nouvelle installation dès sa fusion, avant toute version. Les mises à jour automatiques utilisent la copie livrée avec la version déjà installée : une erreur dans ce script peut empêcher les suivantes d'arriver.
