# Confidentialité

ZkPlayer fonctionne sur votre ordinateur. Il n'y a ni serveur ZkPlayer, ni compte à créer, ni mesure d'audience, ni publicité. Ses auteurs ne reçoivent rien de ce que vous regardez.

## Ce qui reste sur votre ordinateur

**Dans votre navigateur**, à l'adresse `localhost:14300` :

- vos comptes : adresse du serveur, identifiant et, si « Rester connecté » est coché, mot de passe ;
- vos favoris, vos dossiers, votre historique et votre position dans chaque vidéo ;
- vos réglages ;
- vos dernières recherches et votre place dans les listes, jusqu'à la fermeture de l'onglet ou la déconnexion ;
- une copie du catalogue de votre fournisseur, pour ouvrir ZkPlayer plus vite.

**Le mot de passe est enregistré en clair.** Une personne ou un programme qui utilise votre session Windows peut le lire. Sur un ordinateur partagé, décochez « Rester connecté » et déconnectez-vous avant de partir. Fermer la fenêtre ne suffit pas : un navigateur qui rouvre ses onglets au démarrage peut rouvrir votre compte. Pour un nouveau compte ouvert sans cette case, les favoris et l'historique partent avec l'onglet.

**Dans un dossier temporaire**, le temps d'ouvrir une vidéo : ZkPlayer y écrit la liste à lire pour VLC. Elle contient les adresses des vidéos, donc souvent votre mot de passe. Elle est supprimée au bout de 30 secondes, ou au prochain démarrage si ZkPlayer a été interrompu.

VLC est un programme à part, avec ses propres réglages et son propre historique.

**L'application de bureau** garde les mêmes données dans son dossier, séparé du navigateur. Elle y écrit aussi, comme la version navigateur, la liste à lire pour VLC, supprimée au bout de 30 secondes ou au plus tard au prochain démarrage. Elle tient enfin un journal technique, d'où les adresses sont retirées : sous Windows, `%LOCALAPPDATA%\com.zkplayer.desktop\logs`.

## Ce qui sort de votre ordinateur

| Vers | Quand | Ce qui est transmis |
|---|---|---|
| Votre fournisseur IPTV | À la connexion, pour le catalogue, le programme TV et chaque vidéo | Votre identifiant, votre mot de passe et ce que vous demandez |
| Les adresses d'images indiquées par votre fournisseur | À l'affichage des affiches et des logos | Votre adresse IP et l'image demandée. ZkPlayer ne charge pas une image dont l'adresse contient vos identifiants |
| GitHub | À l'ouverture, pour connaître la dernière version | Votre adresse IP et le nom « ZkPlayer ». La réponse est gardée une journée tant que ZkPlayer reste ouvert |
| GitHub, application de bureau seulement | Quand vous acceptez une mise à jour ou le téléchargement de FFmpeg | Votre adresse IP et le fichier demandé |

Pour ne plus interroger GitHub, ouvrez **Réglages**, **Mises à jour**, et désactivez « Vérifier automatiquement ». Pour ne plus demander le programme TV, ouvrez **Réglages**, **Affichage**, et désactivez « Programme TV ».

Si l'adresse de votre fournisseur commence par `http://`, vos identifiants circulent sans chiffrement et peuvent être lus sur le réseau, par exemple sur un Wi-Fi public. **Réglages**, **Compte**, « Connexion chiffrée » vous dit ce qu'il en est. Seul votre fournisseur peut proposer une adresse en `https://`.

## Effacer vos données

- **Se déconnecter** retire le mot de passe. Vos favoris et votre historique attendent votre retour.
- **Réglages**, **Données**, « Se déconnecter et effacer mes données » retire aussi les favoris, les dossiers et l'historique du compte. Recommencez pour chaque compte.
- Désinstaller ZkPlayer ne touche pas aux données du navigateur. Vous pouvez aussi les supprimer dans les réglages du navigateur, à la rubrique des données de sites, pour « localhost ».

## Partager sans se trahir

« Exporter mes données » et « Copier le diagnostic » ne contiennent ni identifiant, ni mot de passe, ni adresse de serveur. L'export contient en revanche la liste de ce que vous avez regardé.

Ne publiez jamais le lien de votre fournisseur ni une capture de la page **Compte**.
