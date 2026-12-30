// L'écart en direct avec le fantôme : à quel moment est-il passé là où est la voiture ?
// On compare avec son parcours et non avec la route : l'écart reste juste quand on coupe tous les deux par un raccourci.
import { parPortail, IMAGES_PAR_SECONDE } from './voiture/fantome.js';

const PORTEE = 150;     // plus loin de son parcours, on a pris un autre chemin : la comparaison n'a pas de sens
const ALIGNEMENT = .5;  // cosinus : il doit être passé à peu près dans le même sens (pas l'autre côté d'un lacet)

// Renvoie des secondes, négatives si le joueur est en avance, ou null si on ne peut pas comparer
export function mesurerEcart(parcours, { x, z, vx, vz }, temps) {
  const vitesse = Math.hypot(vx, vz);
  let distance = PORTEE, passage = null;
  for (let i = 0; i < parcours.length - 1; i++) {
    const [ax, az] = parcours[i], dx = parcours[i + 1][0] - ax, dz = parcours[i + 1][1] - az, longueur = Math.hypot(dx, dz);
    if (parPortail(parcours[i], parcours[i + 1])) continue;
    if (!longueur || dx * vx + dz * vz < ALIGNEMENT * longueur * vitesse) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / longueur ** 2));
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (d < distance) { distance = d; passage = (i + t) / IMAGES_PAR_SECONDE; }
  }
  return passage === null ? null : temps - passage;
}

export const formaterEcart = ecart => `${ecart > 0 ? '+' : '−'}${Math.abs(ecart).toFixed(2)}`;
