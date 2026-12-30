# Travers : rallye de montagne

Jeu de rallye 3D dans le navigateur : three.js pour l'affichage, Blender pour les modèles,
Python et SQLite pour le classement. Rien à installer pour jouer, à part Python.

## Lancer le jeu

```bash
python3 serveur.py
```

Puis ouvrir <http://localhost:8010>. Avec `--reseau`, les téléphones du même Wi-Fi
peuvent jouer aussi, à l'adresse IP de l'ordinateur suivie de `:8010`.

## Où modifier quoi ?

| Je veux… | Fichier |
|---|---|
| Régler une voiture | `donnees/voitures.json` |
| Régler une rune, changer son apparence | `donnees/runes.json`, `js/voiture/runes3d.js` |
| Régler les médailles | `donnees/circuits.json`, `js/medailles.js` |
| Modifier un circuit | `donnees/circuits.json`, puis relancer `blender/circuits.py` |
| Changer la conduite | `js/physique.js` |
| Changer l'animation des voitures | `js/voiture/animation.js` |
| Changer les geysers, portails, flèches, la gravité | `js/circuit/mecanismes.js` (règles), `js/circuit/mecanismes3d.js` (dessin) |
| Changer la hauteur du sol, les obstacles | `js/circuit/relief.js`, `js/circuit/monde.js` |
| Changer le ciel, la lumière, la caméra | `js/ambiance.js` |
| Changer la poussière, les étincelles, les traits de vitesse | `js/effets.js` |
| Changer les flammes du turbo, leurs couleurs | `js/voiture/flammes.js` |
| Choisir quel effet part à quel moment | `reagir()` dans `js/course.js` |
| Changer les sons, les touches | `js/sons.js`, `js/commandes.js` |
| Changer la mini-carte | `js/interface/minicarte.js`, `css/style.css` |
| Changer la fiche, les images des boutons du garage | `js/interface/fiche.js`, `js/interface/miniatures.js` |
| Changer l'écart en direct, la rediffusion | `js/ecart.js`, `js/rediffusion.js` |
| Changer les menus | `js/interface/menus.js`, `css/style.css` |
| Changer le classement | `serveur.py`, `js/interface/classement.js` |

`js/main.js` fait tourner la boucle, `js/jeu.js` charge les courses
et `js/course.js` assemble tous les morceaux pendant une course.

La physique avance toujours par pas de 1/60 s (`PAS` dans `js/course.js`), quel que soit l'écran : les mêmes touches donnent la même
course partout. L'image montre la voiture entre deux pas. Ne pas changer `PAS` : les temps, les médailles et les IA en dépendent.

## Modifier un modèle dans Blender

1. Ouvrir `blender/voitures/lynx.blend` ou `blender/circuits/volcan.blend`, modifier, enregistrer.
2. L'exporter vers le jeu :

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b blender/voitures/lynx.blend --python blender/exporter.py
```

À respecter :

- **Voitures** : garder le nom et le pivot des pièces animées (`Caisse`, `Direction_AVG`, `Roue_AVG`…).
- **Circuits** : on peut sculpter l'objet `Terrain`, le jeu ajoute les retouches à sa formule de relief.
  Un objet qui a une propriété personnalisée `rayon` (en mètres) arrête la voiture.
- Le tracé de la route se change dans `donnees/circuits.json`, pas dans Blender.
- Les textures et les animations enregistrées dans Blender ne sont pas lues par `js/glb.js`.

Les scripts `blender/voitures.py` et `blender/circuits.py` refabriquent tous les modèles.
**Ils écrasent les `.blend` retouchés à la main** ; pour n'en refaire qu'un, ajouter son nom :

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b --python blender/circuits.py -- volcan
```

Le style est low poly : facettes nettes et une couleur unie par face. Dans `blender/voitures.py`,
`U` règle la taille des voitures. `blender/version-lisse.zip` (formes arrondies) et
`blender/version-lowpoly-1.zip` (voitures détaillées) gardent les scripts des anciennes versions.

Les falaises viennent de la formule de `js/circuit/relief.js` : la hauteur du sol saute d'un coup
entre deux portions de route. C'est ce qui permet les raccourcis, donc ne pas la lisser.
`blender/circuits.py` contient la même formule : changer les deux ensemble.

