# Fonctionnement technique

Ce document explique comment le bot interagit avec Bomb Party et les choix faits dans chaque version.

## 1. Architecture de jklm.fun

La page `https://jklm.fun/CODE` contient deux parties :

| Partie | Adresse | Contenu |
|---|---|---|
| Page principale | `jklm.fun/CODE` | Liste des joueurs, chat (`.chat .input textarea`) |
| Cadre du jeu (iframe) | `phoenix.jklm.fun/games/bombparty` | Bombe, syllabe, zone de saisie du mot |

Les deux parties ont des origines différentes : un script de la page principale ne peut pas lire le contenu du cadre, et l'inverse non plus. C'est pour ça que les scripts se lancent directement dans le cadre du jeu (`@match *://*.jklm.fun/games/bombparty*`). Le nom de serveur (`phoenix`, `falcon`...) change selon les salons, d'où le joker `*.jklm.fun`.

Le cadre du jeu communique avec le serveur par **Socket.IO** (WebSocket). Le code du jeu (`bombparty.js`) déclare des variables globales que le bot réutilise :

| Variable | Contenu |
|---|---|
| `socket` | Connexion Socket.IO au serveur |
| `selfPeerId` | Identifiant de ton joueur dans le salon |
| `milestone` | État de la partie (manche en cours, joueur actif, syllabe) |
| `rules` | Règles du salon, dont `rules.dictionaryId.value` (la langue) |

Éléments de la page utilisés :

| Sélecteur | Rôle |
|---|---|
| `.syllable` | Syllabe à placer dans le mot |
| `.selfTurn` | Zone affichée seulement pendant ton tour (`hidden` sinon) |
| `.selfTurn form input` | Zone de saisie du mot |
| `.round` | Zone de la manche, cachée entre deux manches |

Messages Socket.IO utilisés :

| Message | Sens | Paramètres | Signification |
|---|---|---|---|
| `nextTurn` | serveur → client | `joueurId, syllabe` | Le tour passe à ce joueur avec cette syllabe |
| `setWord` | client → serveur | `mot, valider` | Le joueur tape un mot ; `valider = true` quand il appuie sur Entrée |
| `setPlayerWord` | serveur → client | `joueurId, mot` | Ce qu'un joueur est en train de taper |
| `correctWord` | serveur → client | `{ playerPeerId }` | Mot accepté |
| `failWord` | serveur → client | `joueurId, raison` | Mot refusé (`notInDictionary`, `alreadyUsed`...) |
| `setMilestone` | serveur → client | `milestone` | Début ou fin de manche |

## 2. Recherche du mot

### Index des syllabes

Parcourir 300 000 mots à chaque tour prendrait plusieurs dizaines de millisecondes. Le bot construit donc un index une seule fois au chargement :

```
"ent" → [ "parent", "argent", "particulierement", ... ]
"que" → [ "banque", "musique", "caracteristiques", ... ]
```

Pour chaque mot, le script prend toutes les sous-chaînes de 1, 2 et 3 lettres et ajoute le mot à la liste de chacune. Ensuite, une recherche revient à lire `index.get(syllabe)`. Pour une syllabe de plus de 3 lettres, le script part de la liste des 3 premières lettres et filtre.

### Accents

Bomb Party ignore les accents. Le script compare les mots sans accent (`é` devient `e`) grâce à `normalize("NFD")`, qui sépare la lettre de son accent, puis supprime les accents. Il garde aussi la forme d'origine pour l'écrire avec ses accents.

### Mots réels

Les dictionnaires complets contiennent beaucoup de formes rares (« constitutionnalisassent ») que jklm refuse. Le script croise le dictionnaire avec une liste des 50 000 mots les plus utilisés (tirée de sous-titres de films). Il cherche d'abord dans ces mots courants et ne passe au dictionnaire complet que si aucun mot courant ne contient la syllabe. En français, il écarte aussi les terminaisons de conjugaison rares (`-assent`, `-eraient`, `-ussions`...).

### Choix parmi les candidats

