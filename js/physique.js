// La conduite. Ce fichier ne dessine rien : il ne fait que déplacer la voiture.
//
// Principe de la glisse : la vitesse est séparée en deux, « avant » et « latérale ».
// L'adhérence fait disparaître la partie latérale. Peu d'adhérence = longue glissade.

const FREINAGE = 380;
const GRAVITE = 400;
const RAYON_VOITURE = 15;
const LIMITE_MUR = 76;          // distance au centre de la route, sur un pont ou en tunnel
export const LIMITE_PISTE = 90; // au-delà, on roule hors piste
const LIMITES_CARTE = { xMin: -1100, xMax: 3900, zMin: -1200, zMax: 3300 };

// Le turbo (Espace). La jauge se remplit toute seule en roulant sur la route, plus vite si on prend des risques.
// Jauge pleine : un bond et une poussée immédiate, même dans l'herbe. Sinon : un petit saut, qui ne dépense rien.
export const TURBO = {
  remplissage: 2.5,    // secondes sur la route pour remplir la jauge
  derapage: 2,         // la jauge se remplit tant de fois plus vite en dérapant
  frolement: .15,      // part de la jauge gagnée en frôlant un arbre ou un rocher
  petitSaut: 120,      // vitesses vers le haut ; 120 passe tout juste au-dessus d'un rocher
  grandSaut: 140,
  duree: .9,           // secondes de poussée
  poussee: 2,          // force de la poussée, en nombre de fois le moteur de la voiture
  herbe: 400,          // poussée hors piste ou en l'air, la même pour toutes (à 1000, on vole jusqu'à l'arrivée)
  freinHerbe: .5,      // part du freinage de l'herbe qui reste pendant la poussée
  atterrissage: .15,   // retomber d'un saut hors piste freine autant que rouler ce temps (en s) dans l'herbe
  avance: .15,         // un appui juste avant l'atterrissage compte encore (en s)
};
const DISTANCE_FROLEMENT = 16, VITESSE_FROLEMENT = 300, GLISSE_DERAPAGE = 60, CHOC_FORT = 60;
const ELAN_PENTE = 80;
const TOLERANCE_HAUTEUR = 8; // la voiture peut racler un peu le sommet d'un obstacle

// La voiture dérape toute seule quand on tourne près d'un bord de la route, intérieur ou extérieur.
// Le dérapage dure ensuite tant qu'on tourne, même si la glisse ramène la voiture vers le milieu.
export const BORD = {
  distance: 56,        // distance au centre de la route à partir de laquelle il commence (le bord est à 90)
  vitesse: 200,        // vitesse minimum
  tenue: .35,          // secondes pendant lesquelles il continue si on relâche la direction
  adherence: .85,      // part de l'adhérence gardée : moins il y en a, plus ça glisse
  pivot: .8,           // maniabilité ajoutée
};

const borner = (valeur, min, max) => Math.max(min, Math.min(max, valeur));

// Une voiture est avantagée sur son type de circuit : un peu plus de moteur, et moins freinée hors piste.
const BONUS_MOTEUR = 1.03, BONUS_HORS_PISTE = .9;

// Les réglages communs à toutes les voitures, que seules les pièces changent
const DE_SERIE = {
  elanChoc: .45,       // part de la vitesse gardée après un choc contre un arbre ou un rocher
  rebondChoc: 1.5,     // 1 : la voiture glisse le long de l'obstacle ; au-dessus, elle rebondit
  jaugeChoc: .5,       // part de la jauge gardée après un vrai choc
  directionAir: .25,   // part de la maniabilité gardée en l'air
  // Pour ceux-ci, 1 = les valeurs de TURBO
  gainDerapage: 1, gainFrolement: 1, dureeTurbo: 1, forceTurbo: 1,
  jaugeAir: 0,         // vitesse à laquelle la jauge se remplit en l'air (1 : comme sur la route)
  jaugeParChoc: 0,     // part de la jauge gagnée à chaque vrai choc
};

// Monte des pièces (donnees/pieces.json, donnees/bonus.json) : chaque effet multiplie un réglage
// de la voiture, chaque ajout s'y additionne. « build » est un objet ou une liste de pièces.
export function equiper(voiture, build) {
  const equipee = { ...DE_SERIE, ...voiture };
  for (const { effets, ajouts = {} } of Object.values(build)) {
    for (const [reglage, facteur] of Object.entries(effets)) equipee[reglage] *= facteur;
    for (const [reglage, ajout] of Object.entries(ajouts)) equipee[reglage] += ajout;
  }
  return equipee;
}

export function reglerPour(voiture, circuit) {
  voiture = { ...DE_SERIE, ...voiture };
  if (voiture.specialite !== circuit.type) return voiture;
  return { ...voiture, acceleration: voiture.acceleration * BONUS_MOTEUR, horsPiste: voiture.horsPiste * BONUS_HORS_PISTE };
}

