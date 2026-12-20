# jklm-bombparty-bot

Bot pour [Bomb Party](https://jklm.fun), le jeu de mots de jklm.fun. Le jeu affiche une syllabe (2 ou 3 lettres) et le joueur doit écrire un mot qui la contient avant que la bombe explose. Le bot lit la syllabe, cherche un mot dans un dictionnaire et l'écrit à ta place.

Projet réalisé dans un cadre scolaire (BUT informatique).

> **Fair-play** : utilise le bot dans un salon privé, avec des joueurs qui savent qu'un bot joue. Dans un salon public, il fausse la partie pour les autres et l'hôte peut te bannir.

## Sommaire

- [Les versions](#les-versions)
- [Installation](#installation)
- [Utilisation](#utilisation)
- [Réglages](#réglages)
- [Comment ça marche](#comment-ça-marche)
- [Structure du dépôt](#structure-du-dépôt)
- [Problèmes fréquents](#problèmes-fréquents)
- [Sources des dictionnaires](#sources-des-dictionnaires)

## Les versions

| Fichier | Fonctionnement | Langues | Délai |
|---|---|---|---|
| [`scripts/bombparty-classique.user.js`](scripts/bombparty-classique.user.js) | Écrit dans la zone de texte, lettre par lettre | Détection auto : français, anglais, espagnol, allemand, italien, portugais | Oui, rythme proche d'un humain |
| [`scripts/bombparty-socket.user.js`](scripts/bombparty-socket.user.js) | Envoie le mot directement au serveur dès qu'il annonce ton tour | Français | Aucun (environ 5 ms) |
| [`scripts/bombparty-instantane.user.js`](scripts/bombparty-instantane.user.js) | Écrit le mot d'un coup dans la zone de texte | Français | Aucun |
| [`python/bot_bombparty.py`](python/bot_bombparty.py) | Programme en console : tu tapes la syllabe, il propose un mot | Français | Sans objet |

La version **classique** sert de version principale. Les deux autres scripts montrent d'autres approches techniques.

**Active un seul script à la fois** dans Tampermonkey, sinon ils jouent en même temps.

## Installation

### Scripts navigateur (Tampermonkey)

1. Installe l'extension [Tampermonkey](https://www.tampermonkey.net/) sur Chrome, Brave, Edge ou Firefox.
2. Sur les navigateurs basés sur Chrome (Chrome, Brave, Edge) : ouvre la page des extensions (`chrome://extensions` ou `brave://extensions`), active le **Mode développeur**, puis dans **Détails** de Tampermonkey active **Autoriser les scripts utilisateur**. Redémarre le navigateur.
3. Ouvre le fichier du script voulu dans ce dépôt et clique sur **Raw**. Tampermonkey propose de l'installer : accepte.
4. Va sur [jklm.fun](https://jklm.fun), crée un salon Bomb Party privé et rejoins la partie.

Un encadré vert `[Bot] Prêt ...` apparaît en bas à gauche de la zone de jeu une fois le dictionnaire chargé.

Les scripts contiennent une adresse de mise à jour : Tampermonkey récupère les nouvelles versions publiées ici.

### Version Python

```bash
cd python
python bot_bombparty.py            # tu tapes la syllabe, il affiche un mot
pip install pyautogui
python bot_bombparty.py --taper    # il tape le mot à ta place dans la fenêtre active
```

Au premier lancement, le programme télécharge la liste de mots dans `mots.txt`.

## Utilisation

| Action | Effet |
|---|---|
| Rejoindre une partie | Le bot joue seul à chacun de tes tours |
| `F2` (dans la zone de jeu) | Met le bot en pause ou le relance |
| Écrire dans le chat | Possible pendant la partie : la version classique te rend le curseur si le jeu le prend au début de ton tour |

## Réglages

Les délais de la version classique se trouvent en haut de `scripts/bombparty-classique.user.js`, en millisecondes :

| Constante | Valeur | Rôle |
|---|---|---|
| `REACTION_MIN` / `REACTION_MAX` | 700 à 1500 | Temps avant de commencer à taper |
| `FRAPPE_MIN` / `FRAPPE_MAX` | 2200 à 3500 | Durée pour taper le premier mot |
| `SECOURS_MIN` / `SECOURS_MAX` | 800 à 1200 | Durée pour taper un mot de remplacement après un refus |

Chaque valeur est tirée au hasard entre le minimum et le maximum. Un tour complet prend 3 à 5 secondes. Avec des délais trop longs, la bombe peut exploser avant la fin du mot.

## Comment ça marche

Le détail technique se trouve dans [`docs/fonctionnement.md`](docs/fonctionnement.md). En résumé :

1. **Chargement** : le script télécharge un dictionnaire complet et une liste des 50 000 mots les plus utilisés de la langue. Il garde en priorité les mots présents dans les deux listes, donc des mots réels et courants.
2. **Index** : il découpe chaque mot en toutes ses syllabes de 1 à 3 lettres et range le mot sous chacune. Trouver les mots qui contiennent « ent » revient à lire une case du tableau, sans parcourir les 300 000 mots.
3. **Détection du tour** : le jeu affiche la zone `.selfTurn` quand c'est ton tour et la syllabe dans `.syllable`.
4. **Choix du mot** : parmi les mots longs pas encore joués, le bot prend celui qui contient le plus de lettres de l'alphabet bonus pas encore utilisées. Bomb Party donne une vie quand tu as utilisé les 26 lettres.
5. **Écriture** : il remplit la zone de texte lettre par lettre et valide le formulaire.
6. **Mot refusé** : il retient le mot (stockage du navigateur) pour ne plus le proposer, puis tente un mot plus court.

## Structure du dépôt

```
jklm-bombparty-bot/
├── README.md
├── LICENSE
├── docs/
│   └── fonctionnement.md          explications techniques détaillées
├── python/
│   └── bot_bombparty.py           version console
└── scripts/
    ├── bombparty-classique.user.js   version principale, multilangue, avec délais
    ├── bombparty-socket.user.js      version branchée sur la connexion du jeu
    └── bombparty-instantane.user.js  version sans délai
```

## Problèmes fréquents

| Problème | Solution |
|---|---|
| Pas d'encadré vert | Vérifie l'étape 2 de l'installation (Mode développeur et scripts utilisateur), puis recharge la page avec F5 |
| L'encadré reste sur « Chargement » | Le téléchargement du dictionnaire a échoué : vérifie ta connexion ou un bloqueur de publicité qui bloque `cdn.jsdelivr.net` |
| Le bot joue deux fois ou bizarrement | Plusieurs scripts Bomb Party sont activés : n'en garde qu'un |
| Beaucoup de mots refusés | Les dictionnaires contiennent des mots que jklm ne connaît pas. Le bot les retient et ne les rejoue plus |
| La bombe explose pendant la frappe | Baisse `FRAPPE_MAX` et `REACTION_MAX` |

## Sources des dictionnaires

| Langue | Dictionnaire | Liste de fréquence |
|---|---|---|
| Français | [an-array-of-french-words](https://www.npmjs.com/package/an-array-of-french-words) | [FrequencyWords](https://github.com/hermitdave/FrequencyWords) `fr_50k` |
| Anglais | [an-array-of-english-words](https://www.npmjs.com/package/an-array-of-english-words) | `en_50k` |
| Espagnol | [an-array-of-spanish-words](https://www.npmjs.com/package/an-array-of-spanish-words) | `es_50k` |
| Allemand | [an-array-of-german-words](https://www.npmjs.com/package/an-array-of-german-words) | `de_50k` |
| Italien | [an-array-of-italian-words](https://www.npmjs.com/package/an-array-of-italian-words) | `it_50k` |
| Portugais | [an-array-of-portuguese-words](https://www.npmjs.com/package/an-array-of-portuguese-words) | `pt_50k` |

Les scripts les téléchargent via le CDN jsDelivr au lancement : le dépôt ne contient aucun dictionnaire.

## Licence

[MIT](LICENSE)
