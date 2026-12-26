# ZkPlayer

ZkPlayer affiche les chaînes, les films et les séries de votre abonnement IPTV dans votre navigateur, et les lit dans VLC. Il est gratuit et se souvient de l'endroit où vous vous êtes arrêté.

![L'accueil de ZkPlayer : les vidéos à reprendre, les chaînes favorites et les films ajoutés récemment](docs/images/home.webp)

**ZkPlayer ne fournit aucune chaîne ni aucun film.** Il vous faut un abonnement IPTV ou une playlist. Les titres et les affiches des captures sont inventés.

## Installer sous Windows

Il vous faut un PC sous Windows en 64 bits. ZkPlayer est essayé sous Windows 11 ; il devrait fonctionner aussi sous Windows 10.

1. Installez [VLC](https://www.videolan.org/vlc/), si vous ne l'avez pas déjà.
2. Faites un clic droit sur le bouton Démarrer et choisissez **Terminal** ou **Windows PowerShell**. Collez cette ligne, puis appuyez sur Entrée :

   ```powershell
   irm https://raw.githubusercontent.com/Zyksa/ZkIptvPlayer/main/packaging/windows/install.ps1 | iex
   ```

3. ZkPlayer s'ouvre dans votre navigateur. Collez le lien ou le message de votre fournisseur, puis cliquez sur **Se connecter**.

Les fois suivantes, utilisez le raccourci **ZkPlayer** du Bureau ou du menu Démarrer.

<details>
<summary>Ce que fait cette commande</summary>

Elle télécharge ZkPlayer depuis [la page des versions](https://github.com/Zyksa/ZkIptvPlayer/releases/latest), vérifie que le fichier est intact, l'installe dans votre dossier utilisateur et crée les raccourcis. Elle ne demande pas les droits d'administrateur. Vous pouvez [lire le script](packaging/windows/install.ps1) avant de le lancer.

Elle n'installe pas VLC. S'il manque, elle propose d'ouvrir sa page officielle.

</details>

### Installer sans la commande

1. Téléchargez `ZkPlayer-web-<version>-windows-x64.zip` depuis [la page des versions](https://github.com/Zyksa/ZkIptvPlayer/releases/latest).
2. Avant de l'extraire, faites un clic droit sur l'archive, choisissez **Propriétés**, cochez **Débloquer**, puis validez.
3. Faites un clic droit sur l'archive, puis **Extraire tout**.
4. Dans le dossier extrait, ouvrez `ZkPlayer.cmd`.

Cette méthode ne crée pas de raccourci.

## Windows bloque le lancement ?

Sur certains PC sous Windows 11, une protection nommée Smart App Control refuse les fichiers `.bat`, `.cmd`, `.ps1` et les raccourcis téléchargés, quel que soit leur auteur ([liste de Microsoft](https://support.microsoft.com/fr-fr/topic/smart-app-control-has-blocked-an-app-with-a-dangerous-file-extension-60343058-66f2-4548-b978-e484e13abe89)). C'est pour cela que l'installation passe par une commande : elle crée les fichiers sur votre ordinateur au lieu de vous faire ouvrir un fichier téléchargé.

- **Vous avez utilisé l'archive ZIP.** Supprimez le dossier extrait et reprenez à l'étape « Débloquer ». Si Windows refuse encore, utilisez la commande.
- **La commande est bloquée elle aussi.** [Signalez-le](https://github.com/Zyksa/ZkIptvPlayer/issues/new/choose) avec le message affiché. Nous n'avons pas encore pu l'essayer sur un PC où Smart App Control est actif.

Gardez les protections de Windows et votre antivirus activés. Aucune étape de ce guide ne demande de les couper.

## Première connexion

![La page de connexion : un champ où coller le lien ou le message du fournisseur](docs/images/connect.webp)

Le champ accepte le lien seul ou le message entier de votre fournisseur. Si vous avez plutôt une adresse, un identifiant et un mot de passe, ou un lien de playlist M3U, choisissez l'option correspondante sous le bouton.

« Rester connecté sur cet ordinateur » enregistre vos identifiants en clair dans le navigateur. Sur un ordinateur partagé, décochez cette case et déconnectez-vous avant de partir : fermer la fenêtre ne suffit pas toujours.

## Regarder

Cliquez sur une chaîne, un film ou un épisode : il s'ouvre dans VLC. La barre en bas de la page permet de mettre en pause, d'avancer ou de passer à la suite.

![La fiche d'une série, ouverte sur le dernier épisode lu, avec un bouton pour le reprendre](docs/images/series.webp)

Une série s'ouvre sur l'épisode où vous en étiez. Les épisodes s'enchaînent dans VLC ; ce réglage se coupe dans **Réglages**, puis **Lecture**.

![Les films, avec les dossiers du fournisseur à gauche](docs/images/movies.webp)

Les dossiers de votre fournisseur sont à gauche. La recherche accepte les fautes de frappe et ignore les accents. Les favoris, vos propres dossiers et l'historique se trouvent dans **Ma liste**.

Pendant que vous regardez, une fenêtre ZkPlayer reste réduite dans la barre des tâches. Ne la fermez pas : c'est elle qui retient votre position. Pour tout arrêter, utilisez **Réglages**, puis **Quitter ZkPlayer**.

## Mettre à jour ou désinstaller

**Mettre à jour.** Un message dans ZkPlayer vous prévient quand une nouvelle version existe. Relancez alors la commande d'installation. Vos favoris et votre historique sont conservés. Si vous utilisez l'archive, quittez ZkPlayer et remplacez l'ancien dossier par le nouveau.

**Désinstaller.** Dans les paramètres de Windows, ouvrez **Applications**, puis **Applications installées**, et désinstallez ZkPlayer. Vos favoris et vos identifiants restent dans le navigateur. Pour les effacer, utilisez d'abord **Réglages**, **Données**, « Se déconnecter et effacer mes données », pour chacun de vos comptes.

## En cas de problème

| Ce que vous voyez | Ce qu'il faut faire |
|---|---|
| « VLC n'est pas installé » | Installez [VLC](https://www.videolan.org/vlc/), puis cliquez sur « Vérifier à nouveau ». |
| « ZkPlayer est arrêté », ou la page `localhost:14300` ne s'ouvre pas | Ouvrez ZkPlayer avec son raccourci. C'est aussi nécessaire après un redémarrage de l'ordinateur. |
| « Cette chaîne ne répond pas » | Essayez une autre chaîne. Si les autres marchent, celle-ci est en panne chez votre fournisseur. |
| Aucune vidéo ne démarre, ou la lecture se coupe quand un autre appareil regarde | Votre abonnement limite sans doute le nombre d'écrans. Le nombre permis est dans **Réglages**, **Compte**. Arrêtez la lecture sur les autres appareils. |
| « Votre abonnement a expiré », « Ce compte est désactivé » | Contactez votre fournisseur. |
| La vidéo saccade | Dans **Réglages**, **Lecture**, choisissez une réserve de lecture plus longue. Si l'image se fige ou se déforme, désactivez l'utilisation de la carte graphique, au même endroit. |
| Vos favoris ont disparu | Vérifiez que vous utilisez le même navigateur et le même compte. Une fenêtre de navigation privée ne les montre pas. |
| « Le port 14300 est déjà utilisé » | Fermez l'autre programme, ou l'ancienne version de ZkPlayer, puis relancez. |
| « irm n'est pas reconnu » | Vous êtes dans l'Invite de commandes. Ouvrez **Windows PowerShell** et recommencez. |

Toujours bloqué ? [Décrivez le problème](https://github.com/Zyksa/ZkIptvPlayer/issues/new/choose) et joignez le texte de **Réglages**, **Diagnostic**, « Copier le diagnostic ». Il ne contient ni identifiant, ni mot de passe, ni adresse de serveur. Ne publiez jamais le lien de votre fournisseur : il contient votre mot de passe.

## Vos données

Vos comptes, vos favoris et votre historique restent dans votre navigateur. ZkPlayer n'a ni serveur, ni compte à créer, ni mesure d'audience.

Votre ordinateur contacte :

- votre fournisseur, pour le catalogue et les vidéos ;
- les adresses d'images que votre fournisseur indique, souvent chez un autre service, pour les affiches et les logos ;
- GitHub, pour savoir si une nouvelle version existe. Cela se coupe dans **Réglages**, **Mises à jour**.

Le détail est dans [CONFIDENTIALITE.md](CONFIDENTIALITE.md).

## Application de bureau (expérimentale)

ZkPlayer existe aussi en application Windows, avec son propre lecteur. Elle est moins éprouvée : préférez la version navigateur décrite plus haut.

L'installeur `ZkPlayer.Desktop_<version>_x64-setup.exe`, sur [la page des versions](https://github.com/Zyksa/ZkIptvPlayer/releases/latest), n'est pas signé, car un certificat de signature est payant. Windows ne peut donc pas vérifier qui l'a publié :

- le plus souvent, il affiche un avertissement qui parle d'un éditeur inconnu ;
- si Smart App Control est actif, il refuse de l'ouvrir. Utilisez alors la version navigateur.

Au premier lancement, l'application propose de télécharger FFmpeg (environ 120 Mo), nécessaire pour lire beaucoup de vidéos. Elle a ses propres favoris, séparés de ceux du navigateur ; l'export et l'import, dans **Réglages**, **Données**, passent de l'une à l'autre.

## Linux et macOS

La version navigateur devrait fonctionner sous Linux et macOS avec [Node.js](https://nodejs.org/) 20.19 ou plus récent et VLC, mais la lecture n'y a pas été vérifiée :

```bash
git clone https://github.com/Zyksa/ZkIptvPlayer.git
cd ZkIptvPlayer
npm ci
npm run web
```

La page des versions propose aussi l'application de bureau pour Linux (`.AppImage` et `.deb`), sans garantie non plus. Il n'y en a pas pour macOS.

## Participer

- [Signaler un problème ou proposer une idée](https://github.com/Zyksa/ZkIptvPlayer/issues/new/choose)
- [Signaler une faille de sécurité](SECURITY.md)
- [Construire et modifier ZkPlayer](CONTRIBUTING.md)
- [Nouveautés de chaque version](CHANGELOG.md)

ZkPlayer est distribué sous [licence MIT](LICENSE).
