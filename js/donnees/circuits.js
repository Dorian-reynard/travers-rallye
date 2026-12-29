// Les circuits sont dans donnees/circuits.json, lus aussi par Blender et par le serveur.
//  id          nom interne : le modèle 3D est modeles/circuits/<id>.glb
//  denivele    hauteur gagnée entre le départ et l'arrivée
//  medailles   temps à battre, en secondes (voir js/medailles.js)
//  points      [x, z] par lesquels passe la route, lissée entre les points
//  bosses      [position, ...]       de 0 (départ) à 1 (arrivée)
//  ponts, tunnels, verglas           [[début, fin], ...]
//  couleurs    [sol clair, sol foncé, rochers]
//  vegetation  sapin, sapin-neige, cactus ou arbre-mort
// Après une modification, il faut relancer blender/circuits.py (voir README).
export const CIRCUITS = await (await fetch('donnees/circuits.json')).json();

// Chaque type a sa voiture favorite : « specialite » dans donnees/voitures.json
export const TYPES = {
  prairie: 'Prairie', lacets: 'Lacets', vitesse: 'Grande vitesse', desert: 'Désert', neige: 'Neige', bosses: 'Bosses',
};
