// La fiche d'une voiture : son nom, sa spécialité et ses caractéristiques, avec l'effet des runes.
import { jauges } from '../donnees/voitures.js';
import { CIRCUITS, TYPES } from '../donnees/circuits.js';
import { equiper } from '../physique.js';

// Dessins de 24 × 24, au trait
const ICONES = {
  'Accélération': 'M4 5l7 7-7 7M12 5l7 7-7 7',
  'Vitesse max': 'M4 18a9 9 0 1 1 16 0M12 14l4-6M12 14h.01',
  'Adhérence': 'M7 3h10v18H7zM7 8l5 3 5-3M7 14l5 3 5-3',
  'Maniabilité': 'M12 3a9 9 0 1 0 .01 0M12 10a2 2 0 1 0 .01 0M3.5 11l6.500 1M20.500 11l-6.500 1M12 14v7',
  'Hors piste': 'M2 19l7-12 4 7 2.500-4L22 19z',
  'Verglas': 'M12 2v20M3.500 7l17 10M20.500 7l-17 10M9.500 3.500L12 6l2.500-2.500M9.500 20.500L12 18l2.500 2.500',
};

let precedentes = {}; // valeurs affichées juste avant : les barres partent de là

export function fiche(voiture, runes) {
  const [, nom, description] = voiture.nom.match(/^(\S+)\s*\(?(.*?)\)?$/);
  const deBase = jauges(voiture), equipees = jauges(equiper(voiture, runes));
  const favoris = CIRCUITS.filter(c => c.type === voiture.specialite).map(c => c.nom).join(', ');
  const lignes = equipees.map(([titre, valeur], i) => {
    const avant = deBase[i][1], ecart = Math.round(valeur - avant);
    const bas = Math.min(100, avant, valeur), haut = Math.min(100, Math.max(avant, valeur));
    const { bas: basPrecedent = 0, haut: hautPrecedent = 0 } = precedentes[titre] ?? {};
    precedentes[titre] = { bas, haut };
    const effet = ecart > 0 ? 'gain' : ecart < 0 ? 'perte' : '';
    return `<li class="${effet}"><svg viewBox="0 0 24 24"><path d="${ICONES[titre]}"/></svg><span>${titre}</span>
      <div class="barre"><i class="ecart" style="--de:${hautPrecedent}%;--a:${haut}%"></i><i style="--de:${basPrecedent}%;--a:${bas}%"></i></div>
      <b>${Math.round(Math.max(0, Math.min(100, valeur)))}</b></li>`;
  }).join('');

  return `<section class="fiche" style="--couleur:${voiture.couleur}">
    <h3>${nom}<small>${description}</small></h3>
    <ul>${lignes}</ul>
    <p class="specialite">★ ${TYPES[voiture.specialite]}<small>${favoris}</small></p></section>`;
}
