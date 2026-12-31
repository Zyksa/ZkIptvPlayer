# Changelog

Toutes les évolutions importantes de ZkPlayer sont répertoriées ici.

## [2.2.0] - 2026-12-31

### Mises à jour

- Sous Windows, ZkPlayer se met à jour tout seul. À l'ouverture, il télécharge la dernière version, l'installe et se rouvre. « Plus tard » remet la mise à jour à la prochaine ouverture.
- Si l'installation échoue, la version précédente se rouvre.
- Pour installer les nouvelles versions vous-même, désactivez « Mettre à jour automatiquement » dans **Réglages**, **Mises à jour**.

Cette version s'installe encore à la main, avec la commande d'installation. Les suivantes arriveront seules.

## [2.1.0] - 2026-12-30

L'application de bureau s'arrête à la version 2.0.0. ZkPlayer s'ouvre dans votre navigateur et lit les vidéos dans VLC : il n'a plus besoin de FFmpeg ni de son propre lecteur. Si vous utilisiez l'application, [l'aide](https://github.com/Zyksa/ZkIptvPlayer/blob/main/docs/AIDE.md#quitter-lapplication-de-bureau) explique comment reprendre vos favoris et votre historique.

### Installation

- La commande d'installation est plus courte et installe aussi VLC, s'il manque.
- Elle fonctionne aussi dans un terminal ouvert par un programme lancé depuis PowerShell 7.

### Accueil

- Dans « Reprendre », cliquer sur l'image relance la lecture. Cliquer ailleurs sur la carte ouvre la fiche du film ou de la série.

## [2.0.0] - 2026-12-26

ZkPlayer a été réécrit. Il s'ouvre désormais dans votre navigateur et lit les vidéos dans VLC. L'application de bureau existe toujours, à titre expérimental.

### Séries

- Une série s'ouvre sur la saison et l'épisode où vous en étiez, depuis l'accueil, la recherche, vos favoris, vos dossiers ou l'historique.
- Le bouton principal dit ce qu'il va faire : « Reprendre S2 É3 à 14 min », ou « Lire S2 É4 » quand l'épisode précédent est terminé.
- Les épisodes s'enchaînent dans VLC, y compris d'une saison à l'autre.
- Quand un épisode est proposé en VF et en VOSTFR, la suite reste dans la langue que vous avez lancée.

### Connexion

- Collez le lien ou le message entier de votre fournisseur : ZkPlayer y retrouve l'adresse, l'identifiant et le mot de passe.
- Quand la connexion échoue, le message dit pourquoi : mot de passe refusé, abonnement expiré, serveur qui ne répond pas. Votre saisie est conservée.
- Vous pouvez enregistrer plusieurs comptes. Chacun a ses favoris, ses dossiers et son historique.
- Vous pouvez changer l'adresse du serveur ou le mot de passe sans perdre vos favoris.
- Votre catalogue reste affiché quand le fournisseur est en panne.

### Recherche

- Les accents, l'ordre des mots et une faute de frappe ne bloquent plus la recherche. Le titre le plus probable arrive en premier.
- La recherche trouve aussi les dossiers de votre fournisseur et les vôtres. Les résultats peuvent être triés.
- Revenir en arrière vous ramène aux mêmes résultats, au même endroit de la page.

### Lecture dans VLC

- ZkPlayer suit la lecture dans VLC et retient votre position. Un film ou un épisode reprend là où vous l'avez laissé.
- Une barre en bas de page sert à mettre en pause, avancer, reculer, changer de chaîne ou passer à l'épisode suivant.
- Les vidéos s'ouvrent l'une après l'autre dans la même fenêtre VLC, tant que ZkPlayer reste ouvert. Si vous le quittez pendant une lecture, VLC continue ; à la réouverture, la vidéo suivante s'ouvre dans une nouvelle fenêtre. Un VLC que vous avez ouvert vous-même n'est jamais fermé.
- Une chaîne qui ne répond pas est signalée, avec un bouton pour réessayer.

### Installation

- Une seule commande installe ZkPlayer sous Windows, sans droits d'administrateur. La même commande le met à jour.
- Il n'y a plus besoin d'installer Node.js. Il reste à installer VLC.
- ZkPlayer figure dans les applications installées de Windows, d'où vous pouvez le désinstaller.

### Autres nouveautés

- L'accueil montre d'abord ce que vous pouvez reprendre, puis vos chaînes favorites et les derniers ajouts.
- L'émission en cours et la suivante s'affichent sur chaque chaîne, quand votre fournisseur les envoie.
- Les très gros catalogues ne figent plus l'interface.
- Vous pouvez masquer des dossiers, agrandir l'affichage, exporter vos favoris et annuler une suppression.
- Tout s'utilise au clavier.

### Confidentialité et sécurité

- Le mot de passe n'est plus enregistré dans vos favoris ni dans votre historique.
- Se déconnecter le retire de l'ordinateur. Une case permet d'effacer aussi les favoris et l'historique.
- La police de caractères est fournie avec ZkPlayer : l'interface ne contacte plus de service extérieur pour l'afficher.

### Application de bureau (expérimentale)

- Le lecteur garde la position quand la connexion se coupe et ne redémarre plus sans fin sur une vidéo illisible.
- Avancer dans un film ne télécharge plus tout ce qui précède.
- FFmpeg, nécessaire à beaucoup de vidéos, n'est téléchargé qu'après votre accord.
- L'application trouve VLC même quand il n'est pas installé dans le dossier habituel.
- L'installeur ne propose plus d'installer VLC, et la version « .msi » n'existe plus. Si vous l'aviez installée, désinstallez-la pour ne pas garder deux ZkPlayer.

### Vos données de la version 1

À la première ouverture, ZkPlayer reprend votre compte, vos favoris, vos dossiers, votre historique et vos réglages. Les anciennes données ne sont supprimées qu'après vérification de la copie. Le catalogue est téléchargé à nouveau. Les favoris d'un autre abonnement attendent que vous vous y connectiez. Un retour à la version 1 ne retrouverait pas vos données.

L'application de bureau et le navigateur ont chacun leurs données. Pour passer de l'une à l'autre, mettez d'abord l'application de bureau à jour, puis utilisez « Exporter mes données » dans ses réglages et « Importer mes données » dans le navigateur.

## [1.1.4] - 2026-08-11

### Nouveautés

- Support Linux : générateurs AppImage et .deb, en plus des installateurs Windows.
- Téléchargement automatique de FFmpeg sous Linux (build statique).
- Ouverture des liens externes et du lecteur VLC externe fonctionnelle sous Linux.

### Corrections

- La barre de recherche temporelle ne réinitialisait plus le minuteur à 0:01 après un déplacement manuel.
- Réduction d'un bref grésillement audio lors d'une recherche dans la timeline (redémarrage de FFmpeg).

## [1.1.3] - 2026-08-10

### Maintenance

- Nettoyage des fichiers distribués avec le projet.
- Aucun changement pour vos contenus et vos réglages.

## [1.1.2] - 2026-08-10

### Nouveautés & Améliorations UI/UX

- Refonte complète de l'UI/UX et du Motion Design selon la philosophie Craft d'Emil Kowalski.
- Intégration de tokens de mouvement 60fps sur-mesure (`--ease-out-expo`, `--ease-out-quint`, `--ease-spring`).
- Réactivité tactile globale sur les boutons et cartes avec micro-enfoncement au clic (`scale(0.96)`).
- Pilule glissante animée sous les onglets de connexion (API Xtream Codes vs Lien M3U) avec transition de vue fluide.
- Animation Heart Burst (`heart-pop`) lors de la bascule d'un média en favori.
- Pop central dynamique (`play-pause-pop`) sur l'indicateur Play/Pause du lecteur vidéo et fondu d'overlay asymétrique.
- Animation d'extension sur la barre de recherche et le bouton d'effacement.

## [1.1.1] - 2026-08-08

### Nouveautés

- Créez vos propres dossiers et ajoutez-y facilement vos films, séries et chaînes.
- Ajoutez un contenu aux favoris ou à un dossier directement depuis sa carte.
- Retrouvez les favoris et dossiers personnalisés dans la navigation rapide.

### Améliorations

- Interface modernisée avec de nouvelles animations, particules et transitions.
- Installation de FFmpeg plus claire avec une progression visible.
- Lecture, stabilité et expérience générale améliorées.
- Le changelog est désormais affiché lors des mises à jour.

## [1.1.0] - 2026-08-08

- Première publication de ZkPlayer Desktop 1.1.
