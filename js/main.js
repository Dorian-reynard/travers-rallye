// Point d'entrée : branche les événements et fait tourner la boucle du jeu.
import { jeu, recommencerCourse } from './jeu.js';
import { VOITURES } from './donnees/voitures.js';
import { creerVoiture } from './voiture/modele.js';
import { ecouterCommandes } from './commandes.js';
import { demarrerSons, couperSons } from './sons.js';
import { ecranAccueil, ecranPause, ecranResultats, auGarage } from './interface/menus.js';
import { dessinerGarage } from './interface/garage.js';

const DUREE_MAX_IMAGE = .033;    // évite les bonds quand l'ordinateur ralentit
const ATTENTE_RESULTATS = 1.5;   // secondes entre l'arrivée et l'écran des résultats

ecouterCommandes();
addEventListener('keydown', demarrerSons);
addEventListener('pointerdown', demarrerSons);

addEventListener('keydown', e => {
  if (jeu.enPause) return;
  if (e.key === 'Escape') ecranPause();
  else if (e.key.toLowerCase() === 'r') recommencerCourse();
});

const boutonMenu = document.getElementById('bouton-menu');
boutonMenu.addEventListener('click', () => {
  boutonMenu.blur();
  if (!jeu.enPause) ecranPause();
});

for (const voiture of VOITURES) creerVoiture(voiture).catch(console.error); // préchargées pour le garage
ecranAccueil();

let instantPrecedent, depuisArrivee = 0;

function boucle(instant) {
  const dt = Math.min(DUREE_MAX_IMAGE, (instant - (instantPrecedent ?? instant)) / 1000);
  instantPrecedent = instant;

  if (auGarage()) dessinerGarage(dt);
  if (jeu.enPause) {
    couperSons();
  } else {
    jeu.course.avancer(dt);
    depuisArrivee = jeu.course.arrivee ? depuisArrivee + dt : 0;
    if (depuisArrivee > ATTENTE_RESULTATS) {
      depuisArrivee = 0;
      ecranResultats();
    }
  }
  requestAnimationFrame(boucle);
}
requestAnimationFrame(boucle);