Pour que la course reste lisible, `couleurs_route()` choisit la couleur de la piste avec la même règle partout : toujours nettement
plus sombre ou plus claire que le sol (`CONTRASTE`), avec des bords presque blancs. Les teintes du terrain se fondent entre elles, et
seules les falaises gardent des facettes nettes. Le petit décor sans `rayon` reste loin de la route.

L'objet `Falaises` de chaque circuit habille ces sauts de roche, pour qu'on ne devine pas les passages. Ce n'est
qu'un décor : il n'a pas de `rayon`, donc la voiture passe au travers. Il se règle dans `falaises()` de
`blender/circuits.py`, et `degagerLaVue()` de `js/circuit/monde.js` l'empêche de cacher la voiture.

## Ajouter un circuit ou un biome

1. Ajouter le circuit dans `donnees/circuits.json` (les réglages sont expliqués dans `js/donnees/circuits.js`).
2. Lancer `blender/circuits.py` avec son nom. Une nouvelle `vegetation` se dessine dans ce fichier, à côté de `palmier()`.
3. Relancer `serveur.py`.

Un bon tracé a des portions de route écartées de 600 à 900 unités. Le meilleur raccourci saute alors de l'une à l'autre, en
reprenant de la vitesse et du turbo à chaque fois. Si une seule ligne droite dans l'herbe suffit, il faut le redessiner.

`biome` et `ambiance` (ciel, brouillard, lumières, poussière) sont facultatifs. `relief` aussi : avec `mer`, l'eau remplace
tout ce qui est plus bas, et la voiture roule dessus.

## Les circuits à règle particulière

Cinq circuits changent les règles. Tout se décide dans `donnees/circuits.json`, avec un de ces réglages :

| Réglage | Effet |
|---|---|
| `gravite` | Moins de 1 : les sauts durent plus longtemps. En l'air, le moteur ne pousse pas |
| `lacGele` | Hors piste, l'eau gelée ne freine presque plus, mais on n'y tourne plus |
| `geysers` | Ils jaillissent en rythme avec le chrono et projettent la voiture en avant |
| `portails` | On ressort ailleurs avec la même vitesse. Certains renvoient en arrière |
| `accelerateurs` | Des flèches au sol qui poussent dans leur sens, et servent de tremplin hors piste |

`js/circuit/mecanismes.js` contient les règles, sans rien dessiner : les IA utilisent donc exactement les mêmes. On peut
en mélanger plusieurs sur un circuit. `regle` et `conseil` sont les textes montrés au joueur.
Une flèche hors piste doit rester loin de la route, sinon elle éjecte ceux qui veulent y rester.

## Le serveur des IA

`python3 ia/serveur.py` lance une copie du jeu où dix IA apprennent à conduire : http://localhost:8020/ia les montre, et
http://localhost:8020 permet de courir contre elles. Leur classement (`ia/classement-ia.db`) est séparé de celui des joueurs.
Il faut un Mac : le moteur JavaScript utilisé est celui de macOS.

- `ia/cerveau.js` : ce que l'IA voit (24 nombres), et le petit réseau de neurones qui choisit les touches 20 fois par seconde.
- `ia/evolution.js` : la sélection naturelle. Les plus rapides ont des enfants, avec des mutations. Voiture et runes sont des gènes.
  Après 250 générations sans progrès, la lignée s'éteint et repart avec des inconnus ; son record est gardé.
