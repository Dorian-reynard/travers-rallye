// Point d'entrée : branche les événements et fait tourner la boucle du jeu.
import { jeu, preparerCourse } from './jeu.js';
import { preparerMiniatures } from './interface/miniatures.js';
import { ecouterCommandes } from './commandes.js';
import { demarrerSons, couperSons } from './sons.js';
import { aller, ouvrirFilm, ecranAccueil, ecranPause, ecranResultats, auGarage } from './interface/menus.js';
import { CIRCUITS } from './donnees/circuits.js';
import { ouvrirSession } from './interface/connexion.js';
import { dessinerGarage } from './interface/garage.js';

const DUREE_MAX_IMAGE = .1;      // évite un bond quand le jeu se fige ; en dessous de 10 images par seconde, il ralentit
const ATTENTE_RESULTATS = 1.5;   // secondes entre l'arrivée et l'écran des résultats

ecouterCommandes();
addEventListener('keydown', demarrerSons);
addEventListener('pointerdown', demarrerSons);

addEventListener('keydown', e => {
  if (jeu.enPause) {
    if (e.key === 'Escape') document.querySelector('#ecran :is([data-action=reprendre], [data-action=retour])')?.click();
    // R recommence aussi depuis la pause et l'arrivée, sauf si on est en train d'écrire
    if (e.key.toLowerCase() === 'r' && !e.repeat && !e.metaKey && !e.ctrlKey && e.target.tagName !== 'INPUT') {
      document.querySelector('#ecran [data-action=recommencer]')?.click();
    }
    return;
  }
  if (e.key === 'Escape') aller(ecranPause);
  else if (e.key.toLowerCase() === 'r') preparerCourse();
});

const boutonMenu = document.getElementById('bouton-menu');
boutonMenu.addEventListener('click', () => {
  boutonMenu.blur();
  if (!jeu.enPause) aller(ecranPause);
});

preparerMiniatures().catch(console.error); // charge aussi les voitures, pour le garage
const demande = new URLSearchParams(location.search), aRevoir = CIRCUITS.find(c => c.id === demande.get('revoir'));
if (aRevoir) ouvrirFilm(aRevoir, demande.get('pseudo'));
else ouvrirSession(() => aller(ecranAccueil));

let instantPrecedent, depuisArrivee = 0;

function boucle(instant) {
  const dt = Math.min(DUREE_MAX_IMAGE, (instant - (instantPrecedent ?? instant)) / 1000);
  instantPrecedent = instant;

  if (auGarage()) dessinerGarage(dt);
  if (jeu.enPause) {
    couperSons();
    jeu.rediffusion?.avancer(dt);
  } else {
    jeu.course.avancer(dt);
    depuisArrivee = jeu.course.arrivee ? depuisArrivee + dt : 0;
    if (depuisArrivee > ATTENTE_RESULTATS) {
      depuisArrivee = 0;
      aller(ecranResultats);
    }
  }
  requestAnimationFrame(boucle);
}
requestAnimationFrame(boucle);