// État de la voiture posée au départ. « angle » est en radians, « y » est la hauteur.
export function creerEtatDepart(trace, relief) {
  const [depart, , suite] = trace.points.slice(1, 4);
  const [x, z] = depart;
  return {
    x, z, y: relief.sol(x, z),
    vx: 0, vz: 0, vy: 0,
    angle: Math.atan2(suite[1] - z, suite[0] - x),
    enLair: false, surVerglas: false, horsPiste: false,
    jauge: 1, turbo: 0,          // jauge de 0 à 1 (pleine au départ), secondes de poussée restantes
    appuye: false, demande: 0,   // Espace est enfoncé ; secondes pendant lesquelles l'appui compte encore
    saute: false,                // la voiture est en l'air à cause d'un saut
    repit: 0,                    // secondes sans nouvelle perte de jauge après un choc
    distance: 0, derape: 0,      // distance au centre de la route ; secondes de dérapage restantes
    frole: null,                 // dernier obstacle frôlé, pour ne le compter qu'une fois
  };
}

// Avance la voiture de dt secondes et renvoie ce dont les sons et effets ont besoin.
export function avancerVoiture(etat, voiture, commandes, monde, arrivee, dt) {
  const { trace, relief, obstacles } = monde;
  const cos = Math.cos(etat.angle), sin = Math.sin(etat.angle);
  const { enLair } = etat;

  // 1. Séparer la vitesse en avant / latérale
  let avant = etat.vx * cos + etat.vz * sin;
  let laterale = -etat.vx * sin + etat.vz * cos;

  // 2. Saut, moteur, freins, frottements, adhérence
  const volant = (commandes.droite ? 1 : 0) - (commandes.gauche ? 1 : 0);
  if (arrivee) etat.turbo = 0;
  const saut = gererTurbo(etat, voiture, commandes.turbo && !arrivee, dt);
  const pres = etat.derape || etat.distance > BORD.distance;
  if (enLair || !pres || etat.distance > LIMITE_PISTE || avant < BORD.vitesse) etat.derape = 0;
  else etat.derape = volant ? BORD.tenue : Math.max(0, etat.derape - dt);
  const derape = etat.derape > 0;
  if (etat.turbo > 0) avant += (enLair || etat.horsPiste ? TURBO.herbe : TURBO.poussee * voiture.acceleration) * voiture.forceTurbo * dt;
  if (commandes.gaz && !arrivee && !enLair) avant += voiture.acceleration * dt;
  if (commandes.frein) avant -= FREINAGE * dt;
  const frottement = arrivee ? 2 : voiture.frottement;
  const adherence = enLair ? 0 : derape ? voiture.adherence * BORD.adherence : voiture.adherence;
  avant *= Math.exp(-frottement * dt);
  laterale *= Math.exp(-adherence * (etat.surVerglas ? voiture.verglas : 1) * dt);

  // 3. Direction (inversée en marche arrière, faible à basse vitesse)
  const rotation = volant * (derape ? voiture.maniabilite + BORD.pivot : voiture.maniabilite)
    * Math.min(1, Math.abs(avant) / 140) * Math.sign(avant || 1)
    * (enLair ? voiture.directionAir : etat.surVerglas ? .75 : 1);

  // 4. Déplacement
  etat.vx = cos * avant - sin * laterale;
  etat.vz = sin * avant + cos * laterale;
  etat.angle += rotation * dt;
  etat.x += etat.vx * dt;
  etat.z += etat.vz * dt;

  // 5. Collisions
  const route = trace.plusProche(etat.x, etat.z);
  etat.distance = route.distance;
  etat.surVerglas = route.distance < 95 && trace.surVerglas(route.i);
  const choc = heurterObstacles(etat, voiture, obstacles);
  if (trace.aDesMurs(route.i)) heurterMur(etat, route);

  // 6. Hauteur : sauts et atterrissages
  const chute = -etat.vy;
  suivreLeSol(etat, relief.sol(etat.x, etat.z), dt);
  const impact = enLair && !etat.enLair ? Math.max(0, chute) : 0;

  // 7. Hors piste, on ralentit, plus ou moins selon la voiture, et bien moins en plein turbo
  const horsPiste = etat.horsPiste = route.distance > LIMITE_PISTE;
  if (horsPiste && !etat.enLair) {
    const ralenti = Math.exp(-voiture.horsPiste * (etat.turbo ? dt * TURBO.freinHerbe : etat.saute ? TURBO.atterrissage : dt));
    etat.vx *= ralenti;
    etat.vz *= ralenti;
  }
  if (!etat.enLair) etat.saute = false;
  const vitesse = Math.hypot(etat.vx, etat.vz);
  const frolement = remplirJauge(etat, voiture, { laterale, vitesse, choc, obstacles }, dt);
  etat.x = borner(etat.x, LIMITES_CARTE.xMin, LIMITES_CARTE.xMax);
  etat.z = borner(etat.z, LIMITES_CARTE.zMin, LIMITES_CARTE.zMax);

  return { route, choc, horsPiste, cos, sin, avant, laterale, volant, rotation, derape, saut, impact, frolement, vitesse };
}

