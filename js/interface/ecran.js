// Les outils communs à tous les menus : afficher un écran, faire un bouton, écrire un nom.
import { VOITURES } from '../donnees/voitures.js';
import { jeu } from '../jeu.js';
import { relacherTout } from '../commandes.js';

export const ecran = document.getElementById('ecran');

// Affiche un écran. « actions » associe chaque data-action à une fonction,
// qui reçoit le numéro data-numero du bouton s'il en a un. « entete » reste en haut, hors du contenu.
export function afficher(html, actions, classe = '', entete = '') {
  jeu.enPause = true;
  relacherTout();
  ecran.hidden = false;
  ecran.className = classe;
  ecran.innerHTML = `${entete}<div class="contenu">${html}</div>`;
  brancher(ecran, actions);
}

export function brancher(zone, actions) {
  for (const bouton of zone.querySelectorAll('[data-action]')) {
    bouton.onclick = () => {
      bouton.blur(); // sinon la barre d'espace (turbo) recliquerait dessus
      actions[bouton.dataset.action](+bouton.dataset.numero);
    };
  }
}

export const bouton = (action, texte, principal = false) =>
  `<button type="button" class="action ${principal ? 'principale' : ''}" data-action="${action}">${texte}</button>`;

// Le pseudo d'un autre joueur ne doit jamais être interprété comme du HTML
export function echapper(texte) {
  const element = document.createElement('i');
  element.textContent = texte;
  return element.innerHTML;
}

export const nomCourt = id => VOITURES.find(v => v.id === id)?.nom.split(' ')[0] ?? '';
