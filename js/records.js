// Records et fantômes, gardés dans le navigateur (localStorage), séparément pour chaque joueur.
// Un seul record par circuit, quelle que soit la voiture.
// Les try/catch évitent un plantage quand le navigateur interdit ce stockage.
import { VOITURES } from './donnees/voitures.js';
import { CIRCUITS } from './donnees/circuits.js';
import { compte } from './compte.js';

const cleSansCompte = circuit => `travers:record:${circuit.id}`;
const cle = circuit => compte.pseudo ? `travers:record:${compte.pseudo.toLowerCase()}:${circuit.id}` : cleSansCompte(circuit);

// Renvoie { temps, voiture, runes, parcours }, ou null. « voiture » et « runes » sont des id.
export function lireRecord(circuit) {
  const local = lireLocal(circuit), publie = compte.scores[circuit.id];
  // Un meilleur temps fait sur un autre appareil compte aussi, mais sans fantôme (le serveur arrondit au millième)
  return publie && (!local || publie.temps < local.temps - .001) ? publie : local;
}

// Le record de ce navigateur, avec son parcours
export const lireLocal = circuit => lireCle(cle(circuit));

function lireCle(cle) {
  try { return JSON.parse(localStorage.getItem(cle)); } catch { return null; }
}

// Avant les comptes, les records n'avaient pas de nom : le premier joueur connecté ici les récupère.
export function reprendreAnciensRecords() {
  try {
    for (const circuit of CIRCUITS) {
      const ancien = lireCle(cleSansCompte(circuit)) || lireAncienRecord(circuit);
      if (!ancien) continue;
      const actuel = lireLocal(circuit);
      if (!actuel || ancien.temps < actuel.temps) localStorage.setItem(cle(circuit), JSON.stringify(ancien));
      localStorage.removeItem(cleSansCompte(circuit));
      for (const { id } of VOITURES) {
        localStorage.removeItem(`travers:${circuit.id}:${id}`);
        localStorage.removeItem(`travers:${circuit.id}:${id}:fantome`);
      }
    }
  } catch { /* stockage indisponible ou plein : les anciens records restent où ils sont */ }
}

// Encore avant, il y avait un record par voiture : on reprend le meilleur.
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

export function enregistrerRecord(circuit, voiture, temps, parcours, runes) {
  try {
    localStorage.setItem(cle(circuit), JSON.stringify({ temps, voiture: voiture.id, runes: runes.map(r => r.id), parcours }));
  } catch { /* stockage indisponible : le record vaut pour cette course seulement */ }
}

export const formaterTemps = (temps, decimales = 2) => temps ? temps.toFixed(decimales) + ' s' : '--';
