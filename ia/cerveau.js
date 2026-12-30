// Le cerveau d'une IA : un petit réseau de neurones qui regarde la course et choisit les touches.
//
// Personne ne lui explique comment conduire. Ses « poids » sont des nombres d'abord tirés au hasard : ce sont ses gènes,
// avec sa voiture et ses runes. Seule la sélection naturelle (evolution.js) les fait changer.

const CACHES = 12;      // neurones entre les entrées et les sorties
export const ENTREES = 24, SORTIES = 4;
export const NB_POIDS = (ENTREES + 1) * CACHES + (CACHES + 1) * SORTIES;
const LIMITE_PISTE = 90, IMAGES_PAR_DECISION = 3; // 20 décisions par seconde

const tourner = a => Math.atan2(Math.sin(a), Math.cos(a)); // ramène un angle entre -π et π
const cadence = image => image % IMAGES_PAR_DECISION === 0;

// Ce que l'IA voit, ramené à peu près entre -1 et 1
function regarder(etat, route, temps, { trace, relief, obstacles }, vue) {
  const { points, nb } = trace, { x, z, y, angle } = etat;
  const cos = Math.cos(angle), sin = Math.sin(angle), arrivee = points[nb - 3];
  let n = 0;
  // Sa vitesse et l'état de la voiture
  vue[n++] = (etat.vx * cos + etat.vz * sin) / 500;
  vue[n++] = (-etat.vx * sin + etat.vz * cos) / 200;
  vue[n++] = etat.vy / 200;
  vue[n++] = etat.enLair ? 1 : 0;
  vue[n++] = etat.horsPiste ? 1 : 0;
  vue[n++] = etat.jauge >= 1 ? 1 : etat.jauge / 2;
  vue[n++] = etat.turbo;
  // La route : de quel côté elle est, et où elle va, à trois distances
  const a = points[route.i], b = points[route.i + 1] ?? a, sens = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const cote = Math.sign((x - route.x) * -Math.sin(sens) + (z - route.z) * Math.cos(sens));
  vue[n++] = Math.max(-2, Math.min(2, cote * route.distance / LIMITE_PISTE));
  for (const avance of [3, 7, 14]) {
    const p = points[Math.min(nb - 1, route.i + avance)];
    vue[n++] = tourner(Math.atan2(p[1] - z, p[0] - x) - angle) / 1.5;
  }
  // L'arrivée, à vol d'oiseau
  const versArrivee = tourner(Math.atan2(arrivee[1] - z, arrivee[0] - x) - angle);
  vue[n++] = Math.sin(versArrivee);
  vue[n++] = Math.cos(versArrivee);
  vue[n++] = Math.hypot(arrivee[0] - x, arrivee[1] - z) / 2000;
  // Où elle en est dans la course
  vue[n++] = route.i / nb * 2 - 1;
  vue[n++] = Math.min(2, temps / 10);
  vue[n++] = Math.sin(temps * 1.5);
  // Le sol devant, à trois directions : une falaise se voit de loin
  for (const ecart of [-.5, 0, .5]) {
    const px = x + Math.cos(angle + ecart) * 160, pz = z + Math.sin(angle + ecart) * 160;
    vue[n++] = Math.max(-2, Math.min(2, (relief.sol(px, pz) - y) / 150));
  }
  // Les obstacles, à gauche, devant et à droite : 1 s'ils sont tout près
  let gauche = 0, devant = 0, droite = 0;
  for (const o of obstacles) {
    if (y > o.sommet) continue;
    const dx = o.x - x, dz = o.z - z, d = Math.hypot(dx, dz) - o.rayon;
    if (d > 200) continue;
    const c = tourner(Math.atan2(dz, dx) - angle), proche = 1 - Math.max(0, d) / 200;
    if (Math.abs(c) > 1.2) continue;
    if (c < -.2) gauche = Math.max(gauche, proche);
    else if (c > .2) droite = Math.max(droite, proche);
    else devant = Math.max(devant, proche);
  }
  vue[n++] = gauche; vue[n++] = devant; vue[n++] = droite;
  vue[n++] = 1 - Math.min(1, Math.hypot(etat.vx, etat.vz) / 100); // presque arrêtée
}

// Fait courir une IA. Renvoie { temps, progres, parcours } ; temps vaut null si elle n'est pas arrivée.
export function courir(gene, voiture, monde, creerEtat, avancer, dureeMax) {
  const { trace, relief, mecanismes } = monde, { poids } = gene, dt = 1 / 60;
  const etat = creerEtat(trace, relief, voiture), commandes = {}, parcours = [];
  const vue = new Float64Array(ENTREES), cache = new Float64Array(CACHES), sortie = new Float64Array(SORTIES);
  let route = trace.plusProche(etat.x, etat.z), progres = 0, quand = 0;
  for (let image = 0; image < dureeMax * 60; image++) {
    const temps = image * dt, proches = monde.obstaclesPres(etat.x, etat.z);
    if (cadence(image)) {
      regarder(etat, route, temps, { trace, relief, obstacles: proches }, vue);
      let p = 0;
      for (let j = 0; j < CACHES; j++) {
        let somme = poids[p++];
        for (let i = 0; i < ENTREES; i++) somme += vue[i] * poids[p++];
        cache[j] = Math.tanh(somme);
      }
      for (let k = 0; k < SORTIES; k++) {
        let somme = poids[p++];
        for (let j = 0; j < CACHES; j++) somme += cache[j] * poids[p++];
        sortie[k] = somme;
      }
      commandes.gauche = sortie[0] < -.3; commandes.droite = sortie[0] > .3;
      commandes.gaz = sortie[1] > -.5; commandes.frein = sortie[2] > 1;
      commandes.turbo = sortie[3] > .5;
    }
    ({ route } = avancer(etat, voiture, commandes, { trace, relief, mecanismes, obstacles: proches }, false, dt));
    if (temps + dt >= parcours.length / 10) parcours.push([etat.x | 0, etat.z | 0, Math.round(etat.y), +etat.angle.toFixed(2)]);
    if (route.i > progres && route.distance < 300) { progres = route.i; quand = temps; }
    if (route.i >= trace.nb - 5 && route.distance < 120) return { temps: (image + 1) * dt, progres: 1, parcours };
    if (temps - quand > 4) break; // elle n'avance plus : inutile d'attendre
  }
  return { temps: null, progres: progres / trace.nb, quand, parcours };
}
