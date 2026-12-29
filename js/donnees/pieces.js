// Les pièces d'un build sont dans donnees/pieces.json, lu aussi par le serveur.
//  emplacement   'pneus' ou 'chassis' : on monte une pièce de chaque
//  plus, moins   l'avantage et le défaut, montrés au joueur
//  effets        réglages de la voiture à multiplier : ceux de donnees/voitures.json
//                et ceux de DE_SERIE dans physique.js (chocs, direction en l'air)
export const PIECES = await (await fetch('donnees/pieces.json')).json();

export const EMPLACEMENTS = { pneus: 'Pneus', chassis: 'Châssis' };

export const trouverPiece = (emplacement, id) => PIECES.find(p => p.emplacement === emplacement && p.id === id);

// Le build de départ : tout de série
export const buildDeSerie = () => ({ pneus: trouverPiece('pneus', 'serie'), chassis: trouverPiece('chassis', 'serie') });

// « Cloutés + Plume », ou une chaîne vide si tout est de série
export const nomDuBuild = (pneus, chassis) => [trouverPiece('pneus', pneus), trouverPiece('chassis', chassis)]
  .filter(p => p && p.id !== 'serie').map(p => p.nom).join(' + ');
