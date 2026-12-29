// Les règles du mode Rallye. Ce fichier n'affiche rien : les écrans sont dans interface/rallye.js.
//
// Un rallye enchaîne des spéciales avec la même voiture. Entre deux spéciales, on choisit une pièce
// parmi quelques-unes ; elles s'additionnent jusqu'à la fin. C'est le temps total qui compte.
import { CIRCUITS } from './donnees/circuits.js';

// Les pièces du rallye :
//  texte     ce que voit le joueur ; « risque » : le défaut des pièces risquées
//  besoin    la pièce n'est proposée que si une spéciale à venir a ce terrain (« verglas »)
//  effets    réglages de la voiture à multiplier ; « ajouts » : réglages à augmenter (voir physique.js)
export const BONUS = await (await fetch('donnees/bonus.json')).json();

export const NB_SPECIALES = 3;
const NB_CHOIX = 3;

// Prend « nombre » éléments au hasard, tous différents
function tirer(liste, nombre) {
  const reste = [...liste], pris = [];
  while (pris.length < nombre && reste.length) pris.push(...reste.splice(Math.floor(Math.random() * reste.length), 1));
  return pris;
}

// Sans liste de spéciales, elles sont tirées au sort
export function creerRallye(speciales = tirer(CIRCUITS, NB_SPECIALES)) {
  return {
    speciales,
    temps: [],     // un temps par spéciale terminée
    bonus: [],     // les pièces déjà montées
    choix: [],     // les pièces proposées en ce moment
    retard: 0,     // secondes déjà perdues dans la spéciale en cours, si on l'a recommencée
  };
}

export const specialeEnCours = rallye => rallye.speciales[rallye.temps.length]; // undefined si tout est fini
export const tempsTotal = rallye => rallye.temps.reduce((somme, temps) => somme + temps, 0);

// Note le temps d'une spéciale, puis prépare le choix de pièces s'il en reste une à courir
export function finirSpeciale(rallye, temps) {
  rallye.temps.push(temps);
  rallye.retard = 0;
  const aVenir = rallye.speciales.slice(rallye.temps.length);
  const possibles = BONUS.filter(b => !rallye.bonus.includes(b) && (!b.besoin || aVenir.some(c => c[b.besoin])));
  rallye.choix = aVenir.length ? tirer(possibles, NB_CHOIX) : [];
}

export function monterPiece(rallye, piece) {
  rallye.bonus.push(piece);
  rallye.choix = [];
}
