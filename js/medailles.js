// Les médailles : trois temps à battre par circuit, dans donnees/circuits.json (« medailles », en secondes).
//  bronze   un trajet propre
//  argent   une bonne conduite, avec de bonnes runes
//  or       impossible en suivant toute la route : il faut trouver un raccourci
// Le serveur lit aussi l'or : il faut l'avoir pour revoir la course du meilleur.
const MEDAILLES = [
  { id: 'or', nom: 'Or', titre: 'Médaille d\'or', rang: 1 },
  { id: 'argent', nom: 'Argent', titre: 'Médaille d\'argent', rang: 2 },
  { id: 'bronze', nom: 'Bronze', titre: 'Médaille de bronze', rang: 3 },
];

// La médaille obtenue avec ce temps, ou undefined
export const medaille = (circuit, temps) => MEDAILLES.find(m => temps <= circuit.medailles[m.id]);

// La prochaine à gagner, ou undefined si on a déjà l'or
export const prochaine = (circuit, temps) => MEDAILLES.findLast(m => !(temps <= circuit.medailles[m.id]));

// Le dessin d'une médaille ; en pointillés s'il n'y en a pas encore
export const insigne = m => `<svg class="insigne ${m ? `m${m.rang}` : 'vide'}" viewBox="0 0 24 24" role="img" aria-label="${m ? m.titre : 'Pas de médaille'}">
  <path d="M5 1h5l3 8H9zM19 1h-5l-3 8h4z"/><circle cx="12" cy="15.5" r="7"/></svg>`;
