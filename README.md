<div align="center">

<img src="public/logo.svg" alt="" width="96">

# ZkPlayer

**Votre abonnement IPTV, bien rangé dans votre navigateur et lu dans VLC.**

Gratuit, en français, sans publicité et sans compte à créer.

[![Dernière version](https://img.shields.io/github/v/release/Zyksa/ZkIptvPlayer?label=version&color=FFE27A&labelColor=181818)](https://github.com/Zyksa/ZkIptvPlayer/releases/latest)
[![Tests](https://img.shields.io/github/actions/workflow/status/Zyksa/ZkIptvPlayer/ci.yml?branch=main&label=tests&labelColor=181818)](https://github.com/Zyksa/ZkIptvPlayer/actions/workflows/ci.yml)
[![Licence MIT](https://img.shields.io/badge/licence-MIT-FFE27A?labelColor=181818)](LICENSE)

[Installation](#installation) · [Fonctionnalités](#fonctionnalités) · [Questions fréquentes](#questions-fréquentes) · [Aide](docs/AIDE.md) · [Participer](CONTRIBUTING.md)

![L'accueil de ZkPlayer : les vidéos à reprendre, les chaînes favorites et les films ajoutés récemment](docs/images/home.webp)

</div>

> [!IMPORTANT]
> ZkPlayer est un lecteur. Il ne fournit aucune chaîne, aucun film et aucun abonnement : il vous faut le vôtre, ou votre propre playlist. Les titres et les affiches des captures sont inventés.

## Fonctionnalités

- **Reprendre où vous en étiez.** Un film reprend à la bonne minute, une série s'ouvre sur le bon épisode, et les épisodes s'enchaînent tout seuls, sauf si vous le désactivez dans les réglages.
- **Une recherche qui pardonne.** Une faute de frappe, des accents oubliés, des mots dans le désordre : elle trouve quand même, dans les chaînes, les films, les séries et les dossiers.
- **La télé en direct.** L'émission en cours s'affiche sur chaque chaîne, si votre fournisseur l'envoie. La vue en liste ajoute la suivante.
- **Votre liste à vous.** Favoris, dossiers personnels et historique. Vous pouvez aussi masquer les dossiers qui ne vous intéressent pas.
- **Une connexion en un collage.** Collez le lien ou le message entier de votre fournisseur, ZkPlayer s'occupe du reste. Les abonnements Xtream et les playlists M3U sont acceptés.
- **VLC, piloté depuis la page.** Pause, avance, épisode suivant, chaîne suivante, sans chercher la fenêtre de VLC.
- **Rapide, même avec un énorme catalogue.** Essayé avec 200 000 titres.
- **Plusieurs abonnements.** Chacun garde ses favoris, ses dossiers et son historique.
- **Utilisable par tous.** Tout se fait au clavier, et l'affichage peut être agrandi.

<table>
  <tr>
    <td width="50%"><img src="docs/images/series.webp" alt="La fiche d'une série, ouverte sur le dernier épisode lu, avec un bouton pour le reprendre"></td>
    <td width="50%"><img src="docs/images/search.webp" alt="La recherche du mot « nuit », qui trouve des chaînes et des films"></td>
  </tr>
  <tr>
    <td align="center">Une série s'ouvre sur le bon épisode</td>
    <td align="center">Une seule recherche pour tout</td>
  </tr>
  <tr>
    <td><img src="docs/images/live.webp" alt="Les chaînes, avec l'émission en cours et les dossiers du fournisseur à gauche"></td>
    <td><img src="docs/images/movies.webp" alt="Les films, avec les dossiers du fournisseur à gauche"></td>
  </tr>
  <tr>
    <td align="center">Les chaînes et leur programme</td>
    <td align="center">Les films, rangés par dossier</td>
  </tr>
</table>

## Installation

Il vous faut un PC sous Windows 11 en 64 bits. Windows 10 devrait convenir aussi, sans que nous l'ayons essayé.

1. Installez [VLC](https://www.videolan.org/vlc/), si vous ne l'avez pas déjà.
2. Faites un clic droit sur le bouton Démarrer et choisissez **Terminal** ou **Windows PowerShell**.
3. Collez cette ligne, puis appuyez sur Entrée :

   ```powershell
   irm https://raw.githubusercontent.com/Zyksa/ZkIptvPlayer/main/packaging/windows/install.ps1 | iex
   ```

ZkPlayer s'ouvre dans votre navigateur. Les fois suivantes, utilisez son raccourci, sur le Bureau ou dans le menu Démarrer.

<details>
<summary>Que fait cette commande ?</summary>

<br>

Elle télécharge ZkPlayer depuis [la page des versions](https://github.com/Zyksa/ZkIptvPlayer/releases/latest), vérifie que le fichier est intact, l'installe dans votre dossier utilisateur et crée les raccourcis. Elle ne demande pas les droits d'administrateur. Vous pouvez [lire le script](packaging/windows/install.ps1) avant de le lancer.

Elle n'installe pas VLC. S'il manque, elle propose d'ouvrir sa page officielle.

</details>

Vous préférez une archive ZIP, ou vous êtes sous Linux ou macOS ? Tout est dans [l'aide](docs/AIDE.md#installer-sans-la-commande).

## Premiers pas

1. **Connectez-vous.** Collez le lien ou le message de votre fournisseur, puis cliquez sur **Se connecter**. Vous avez plutôt une adresse, un identifiant et un mot de passe, ou un lien de playlist ? Choisissez cette option sous le bouton.
2. **Choisissez.** Cliquez sur une chaîne, un film ou un épisode : il s'ouvre dans VLC.
3. **Pilotez.** La barre en bas de la page met en pause, avance ou passe à la suite.
4. **Retrouvez.** Vos favoris, vos dossiers et votre historique sont dans **Ma liste**.

![La page de connexion : un champ où coller le lien ou le message du fournisseur](docs/images/connect.webp)

Pendant que vous regardez, une fenêtre ZkPlayer reste réduite dans la barre des tâches. Ne la fermez pas : c'est elle qui retient votre position. Pour quitter, arrêtez la vidéo, puis utilisez **Réglages**, **Quitter ZkPlayer**.

## Questions fréquentes

<details>
<summary><b>Est-ce que ZkPlayer donne accès à des chaînes ?</b></summary>

<br>

Non. ZkPlayer affiche ce que contient votre abonnement ou votre playlist, rien de plus. Assurez-vous d'avoir le droit de regarder ce que votre fournisseur propose.

</details>

<details>
<summary><b>Où vont mes identifiants et mes favoris ?</b></summary>

<br>

Ils restent dans votre navigateur, sur votre ordinateur. ZkPlayer n'a ni serveur, ni compte à créer, ni mesure d'audience.

« Rester connecté sur cet ordinateur » enregistre vos identifiants en clair dans le navigateur. Sur un ordinateur partagé, décochez cette case et déconnectez-vous avant de partir : fermer la fenêtre ne suffit pas toujours.

Votre ordinateur contacte votre fournisseur, les adresses d'images qu'il indique, et GitHub pour savoir si une nouvelle version existe. Ce dernier point se coupe dans les réglages. Le détail est dans [CONFIDENTIALITE.md](CONFIDENTIALITE.md).

</details>

<details>
<summary><b>Windows refuse de lancer ZkPlayer</b></summary>

<br>

Une protection de Windows 11, Smart App Control, peut bloquer les fichiers téléchargés. L'[aide](docs/AIDE.md#windows-bloque-le-lancement) explique quoi faire, sans rien désactiver.

</details>

<details>
<summary><b>Comment mettre à jour ou désinstaller ?</b></summary>

<br>

Un message vous prévient quand une nouvelle version existe : relancez alors la commande d'installation. Pour désinstaller, passez par les applications installées de Windows. Les [détails sont dans l'aide](docs/AIDE.md#mettre-à-jour-ou-désinstaller).

</details>

<details>
<summary><b>Existe-t-il une application sans navigateur ?</b></summary>

<br>

Oui, une [application Windows expérimentale](docs/AIDE.md#lapplication-de-bureau), avec son propre lecteur. Elle est moins éprouvée : la version décrite ici reste celle que nous conseillons.

</details>

Une vidéo qui saccade, une chaîne qui ne répond pas, un message d'erreur ? Regardez [les problèmes courants](docs/AIDE.md#un-problème-pendant-lutilisation).

## Participer

Un bug ou une idée ? [Ouvrez une demande](https://github.com/Zyksa/ZkIptvPlayer/issues/new/choose). Ne publiez jamais le lien de votre fournisseur : il contient votre mot de passe.

Envie de toucher au code ? `npm run dev:test` lance ZkPlayer avec un faux fournisseur et un VLC simulé : aucun abonnement n'est nécessaire. Tout est expliqué dans [CONTRIBUTING.md](CONTRIBUTING.md).

Voir aussi : [les nouveautés](CHANGELOG.md) · [la sécurité et la vérification des téléchargements](SECURITY.md)

Si ZkPlayer vous sert, une étoile sur GitHub aide d'autres personnes à le trouver.
