# Sécurité

## Signaler une faille

N'ouvrez pas de demande publique. Utilisez le [signalement privé de GitHub](https://github.com/Zyksa/ZkIptvPlayer/security/advisories/new) : seuls les responsables du projet le lisent. Il faut un compte GitHub.

Indiquez la version de ZkPlayer, le mode utilisé (navigateur ou application de bureau) et les étapes pour reproduire le problème. Remplacez l'adresse, l'identifiant et le mot de passe de votre fournisseur par des valeurs inventées.

ZkPlayer est un projet bénévole, sans délai de réponse garanti. Seule la dernière version publiée reçoit des corrections.

## Vérifier un téléchargement

La commande d'installation vérifie seule l'empreinte de l'archive et la signature de `node.exe`. Pour vérifier un fichier à la main, comparez son empreinte avec la ligne correspondante du fichier `SHA256SUMS`, sur la même page de version :

```powershell
Get-FileHash .\ZkPlayer-web-2.0.0-windows-x64.zip
```

L'empreinte détecte un fichier abîmé. Pour savoir en plus si le fichier a bien été construit par ce dépôt, utilisez l'attestation de provenance, avec [GitHub CLI](https://cli.github.com/) :

```powershell
gh attestation verify .\ZkPlayer-web-2.0.0-windows-x64.zip --repo Zyksa/ZkIptvPlayer
```

L'installeur de l'application de bureau ne porte pas de signature Windows. Les mises à jour qu'elle télécharge sont vérifiées avec la clé publique du projet, [tauri.key.pub](src-tauri/tauri.key.pub).

## Ce que ZkPlayer protège, et ce qu'il ne protège pas

- Le serveur local n'écoute que sur `127.0.0.1` et `::1`, les adresses internes de l'ordinateur. Il refuse les autres appareils du réseau et les demandes venues d'autres sites ouverts dans le navigateur.
- Il ne distingue pas les comptes d'un même ordinateur. Pendant que ZkPlayer est ouvert, un programme lancé depuis une autre session Windows peut lui parler : voir ce qui est en cours de lecture, commander VLC ou arrêter ZkPlayer. Lancé avant ZkPlayer, il peut aussi prendre sa place à l'adresse `localhost:14300`. Vos identifiants restent dans votre navigateur, mais ne lancez pas ZkPlayer sur un ordinateur où vous vous méfiez d'un autre compte.
- Un fournisseur situé sur Internet ne peut pas rediriger ZkPlayer vers votre réseau local ni vers un autre programme de l'ordinateur.
- Il ne transmet à VLC que des adresses réseau, jamais un fichier de l'ordinateur ni une option de VLC.
- ZkPlayer commande VLC avec un mot de passe tiré au hasard à chaque lancement de VLC. Il figure sur la ligne de commande de VLC, que les programmes de votre session peuvent lire.
- Les réponses du fournisseur sont vérifiées avant d'être utilisées.
- Les identifiants enregistrés ne sont pas chiffrés. Un programme lancé dans votre session Windows peut les lire. Voir [CONFIDENTIALITE.md](CONFIDENTIALITE.md).
- La signature d'une mise à jour de l'application de bureau garantit son origine, pas son numéro de version. Quelqu'un qui contrôlerait les fichiers publiés pourrait proposer une ancienne version signée comme si elle était nouvelle.
- Beaucoup de fournisseurs n'offrent que du `http://`, sans chiffrement. ZkPlayer ne peut pas y remédier.
