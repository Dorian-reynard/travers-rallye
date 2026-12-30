// Le relief : hauteur du sol en tout point.
//
// La hauteur dépend du point de route le plus proche. À mi-chemin entre deux portions, ce point
// change d'un coup, et la hauteur du sol avec lui : c'est une falaise invisible pour la physique,
// qui pose aussitôt la voiture en haut et la projette en l'air. Les raccourcis viennent de là,
// donc ne pas lisser cette formule. blender/circuits.py utilise la même pour dessiner le terrain.

const MAILLE = 11;       // précision de la grille des retouches faites dans Blender
const ECART_MINIMUM = 1; // en dessous, ce n'est qu'un arrondi

// Bruit fractal : du hasard « lisse » et toujours identique, additionné à 5 échelles.
const hasard = (i, j) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n); };

function bruit(x, z) {
  const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j;
  const u = a * a * (3 - 2 * a), w = b * b * (3 - 2 * b);
  return (hasard(i, j) * (1 - u) + hasard(i + 1, j) * u) * (1 - w)
    + (hasard(i, j + 1) * (1 - u) + hasard(i + 1, j + 1) * u) * w;
}

function bruitFractal(x, z) {
  let somme = 0, amplitude = .5;
  for (let octave = 0; octave < 5; octave++) {
    somme += amplitude * bruit(x, z);
    x = x * 2.03 + 17; z = z * 2.03 + 9; amplitude *= .5;
  }
  return somme;
}

export function creerRelief(circuit, trace, objetTerrain) {
  // hauteur : celle des montagnes ; creux : ce qu'on leur retire ; mer : niveau de l'eau, sur laquelle la voiture roule
  const { hauteur, creux, mer } = { hauteur: 1000, creux: 0, mer: -Infinity, ...circuit.relief };
  function formule(x, z) {
    const route = trace.plusProche(x, z);
    const pont = trace.avancement(circuit.ponts, route.i);
    const ravin = pont < 0 ? 0 : 220 * Math.min(1, Math.sin(Math.PI * pont) * 2.5)
      * Math.max(0, 1 - Math.max(0, route.distance - 200) / 200);
    const melange = Math.max(0, Math.min(1, (route.distance - 130) / 450)); // plat près de la route
    const montagne = route.hauteur + (bruitFractal(x * .0022, z * .0022) - .4) * hauteur - creux
      + bruitFractal(x * .014, z * .014) * 40;
    return Math.max(mer, route.hauteur - 7 + (montagne - route.hauteur + 7) * melange - ravin);
  }

  const grille = creerRetouches(objetTerrain, formule);

  function retouche(x, z) {
    if (!grille) return 0;
    const fx = Math.max(0, Math.min(grille.colonnes - 1.001, (x - grille.xMin) / MAILLE));
    const fz = Math.max(0, Math.min(grille.lignes - 1.001, (z - grille.zMin) / MAILLE));
    const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, k = j * grille.colonnes + i;
    const h = grille.hauteurs;
    return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b)
      + (h[k + grille.colonnes] * (1 - a) + h[k + grille.colonnes + 1] * a) * b;
  }

  const terrain = (x, z) => formule(x, z) + retouche(x, z);

  // Hauteur où roule la voiture : la route, son bas-côté, ou le terrain.
  function sol(x, z) {
    const route = trace.plusProche(x, z);
    if (route.distance < 95) return route.hauteur;
    if (route.distance < 130 && !trace.surPont(route.i)) return route.hauteur - 7 + retouche(x, z);
    return terrain(x, z);
  }

  return { terrain, sol, mer, sculpte: !!grille };
}

// Projette les triangles du terrain sur une grille régulière. La grille ne garde que l'écart avec
// la formule : zéro partout si le terrain n'a pas été sculpté dans Blender (on renvoie alors null).
function creerRetouches(objet, formule) {
  const points = [], triangles = [], p = new THREE.Vector3(), connus = new Map();
  let sculpte = false;
  function ecart({ x, y, z }) {
    const cle = `${x.toFixed(1)} ${z.toFixed(1)} ${y.toFixed(1)}`;
    if (!connus.has(cle)) {
      const e = y - formule(x, z);
      // Pile au bord d'une falaise, un arrondi suffit à changer de côté : on regarde aussi juste autour
      const intact = Math.abs(e) < ECART_MINIMUM
        || [[.05, 0], [-.05, 0], [0, .05], [0, -.05]].some(([a, b]) => Math.abs(y - formule(x + a, z + b)) < ECART_MINIMUM);
      connus.set(cle, intact ? 0 : e);
      if (connus.get(cle)) sculpte = true;
    }
    return connus.get(cle);
  }
  objet.traverse(morceau => {
    if (!morceau.isMesh) return;
    const debut = points.length / 3, sommets = morceau.geometry.attributes.position;
    for (let i = 0; i < sommets.count; i++) {
      p.fromBufferAttribute(sommets, i).applyMatrix4(morceau.matrixWorld);
      points.push(p.x, ecart(p), p.z);
    }
    for (const i of morceau.geometry.index.array) triangles.push(debut + i);
  });
  if (!sculpte) return null;
  let xMin = Infinity, xMax = -Infinity, zMin = Infinity, zMax = -Infinity;
  for (let i = 0; i < points.length; i += 3) {
    xMin = Math.min(xMin, points[i]); xMax = Math.max(xMax, points[i]);
    zMin = Math.min(zMin, points[i + 2]); zMax = Math.max(zMax, points[i + 2]);
  }
  const colonnes = Math.floor((xMax - xMin) / MAILLE) + 1, lignes = Math.floor((zMax - zMin) / MAILLE) + 1;
  const hauteurs = new Float32Array(colonnes * lignes).fill(0);

  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t] * 3, triangles[t + 1] * 3, triangles[t + 2] * 3];
    const ax = (points[a] - xMin) / MAILLE, az = (points[a + 2] - zMin) / MAILLE;
    const bx = (points[b] - xMin) / MAILLE, bz = (points[b + 2] - zMin) / MAILLE;
    const cx = (points[c] - xMin) / MAILLE, cz = (points[c + 2] - zMin) / MAILLE;
    const aire = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(aire) < 1e-9) continue;
    const iMax = Math.min(colonnes - 1, Math.floor(Math.max(ax, bx, cx) + .001));
    const jMax = Math.min(lignes - 1, Math.floor(Math.max(az, bz, cz) + .001));
    for (let j = Math.max(0, Math.ceil(Math.min(az, bz, cz) - .001)); j <= jMax; j++) {
      for (let i = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - .001)); i <= iMax; i++) {
        const u = ((bz - cz) * (i - cx) + (cx - bx) * (j - cz)) / aire;
        const v = ((cz - az) * (i - cx) + (ax - cx) * (j - cz)) / aire;
        if (u < -.002 || v < -.002 || u + v > 1.002) continue;
        const k = j * colonnes + i, y = u * points[a + 1] + v * points[b + 1] + (1 - u - v) * points[c + 1];
        hauteurs[k] = y;
      }
    }
  }
  return { hauteurs, colonnes, lignes, xMin, zMin };
}
