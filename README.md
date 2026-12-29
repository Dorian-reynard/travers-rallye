# Travers : rallye de montagne

Jeu de rallye 3D dans le navigateur : three.js pour l'affichage, Blender pour les modèles,
Python et SQLite pour le classement. Rien à installer pour jouer, à part Python.

## Lancer le jeu

Récupérer le jeu, avec Git ou avec le bouton vert « Code » puis « Download ZIP » sur GitHub :

```bash
git clone https://github.com/Dorian-reynard/travers-rallye.git
```

Puis, dans le dossier du jeu :

```bash
python3 serveur.py
```

Puis ouvrir <http://localhost:8010>. Avec `--reseau`, les téléphones du même Wi-Fi
peuvent jouer aussi, à l'adresse IP de l'ordinateur suivie de `:8010`.

## Où modifier quoi ?

| Je veux… | Fichier |
|---|---|
| Régler une voiture | `donnees/voitures.json` |
| Régler ou ajouter une pièce | `donnees/pieces.json` |
| Modifier un circuit | `donnees/circuits.json`, puis relancer `blender/circuits.py` |
| Changer la conduite | `js/physique.js` |
| Changer l'animation des voitures | `js/voiture/animation.js` |
| Changer la hauteur du sol, les obstacles | `js/circuit/relief.js`, `js/circuit/monde.js` |
| Changer le ciel, la lumière, la caméra | `js/ambiance.js` |
| Changer la poussière, les traces, le flou | `js/effets.js` |
| Changer les sons, les touches | `js/sons.js`, `js/commandes.js` |
| Changer la mini-carte | `js/interface/minicarte.js`, `css/style.css` |
| Changer le mode Rallye | `js/rallye.js`, `js/interface/rallye.js`, `donnees/bonus.json` |
| Changer les menus | `js/interface/menus.js`, `js/interface/ecran.js`, `css/style.css` |
| Changer le classement | `serveur.py`, `js/classement.js` |

`js/main.js` fait tourner la boucle, `js/jeu.js` charge les courses
et `js/course.js` assemble tous les morceaux pendant une course.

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

## Équilibrer les voitures

Les réglages sont dans `donnees/voitures.json` (expliqués dans `js/donnees/voitures.js`), et les jauges
du garage sont calculées à partir d'eux. Chaque circuit a un `type` dans `donnees/circuits.json` ; la voiture
dont c'est la `specialite` y gagne un petit bonus, réglé par `BONUS_MOTEUR` et `BONUS_HORS_PISTE` dans
`js/physique.js`. Relancer `serveur.py` après avoir changé ces fichiers JSON.

## Les builds

Avant chaque course, on monte une pièce par emplacement : pneus et châssis. Elles sont dans `donnees/pieces.json`.
Chaque pièce a un avantage, un défaut et des `effets` qui multiplient les réglages de la voiture : `"frottement": 1.1`
veut dire 10 % de frottement en plus. Les réglages possibles sont ceux de `donnees/voitures.json` et de `DE_SERIE`
dans `js/physique.js` (chocs, direction en l'air). Pour ajouter une pièce, il suffit d'ajouter un bloc au fichier
JSON, puis de relancer `serveur.py`. Le build est enregistré au classement avec chaque temps.

## Le mode Rallye

Trois spéciales tirées au sort, à la suite, avec la même voiture. Après les deux premières, on choisit une pièce
parmi trois ; les pièces s'additionnent, et c'est le temps total qui compte. Repartir du départ garde le temps perdu.
Les temps de rallye ne sont ni des records, ni publiés au classement.

Les pièces sont dans `donnees/bonus.json` : `effets` multiplie un réglage de la voiture, `ajouts` l'augmente.
Les règles sont dans `js/rallye.js` et les écrans dans `js/interface/rallye.js`.

## Dérapage et turbo

Tourner près d'un bord de la route, intérieur ou extérieur, fait déraper la voiture toute seule (`BORD`).
La jauge se remplit en roulant sur la route, plus vite en dérapant ou en frôlant un obstacle. Pleine, elle donne
avec Espace un bond et une poussée immédiate, même dans l'herbe. Sinon, Espace fait un petit saut qui ne dépense rien.
Elle est pleine au départ, et un choc en fait perdre la moitié.

Les réglages sont en haut de `js/physique.js`. La caméra (recul, secousse) se règle dans `js/ambiance.js`.
Le chrono démarre dès que la voiture bouge.

La voiture passe au-dessus d'un obstacle si elle est plus haute que lui : le sommet est lu dans le modèle 3D.

## Classement

`classement.db` est créé au premier lancement, avec deux tables : `joueurs` et `scores`.
Chaque joueur y garde un seul temps par circuit, le meilleur, toutes voitures confondues.
Pour repartir de zéro, arrêter le serveur et supprimer ce fichier.

`vendor/three.min.js` est la bibliothèque three.js (version r128, licence MIT) : ne pas la modifier.
