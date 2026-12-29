// La mini-carte affichée en course : le tracé vu du dessus, le joueur et le fantôme.
// Elle ne tourne pas : elle a la même orientation que les cartes du choix de la spéciale.

const MARGE = 12; // espace autour du tracé, en % de la carte

const element = document.getElementById('minicarte');

export function creerMiniCarte(trace) {
  const x = trace.points.map(p => p[0]), z = trace.points.map(p => p[1]);
  const xMin = Math.min(...x), xMax = Math.max(...x), zMin = Math.min(...z), zMax = Math.max(...z);
  // Le dessin fait 100 × 100 : on réduit le circuit pour qu'il y tienne, centré
  const echelle = (100 - 2 * MARGE) / Math.max(xMax - xMin, zMax - zMin);
  const versCarte = (px, pz) => [50 + (px - (xMin + xMax) / 2) * echelle, 50 + (pz - (zMin + zMax) / 2) * echelle];

  const route = trace.points.map(p => versCarte(p[0], p[1]).map(n => n.toFixed(1))).join(' ');
  const [arriveeX, arriveeZ] = versCarte(...trace.points[trace.nb - 1]);
  element.innerHTML = `
    <polyline class="contour" points="${route}"/><polyline class="route" points="${route}"/>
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
