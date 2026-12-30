// La mini-carte affichée en course : le tracé vu du dessus, le joueur et le fantôme.
// Elle ne tourne pas : elle a la même orientation que les cartes du choix de la spéciale.

import { COULEURS_PORTAILS } from '../circuit/mecanismes3d.js';

const MARGE = 12; // espace autour du tracé, en % de la carte

const element = document.getElementById('minicarte');

export function creerMiniCarte(trace, { geysers, portails, accelerateurs }) {
  const x = trace.points.map(p => p[0]), z = trace.points.map(p => p[1]);
  const xMin = Math.min(...x), xMax = Math.max(...x), zMin = Math.min(...z), zMax = Math.max(...z);
  // Le dessin fait 100 × 100 : on réduit le circuit pour qu'il y tienne, centré
  const echelle = (100 - 2 * MARGE) / Math.max(xMax - xMin, zMax - zMin);
  const versCarte = (px, pz) => [50 + (px - (xMin + xMax) / 2) * echelle, 50 + (pz - (zMin + zMax) / 2) * echelle];

  const route = trace.points.map(p => versCarte(p[0], p[1]).map(n => n.toFixed(1))).join(' ');
  const [arriveeX, arriveeZ] = versCarte(...trace.points[trace.nb - 1]);
  const point = ([px, pz], attributs) => { const [cx, cy] = versCarte(px, pz); return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" ${attributs}/>`; };
  // Portails : un rond plein pour l'entrée, un cercle vide de la même couleur pour la sortie
  const reperes = geysers.map(g => point(g, 'r="2" fill="#7fe9f2"')).join('') + accelerateurs.map(a => point(a, 'r="1.5" fill="#3fe8ff"')).join('')
    + portails.map(({ entree, sortie }, i) => point(entree, `r="3.2" fill="${COULEURS_PORTAILS[i]}"`)
      + point(sortie, `r="2.6" fill="none" stroke-width="1.5" stroke="${COULEURS_PORTAILS[i]}"`)).join('');
  element.innerHTML = `
    <polyline class="contour" points="${route}"/><polyline class="route" points="${route}"/>${reperes}
    <rect class="arrivee" x="${arriveeX - 3}" y="${arriveeZ - 3}" width="6" height="6"/>
    <circle class="fantome" r="4"/>
    <path class="joueur" d="M7 0L-5 5L-2.5 0L-5 -5Z"/>`;
  const joueur = element.querySelector('.joueur'), fantome = element.querySelector('.fantome');

  // Un point qui sort du cadre reste visible, collé au bord
  const dansCadre = n => Math.max(5, Math.min(95, n)).toFixed(2);
  function placer(point, modele) {
    const [cx, cy] = versCarte(modele.position.x, modele.position.z).map(dansCadre);
    point.setAttribute('transform', `translate(${cx} ${cy}) rotate(${(-modele.rotation.y * 180 / Math.PI).toFixed(1)})`);
  }

  return {
    // modeles : les deux voitures 3D, déjà placées pour cette image
    afficher(modeles) {
      placer(joueur, modeles.joueur);
      fantome.style.display = modeles.fantome.visible ? '' : 'none';
      if (modeles.fantome.visible) placer(fantome, modeles.fantome);
    },
  };
}