// Réagit dès l'appui. Renvoie 'grand' (turbo) ou 'petit' (petit saut) à cet instant, sinon null.
function gererTurbo(etat, voiture, enfonce, dt) {
  etat.demande = enfonce && !etat.appuye ? TURBO.avance : Math.max(0, etat.demande - dt);
  etat.appuye = enfonce;
  etat.turbo = Math.max(0, etat.turbo - dt);
  const grand = etat.jauge >= 1;
  if (!etat.demande || (etat.enLair && !grand)) return null; // le turbo part même en l'air, pas le petit saut
  etat.demande = 0;
  if (grand) { etat.jauge = 0; etat.turbo = TURBO.duree * voiture.dureeTurbo; }
  if (!etat.enLair) {
    etat.saute = true;
    // En montée, le saut s'ajoute à l'élan de la pente ; borné, sinon une falaise ferait décoller très haut
    etat.vy = borner(etat.vy, 0, ELAN_PENTE) + (grand ? TURBO.grandSaut : TURBO.petitSaut);
  }
  return grand ? 'grand' : 'petit';
}

// Remplit la jauge. Renvoie true à l'instant où la voiture frôle un obstacle.
function remplirJauge(etat, voiture, { laterale, vitesse, choc, obstacles }, dt) {
  // Un vrai choc coûte une partie de la jauge, une seule fois : les rebonds qui suivent ne comptent pas
  etat.repit = Math.max(0, etat.repit - dt);
  if (!etat.repit && choc.some(force => force > CHOC_FORT)) {
    etat.turbo = 0;
    etat.jauge = Math.min(1, etat.jauge * voiture.jaugeChoc + voiture.jaugeParChoc);
    etat.repit = .5;
  }
  if (choc.length) return false;
  // Seulement au sol et sur la route : en l'air, on pourrait enchaîner les turbos sans jamais retomber
  // (une pièce du rallye le permet : voir jaugeAir)
  const rythme = etat.enLair ? voiture.jaugeAir : etat.horsPiste ? 0 : 1;
  if (rythme && !etat.turbo && vitesse > 100) {
    const gain = rythme * (etat.derape && Math.abs(laterale) > GLISSE_DERAPAGE ? TURBO.derapage * voiture.gainDerapage : 1);
    etat.jauge = Math.min(1, etat.jauge + gain * dt / TURBO.remplissage);
  }

  if (vitesse < VITESSE_FROLEMENT) return false;
  const frole = obstacles.find(o => o !== etat.frole
    && etat.y < o.sommet + DISTANCE_FROLEMENT
    && Math.hypot(etat.x - o.x, etat.z - o.z) < o.rayon + RAYON_VOITURE + DISTANCE_FROLEMENT);
  if (!frole) return false;
  etat.frole = frole;
  etat.jauge = Math.min(1, etat.jauge + TURBO.frolement * voiture.gainFrolement);
  return true;
}

// Arbres, rochers et poteaux : des cercles. Renvoie la liste des forces de choc.
function heurterObstacles(etat, { elanChoc, rebondChoc }, obstacles) {
  const chocs = [];
  for (const { x, z, rayon, sommet } of obstacles) {
    if (etat.y > sommet - TOLERANCE_HAUTEUR) continue; // la voiture passe au-dessus
    const dx = etat.x - x, dz = etat.z - z;
    const distance = Math.hypot(dx, dz), minimum = rayon + RAYON_VOITURE;
    if (distance >= minimum || distance === 0) continue;
    const nx = dx / distance, nz = dz / distance;
    const approche = etat.vx * nx + etat.vz * nz;
    etat.x = x + nx * minimum;
    etat.z = z + nz * minimum;
    if (approche < 0) {
      chocs.push(-approche);
      etat.vx = (etat.vx - rebondChoc * approche * nx) * elanChoc;
      etat.vz = (etat.vz - rebondChoc * approche * nz) * elanChoc;
    }
  }
  return chocs;
}

// Parapets des ponts et parois des tunnels
function heurterMur(etat, route) {
  if (route.distance <= LIMITE_MUR || route.distance >= 115) return;
  const nx = (etat.x - route.x) / route.distance, nz = (etat.z - route.z) / route.distance;
  const approche = etat.vx * nx + etat.vz * nz;
  etat.x = route.x + nx * LIMITE_MUR;
  etat.z = route.z + nz * LIMITE_MUR;
  if (approche > 0) {
    etat.vx = (etat.vx - 1.3 * approche * nx) * .9;
    etat.vz = (etat.vz - 1.3 * approche * nz) * .9;
  }
}

function suivreLeSol(etat, hauteurSol, dt) {
  const prochaine = etat.y + (etat.vy - GRAVITE * dt) * dt;
  if (prochaine > hauteurSol + .6) {
    etat.y = prochaine;
    etat.vy -= GRAVITE * dt;
    etat.enLair = true;
  } else {
    etat.vy = borner((hauteurSol - etat.y) / (dt || 1), -150, 150);
    etat.y = hauteurSol;
    etat.enLair = false;
  }
}
