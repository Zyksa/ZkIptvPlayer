# Aide

- [Windows bloque le lancement](#windows-bloque-le-lancement)
- [Un problème pendant l'utilisation](#un-problème-pendant-lutilisation)
- [Installer sans la commande](#installer-sans-la-commande)
- [Mettre à jour ou désinstaller](#mettre-à-jour-ou-désinstaller)
- [Linux et macOS](#linux-et-macos)
- [L'application de bureau](#lapplication-de-bureau)
- [Demander de l'aide](#demander-de-laide)

## Windows bloque le lancement

Sur certains PC sous Windows 11, une protection nommée Smart App Control refuse les fichiers `.bat`, `.cmd`, `.ps1` et les raccourcis téléchargés, quel que soit leur auteur ([liste de Microsoft](https://support.microsoft.com/fr-fr/topic/smart-app-control-has-blocked-an-app-with-a-dangerous-file-extension-60343058-66f2-4548-b978-e484e13abe89)). C'est pour cela que l'installation passe par une commande : elle crée les fichiers sur votre ordinateur au lieu de vous faire ouvrir un fichier téléchargé.

- **Vous avez utilisé l'archive ZIP.** Supprimez le dossier extrait et reprenez à l'étape « Débloquer », [plus bas](#installer-sans-la-commande). Si Windows refuse encore, utilisez la commande du [guide d'installation](../README.md#installation).
- **La commande est bloquée elle aussi.** [Signalez-le](https://github.com/Zyksa/ZkIptvPlayer/issues/new/choose) avec le message affiché. Nous n'avons pas encore pu l'essayer sur un PC où Smart App Control est actif.

Gardez les protections de Windows et votre antivirus activés. Rien dans ce guide ne demande de les couper.

## Un problème pendant l'utilisation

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

## Installer sans la commande

1. Téléchargez `ZkPlayer-web-<version>-windows-x64.zip` depuis [la page des versions](https://github.com/Zyksa/ZkIptvPlayer/releases/latest).
2. Avant de l'extraire, faites un clic droit sur l'archive, choisissez **Propriétés**, cochez **Débloquer**, puis validez.
3. Faites un clic droit sur l'archive, puis **Extraire tout**.
4. Dans le dossier extrait, ouvrez `ZkPlayer.cmd`.

Cette méthode ne crée pas de raccourci.

## Mettre à jour ou désinstaller

**Mettre à jour.** Un message dans ZkPlayer vous prévient quand une nouvelle version existe. Relancez alors la commande d'installation. Vos favoris et votre historique sont conservés. Si vous utilisez l'archive, quittez ZkPlayer et remplacez l'ancien dossier par le nouveau.

**Désinstaller.** Dans les paramètres de Windows, ouvrez **Applications**, puis **Applications installées**, et désinstallez ZkPlayer. Si vous utilisez l'archive, quittez ZkPlayer et supprimez son dossier. Vos favoris et vos identifiants restent dans le navigateur. Pour les effacer, utilisez d'abord **Réglages**, **Données**, « Se déconnecter et effacer mes données », pour chacun de vos comptes.

## Linux et macOS

ZkPlayer devrait fonctionner sous Linux et macOS avec [Git](https://git-scm.com/), [Node.js](https://nodejs.org/) 20.19 ou plus récent et VLC, mais la lecture n'y a pas été vérifiée :

```bash
git clone https://github.com/Zyksa/ZkIptvPlayer.git
cd ZkIptvPlayer
npm ci
npm run web
```

## L'application de bureau

ZkPlayer existe aussi en application Windows, avec son propre lecteur. Elle est expérimentale : préférez la version qui s'ouvre dans le navigateur.

L'installeur `ZkPlayer.Desktop_<version>_x64-setup.exe`, sur [la page des versions](https://github.com/Zyksa/ZkIptvPlayer/releases/latest), n'est pas signé, car un certificat de signature est payant. Windows ne peut donc pas vérifier qui l'a publié :

- le plus souvent, il affiche un avertissement qui parle d'un éditeur inconnu ;
- si Smart App Control est actif, il refuse de l'ouvrir. Utilisez alors la version navigateur.

Au premier lancement, l'application propose de télécharger FFmpeg (environ 120 Mo), nécessaire pour lire beaucoup de vidéos. Elle a ses propres favoris, séparés de ceux du navigateur ; l'export et l'import, dans **Réglages**, **Données**, passent de l'une à l'autre.

Une version Linux (`.AppImage` et `.deb`) est proposée sans garantie. Il n'y en a pas pour macOS.

## Demander de l'aide

[Décrivez le problème](https://github.com/Zyksa/ZkIptvPlayer/issues/new/choose) et joignez le texte de **Réglages**, **Diagnostic**, « Copier le diagnostic ». Il ne contient ni identifiant, ni mot de passe, ni adresse de serveur.

> [!CAUTION]
> Ne publiez jamais le lien de votre fournisseur : il contient votre mot de passe.