1. Retirer les mots déjà joués dans la partie et les mots déjà refusés.
2. Garder les 60 plus longs (16 lettres maximum au premier essai, 10 au second).
3. Donner à chacun un score : nombre de lettres de l'alphabet bonus pas encore utilisées, plus un peu de hasard pour varier.
4. Jouer le meilleur score.

### Mots refusés

Quand le jeu refuse un mot, le script l'enregistre dans le `localStorage` du navigateur (clé `botRefuses`). Il ne le propose plus, même dans les parties suivantes. Le bot apprend ainsi au fil des parties quels mots jklm ne connaît pas.

## 3. Les trois scripts

### Version classique (`bombparty-classique.user.js`)

- **Détection du tour** : toutes les 100 ms, le script vérifie si `.selfTurn` est visible.
- **Langue** : il lit `rules.dictionaryId.value` (par exemple `fr` ou `en`). Faute de mieux, il cherche le nom de la langue dans le texte de la page. Il charge le dictionnaire correspondant et le garde en mémoire.
- **Frappe** : il tire une durée totale au hasard (2,2 à 3,5 s), la répartit sur les lettres avec un poids aléatoire par lettre, ajoute chaque lettre à la zone de texte et déclenche l'événement `input`. Le jeu envoie alors `setWord` au serveur, comme pour une vraie frappe. Pour finir, `form.requestSubmit()` valide le mot.
- **Réponse du jeu** : après validation, il surveille la page pendant 600 ms au plus. Si `.selfTurn` disparaît ou si la syllabe change, le mot est accepté. Sinon, il est refusé et le bot en essaie un autre.
- **Chat** : le script tourne aussi sur la page principale. Quand le jeu met le curseur dans sa zone de mot (événement `focusout` sur le chat vers l'iframe) et que tu as écrit dans le chat dans les 3 dernières secondes, il remet le curseur à la fin de ton message. Le bot n'appelle jamais `focus()` pour taper.

### Version socket (`bombparty-socket.user.js`)

Avec `@grant none`, Tampermonkey exécute le script dans la page elle-même, ce qui donne accès à `socket` et `selfPeerId`.

- Le script s'abonne à `nextTurn` : quand `joueurId === selfPeerId`, il choisit un mot et appelle `socket.emit("setWord", mot, true)`, le même message que le jeu envoie quand on appuie sur Entrée.
- Sur `failWord`, il réessaie aussitôt avec un autre mot.
- Sur `correctWord`, il note le mot comme utilisé, y compris ceux des autres joueurs (récupérés via `setPlayerWord`).

La réponse part environ 5 ms après l'annonce du tour, avant même que la page affiche la syllabe. Le temps restant correspond au trajet réseau.

### Version instantanée (`bombparty-instantane.user.js`)

Même principe que la version classique, sans délai : un `MutationObserver` déclenche le bot dès que la page change, puis le mot entier est écrit et validé d'un coup.

## 4. Tests réalisés

| Test | Résultat |
|---|---|
| Sélecteurs de la page | Vérifiés sur `phoenix.jklm.fun/games/bombparty` |
| Simulation d'un tour (DOM) | `QUE` donne « cinematographiques », `ENT` donne « phallocentriques » |
| Simulation des messages socket | Réponse en 5 ms ; refus géré ; tour adverse ignoré |
| Multilangue (hors ligne) | Anglais `ING` donne « overcompensating », espagnol `CION` donne « estrangulacion », français `ENT` donne « considérablement » |
| Chat | Curseur rendu au chat quand le jeu le prend, message conservé |

Une partie réelle demande au moins deux joueurs : les tests en conditions réelles se font avec un deuxième onglet ou un autre joueur dans un salon privé.

## 5. Limites

- Les dictionnaires libres ne correspondent pas exactement à celui de jklm : certains mots sont refusés au début, le bot les apprend ensuite.
- Le dictionnaire espagnol ne contient ni accents ni `ñ` : le bot traite `ñ` comme `n`.
- Si jklm renomme ses éléments ou ses messages, les sélecteurs et les noms d'événements doivent être mis à jour.
- Le bot n'a aucune protection contre la détection : un joueur attentif repère vite des mots longs tapés à vitesse régulière.
