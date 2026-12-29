// Les runes : trois augmentations choisies après la voiture, une par emplacement.
// Elles sont dans donnees/runes.json, lu aussi par le serveur.
//  effets    réglages de la voiture à multiplier ; « ajouts » : réglages à augmenter.
//            Ce sont ceux de donnees/voitures.json et de DE_SERIE dans physique.js.
// Leur apparence sur la voiture est dans js/voiture/runes3d.js.
export const RUNES = await (await fetch('donnees/runes.json')).json();

export const EMPLACEMENTS = { roues: 'Roues', carrosserie: 'Carrosserie', moteur: 'Moteur' };

// Retrouve des runes à partir de leurs id (ceux d'un record, du classement...)
export const trouverRunes = (ids = []) => RUNES.filter(r => ids.includes(r.id));

// Monte une rune à la place de celle du même emplacement, ou la retire si elle y est déjà
export function changerRune(runes, rune) {
  const autres = runes.filter(r => r.emplacement !== rune.emplacement);
  return runes.includes(rune) ? autres : [...autres, rune];
}

// Le dernier choix du joueur est gardé dans le navigateur
const CLE = 'travers:runes';
export function lireRunes() {
  try { return trouverRunes(JSON.parse(localStorage.getItem(CLE)) ?? []); } catch { return []; }
}
export function retenirRunes(runes) {
  try { localStorage.setItem(CLE, JSON.stringify(runes.map(r => r.id))); } catch { /* stockage indisponible */ }
}
