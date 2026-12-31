# Aide

- [Windows bloque le lancement](#windows-bloque-le-lancement)
- [Un problème pendant l'utilisation](#un-problème-pendant-lutilisation)
- [Installer sans la commande](#installer-sans-la-commande)
- [Mettre à jour ou désinstaller](#mettre-à-jour-ou-désinstaller)
- [Linux et macOS](#linux-et-macos)
- [Quitter l'application de bureau](#quitter-lapplication-de-bureau)
- [Demander de l'aide](#demander-de-laide)

## Windows bloque le lancement

Sur certains PC sous Windows 11, une protection nommée Smart App Control refuse les fichiers `.bat`, `.cmd`, `.ps1` et les raccourcis téléchargés, quel que soit leur auteur ([liste de Microsoft](https://support.microsoft.com/fr-fr/topic/smart-app-control-has-blocked-an-app-with-a-dangerous-file-extension-60343058-66f2-4548-b978-e484e13abe89)). C'est pour cela que l'installation passe par une commande : elle crée les fichiers sur votre ordinateur au lieu de vous faire ouvrir un fichier téléchargé.

- **Vous avez utilisé l'archive ZIP.** Supprimez le dossier extrait et reprenez à l'étape « Débloquer », [plus bas](#installer-sans-la-commande). Si Windows refuse encore, utilisez la commande du [guide d'installation](../README.md#installation).
- **La commande est bloquée elle aussi.** [Signalez-le](https://github.com/Zyksa/ZkIptvPlayer/issues/new/choose) avec le message affiché.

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
| « La mise à jour a échoué » | ZkPlayer continue avec la version précédente et réessaiera à sa prochaine ouverture. Si le message revient, relancez la commande d'installation. |
| « irm n'est pas reconnu » | Vous êtes dans l'Invite de commandes. Ouvrez **Windows PowerShell** et recommencez. |

## Installer sans la commande

1. Téléchargez `ZkPlayer-web-<version>-windows-x64.zip` depuis [la page des versions](https://github.com/Zyksa/ZkIptvPlayer/releases/latest).
2. Avant de l'extraire, faites un clic droit sur l'archive, choisissez **Propriétés**, cochez **Débloquer**, puis validez.
3. Faites un clic droit sur l'archive, puis **Extraire tout**.
4. Dans le dossier extrait, ouvrez `ZkPlayer.cmd`.

Cette méthode ne crée pas de raccourci.

## Mettre à jour ou désinstaller

**Mettre à jour.** Sous Windows, ZkPlayer installe la dernière version à son ouverture, puis se rouvre. Vos favoris et votre historique sont conservés. « Plus tard » remet la mise à jour à la prochaine ouverture, et **Réglages**, **Mises à jour** permet de désactiver les mises à jour automatiques. La version 2.1.0 et les précédentes ne se mettent pas à jour seules : relancez la commande d'installation ou, si vous utilisez l'archive, quittez ZkPlayer et remplacez l'ancien dossier par le nouveau.

**Désinstaller.** Dans les paramètres de Windows, ouvrez **Applications**, puis **Applications installées**, et désinstallez ZkPlayer. Si vous utilisez l'archive, quittez ZkPlayer et supprimez son dossier. Vos favoris et vos identifiants restent dans le navigateur. Pour les effacer, utilisez d'abord **Réglages**, **Données**, « Se déconnecter et effacer mes données », pour chacun de vos comptes.

## Linux et macOS

ZkPlayer devrait fonctionner sous Linux et macOS avec [Git](https://git-scm.com/), [Node.js](https://nodejs.org/) 20.19 ou plus récent et VLC, mais la lecture n'y a pas été vérifiée :

```bash
git clone https://github.com/Zyksa/ZkIptvPlayer.git
cd ZkIptvPlayer
npm ci
npm run web
```

## Quitter l'application de bureau

ZkPlayer a existé en application, avec son propre lecteur. Smart App Control, une protection de Windows 11, peut la bloquer. Elle s'arrête à la version 2.0.0 et ne reçoit plus de corrections. Pour passer à la version qui s'ouvre dans le navigateur sans perdre vos favoris, vos dossiers et votre historique :

1. Ouvrez l'application. Si elle propose la version 2.0.0, acceptez : les versions précédentes ne savent pas exporter vos données.
2. Dans l'application, ouvrez **Réglages**, **Données**, et choisissez « Exporter mes données ».
3. Installez [ZkPlayer](../README.md#installation) et connectez-vous avec le même compte. Sous Linux, suivez [Linux et macOS](#linux-et-macos).
4. Dans le navigateur, ouvrez **Réglages**, **Données**, choisissez « Importer mes données » et ouvrez le fichier exporté.
5. Avec plusieurs comptes, recommencez les étapes 2 à 4 pour chacun : un fichier ne contient que le compte ouvert.
6. Quand tout est dans le navigateur, retirez votre mot de passe de l'application : **Réglages**, **Données**, « Se déconnecter et effacer mes données », pour chaque compte.
7. Désinstallez « ZkPlayer Desktop » depuis les applications installées de Windows.

## Demander de l'aide

[Décrivez le problème](https://github.com/Zyksa/ZkIptvPlayer/issues/new/choose) et joignez le texte de **Réglages**, **Diagnostic**, « Copier le diagnostic ». Il ne contient ni identifiant, ni mot de passe, ni adresse de serveur.

> [!CAUTION]
> Ne publiez jamais le lien de votre fournisseur : il contient votre mot de passe.
