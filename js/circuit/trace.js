// Géométrie de la route : transforme les quelques points d'un circuit en une courbe lisse,
// et répond aux questions « où est la route ? » et « est-on sur un pont ? ».

export const DEMI_ROUTE = 90;

// Courbe de Catmull-Rom : passe par b et c, en tenant compte des voisins a et d.
const lisser = (a, b, c, d, t) => .5 * (2 * b + (c - a) * t
  + (2 * a - 5 * b + 4 * c - d) * t * t
  + (3 * b - a - 3 * c + d) * t * t * t);

export function creerTrace(circuit) {
  const P = circuit.points;
  const points = []; // chaque point : [x, z, hauteur]
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)];
    for (let t = 0; t < 1; t += .05) {
      points.push([lisser(a[0], b[0], c[0], d[0], t), lisser(a[1], b[1], c[1], d[1], t)]);
    }
  }
  const nb = points.length;

  // Hauteur : montée régulière + ondulations + bosses
  points.forEach((p, i) => {
    const bosses = (circuit.bosses || []).reduce(
      (somme, position) => somme + 26 * Math.exp(-(((i - position * nb) / 3) ** 2)), 0);
    p[2] = i / nb * circuit.denivele + Math.sin(i * .07) * 25 + bosses;
  });

  // Avancement (0 à 1) du point i dans une zone de la liste, ou -1 s'il n'est dans aucune.
  function avancement(zones, i) {
    for (const [debut, fin] of zones || []) {
      if (i >= debut * nb && i <= fin * nb) return (i - debut * nb) / ((fin - debut) * nb);
    }
    return -1;
  }
  const surPont = i => avancement(circuit.ponts, i) >= 0;
  const dansTunnel = i => avancement(circuit.tunnels, i) >= 0;
  const surVerglas = i => avancement(circuit.verglas, i) >= 0;
  const aDesMurs = i => surPont(i) || dansTunnel(i);

  // Point de la route le plus proche de (px, pz) : distance, position, hauteur, indice.
  function plusProche(px, pz) {
    let mieux = { distance: 1e9 };
    for (let i = 0; i < nb - 1; i++) {
      const a = points[i], b = points[i + 1], dx = b[0] - a[0], dz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      const x = a[0] + dx * t, z = a[1] + dz * t, distance = Math.hypot(px - x, pz - z);
      if (distance < mieux.distance) mieux = { distance, x, z, i, hauteur: a[2] + (b[2] - a[2]) * t };
    }
    return mieux;
  }

  // Position [x, hauteur, z] à côté du point i, décalée perpendiculairement à la route.
  function bord(i, decalage) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(nb - 1, i + 1)];
    const longueur = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [
      points[i][0] - (b[1] - a[1]) / longueur * decalage,
      points[i][2] + .5,
      points[i][1] + (b[0] - a[0]) / longueur * decalage,
    ];
  }

  return { points, nb, avancement, surPont, dansTunnel, surVerglas, aDesMurs, plusProche, bord };
}
