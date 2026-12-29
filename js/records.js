// Records et fantômes, gardés dans le navigateur du joueur (localStorage).
// Un seul record par circuit, quelle que soit la voiture.
// Les try/catch évitent un plantage quand le navigateur interdit ce stockage.
import { VOITURES } from './donnees/voitures.js';

const cle = circuit => `travers:record:${circuit.id}`;

// Renvoie { temps, voiture, parcours }, ou null. « voiture » est l'id de la voiture du record.
export function lireRecord(circuit) {
  try {
    return JSON.parse(localStorage.getItem(cle(circuit))) || lireAncienRecord(circuit);
  } catch { return null; }
}

// Avant, il y avait un record par voiture : on reprend le meilleur.
function lireAncienRecord(circuit) {
  let mieux = null;
  for (const { id } of VOITURES) {
    const ancienne = `travers:${circuit.id}:${id}`, temps = +localStorage.getItem(ancienne);
    if (temps && (!mieux || temps < mieux.temps)) {
      mieux = { temps, voiture: id, parcours: JSON.parse(localStorage.getItem(ancienne + ':fantome')) };
    }
  }
  return mieux;
}

export function enregistrerRecord(circuit, voiture, temps, parcours) {
  try {
    localStorage.setItem(cle(circuit), JSON.stringify({ temps, voiture: voiture.id, parcours }));
  } catch { /* stockage indisponible : le record vaut pour cette course seulement */ }
}

export const formaterTemps = temps => temps ? temps.toFixed(2) + ' s' : '--';
