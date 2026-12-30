// Les circuits sont dans donnees/circuits.json, lus aussi par Blender et par le serveur.
//  id          nom interne : le modèle 3D est modeles/circuits/<id>.glb
//  denivele    hauteur gagnée entre le départ et l'arrivée
//  medailles   temps à battre, en secondes (voir js/medailles.js)
//  points      [x, z] par lesquels passe la route, lissée entre les points
//  bosses      [position, ...]       de 0 (départ) à 1 (arrivée)
//  ponts, tunnels, verglas           [[début, fin], ...]
//  eaux        [rivage, haut-fond, large] : couleurs facultatives de la mer
//  relief      { hauteur, creux, mer } : facultatif, voir js/circuit/relief.js
//  couleurs    [sol clair, sol foncé, rochers]
//  vegetation  sapin, sapin-neige, cactus, arbre-mort, palmier, arbre-automne, champignon,
//              fusee, cristal, concretion, colonne ou immeuble
//  piste, sommets                    couleurs facultatives de la route et du haut des montagnes
//  biome       facultatif : affiché sur la carte du circuit
//  ambiance    facultatif : ciel, brouillard, lumières et poussière (voir js/ambiance.js)
//  gravite, lacGele, geysers, portails, accelerateurs    règles particulières (voir js/circuit/mecanismes.js)
//  regle, conseil                    leur nom sur la carte du circuit, et l'aide affichée au départ
// Après une modification, il faut relancer blender/circuits.py (voir README).
export const CIRCUITS = await (await fetch('donnees/circuits.json')).json();

// Chaque type a sa voiture favorite : « specialite » dans donnees/voitures.json
export const TYPES = {
  prairie: 'Prairie', lacets: 'Lacets', vitesse: 'Grande vitesse', desert: 'Désert', neige: 'Neige', bosses: 'Bosses',
  air: 'Haut vol', glisse: 'Glisse',
};
