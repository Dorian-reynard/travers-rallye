// Les outils communs à tous les écrans.
import { VOITURES, jauges } from '../donnees/voitures.js';
import { TYPES } from '../donnees/circuits.js';
import { jeu, preparerCourse } from '../jeu.js';
import { relacherTout } from '../commandes.js';

export const ecran = document.getElementById('ecran');

// Affiche un écran. « actions » associe chaque data-action à une fonction,
// qui reçoit le numéro data-numero du bouton s'il en a un.
export function afficher(html, actions, classe = '') {
  jeu.enPause = true;
  relacherTout();
  ecran.hidden = false;
  ecran.className = classe;
  ecran.innerHTML = `<div class="contenu">${html}</div>`;
  for (const bouton of ecran.querySelectorAll('[data-action]')) {
    bouton.onclick = () => {
      bouton.blur(); // sinon la barre d'espace (turbo) recliquerait dessus
      actions[bouton.dataset.action](+bouton.dataset.numero);
    };
  }
}

export const bouton = (action, texte, principal = false) =>
  `<button class="action ${principal ? 'principale' : ''}" data-action="${action}">${texte}</button>`;

export function reprendre() {
  jeu.enPause = false;
  ecran.hidden = true;
}

// Prépare une course puis ferme l'écran. « retour » : l'écran où aller si le chargement échoue.
export async function lancer(circuit, retour, preparer = () => preparerCourse(circuit)) {
  afficher(`<h2>${circuit.nom}</h2><p>Chargement…</p>`, {});
  try {
    if (await preparer()) reprendre();
  } catch (erreur) {
    console.error(erreur);
    afficher(`<h2>Chargement impossible</h2><p>Le circuit ou la voiture n'a pas pu être chargé.</p>
      ${bouton('reessayer', 'Réessayer', true)}${bouton('retour', 'Retour')}`,
    { reessayer: () => lancer(circuit, retour, preparer), retour });
  }
}

// Les jauges d'une voiture
export const fiche = voiture => jauges(voiture).map(([nom, valeur]) =>
  `<div class="jauge"><span>${nom}</span><i style="width:${valeur * 1.2}px"></i></div>`).join('');

// Le pseudo d'un autre joueur ne doit jamais être interprété comme du HTML
export function echapper(texte) {
  const element = document.createElement('i');
  element.textContent = texte;
  return element.innerHTML;
}

export const nomCourt = id => VOITURES.find(v => v.id === id)?.nom.split(' ')[0] ?? '';

// Ce qu'on trouve sur un circuit, en plus de son type
export const particularites = c => [c.bosses && 'bosses', c.tunnels && 'tunnels', c.ponts && 'ponts', c.verglas && 'verglas']
  .filter(p => p && p !== c.type).join(', ') || 'route ouverte';

// Le tracé vu du dessus, avec un point jaune au départ
export function miniCarte(points) {
  const x = points.map(p => p[0]), z = points.map(p => p[1]);
  const xMin = Math.min(...x), zMin = Math.min(...z);
  const cadre = [xMin - 100, zMin - 100, Math.max(...x) - xMin + 200, Math.max(...z) - zMin + 200].join(' ');
  return `<svg viewBox="${cadre}">
    <polyline points="${points.join(' ')}" fill="none" stroke="#fff" stroke-width="70" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${points[0][0]}" cy="${points[0][1]}" r="90" fill="#ffd23f"/></svg>`;
}