- `ia/pilotes.json` : les dix comptes et leur caractère (taille du clan, force des mutations, mélange des gènes...).
- `ia/stats.html` : la tier list des voitures, des runes et des builds (http://localhost:8020/ia/stats). Elle est calculée sur
  toutes les courses des IA. Changer l'équilibrage remet les comptes à zéro : c'est un bon moyen de juger une modification.
- `ia/serveur.py` : partage le temps de calcul entre les IA, et publie leurs records. `--coeurs 5` va plus vite, et chauffe plus.

Chaque IA a un cerveau par circuit. Sur un nouveau circuit, elle part d'un cerveau qui a déjà réussi ailleurs.
Pour tout recommencer : arrêter le serveur, puis effacer `ia/populations/` et `ia/classement-ia.db`.

## Équilibrer les voitures

Les réglages sont dans `donnees/voitures.json` (expliqués dans `js/donnees/voitures.js`), et les jauges
du garage sont calculées à partir d'eux. Chaque circuit a un `type` dans `donnees/circuits.json` ; la voiture
dont c'est la `specialite` y gagne un petit bonus, réglé par `BONUS_MOTEUR` et `BONUS_HORS_PISTE` dans
`js/physique.js`. Relancer `serveur.py` après avoir changé ces fichiers JSON.

## Les runes

Après la voiture, on choisit jusqu'à trois runes : une pour les roues, une pour la carrosserie, une pour le moteur.
Elles sont dans `donnees/runes.json` : `effets` multiplie un réglage de la voiture, `ajouts` l'augmente. Les réglages
possibles sont ceux de `donnees/voitures.json` et de `DE_SERIE` dans `js/physique.js`. Relancer `serveur.py` après
avoir changé ce fichier. Une rune doit changer la façon de
conduire, pas seulement un chiffre. Les pièces 3D qui les montrent sur la voiture sont construites dans `js/voiture/runes3d.js`.

## Dérapage et turbo

Tourner près d'un bord de la route, intérieur ou extérieur, fait déraper la voiture toute seule (`BORD`).
La jauge se remplit en roulant sur la route, plus vite en dérapant ou en frôlant un obstacle. Pleine, elle donne
avec Espace un bond et une poussée immédiate, même dans l'herbe. Sinon, Espace fait un petit saut qui ne dépense rien.
Elle est pleine au départ, et un choc en fait perdre la moitié.

Les réglages sont en haut de `js/physique.js`. La caméra (recul, secousse) se règle dans `js/ambiance.js`.
Le chrono démarre dès que la voiture bouge.

La voiture passe au-dessus d'un obstacle si elle est plus haute que lui : le sommet est lu dans le modèle 3D.

## Classement

`classement.db` est créé au premier lancement, avec quatre tables : `joueurs`, `sessions`, `scores` et `fantomes`.
Chaque joueur y garde un seul temps par circuit, le meilleur, toutes voitures confondues. Il est publié tout seul
à l'arrivée (`publierSiMieux` dans `js/compte.js`). Si le serveur est injoignable, il attend la prochaine connexion.
Pour repartir de zéro, arrêter le serveur et supprimer ce fichier : les comptes sont effacés aussi.

Le fantôme est le joueur juste devant toi au classement (`js/rival.js`), ou ton record si tu es premier. Son parcours est
envoyé après chaque temps publié. Un temps sans parcours est sauté : on court contre le suivant.

Le classement général additionne les points de chaque circuit (`POINTS` dans `serveur.py`).

## Médailles et rediffusion

Chaque circuit a trois temps à battre (`medailles` dans `donnees/circuits.json`). Ils viennent d'un pilote automatique
qui reste sur la route : son meilleur temps + 20 % pour l'argent, + 60 % pour le bronze. L'or est entre ce temps et celui des
meilleurs joueurs : il faut un raccourci. Relancer `serveur.py` après les avoir changés.

Avec l'or, on peut revoir depuis le classement la course la plus rapide dont le parcours est enregistré.

L'or débloque aussi le pilote automatique : son temps, sa rediffusion et son fantôme, à choisir au garage. Ses courses sont dans
`pilote.json`, que le navigateur ne peut pas lire : le serveur ne les donne qu'avec l'or, et elles ne comptent pas au classement.
Elles viennent d'un programme qui essaie des milliers de trajectoires avec la vraie physique du jeu. Après un changement de
`js/physique.js`, d'une voiture, d'une rune ou d'un circuit, elles ne sont plus à jour : il faut les refaire.

L'écart affiché en course compare le moment où le fantôme est passé au même endroit. Il disparaît si vous prenez deux
chemins différents, et revient quand ils se rejoignent.

## Comptes

Le joueur crée un compte (pseudo et mot de passe) en arrivant, puis reste connecté 90 jours sur ce navigateur.
La base ne contient que l'empreinte du mot de passe, impossible à inverser. En cas d'oubli :
`python3 serveur.py --mot-de-passe PSEUDO`. Un pilote d'avant les comptes retrouve ses temps en créant un compte
avec le même pseudo, depuis l'ordinateur du serveur.

Avant une mise en ligne, il faut du HTTPS : sans lui, les mots de passe circulent en clair sur le réseau. Il faudra
aussi ajouter `Secure` au cookie. Les temps sont calculés par le navigateur : le serveur ne refuse que les impossibles.

`vendor/three.min.js` est la bibliothèque three.js (version r128, licence MIT) : ne pas la modifier.
