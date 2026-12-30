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

// Les réglages communs à toutes les voitures, que seules les runes changent
const DE_SERIE = {
  elanChoc: .45,       // part de la vitesse gardée après un choc contre un arbre ou un rocher
  rebondChoc: 1.5,     // 1 : la voiture glisse le long de l'obstacle ; au-dessus, elle rebondit
  jaugeChoc: .5,       // part de la jauge gardée après un vrai choc
  directionAir: .25,   // part de la maniabilité gardée en l'air
  // Pour ceux-ci, 1 = les valeurs de TURBO
  gainDerapage: 1, gainFrolement: 1, dureeTurbo: 1, forceTurbo: 1,
  jaugeAir: 0,         // vitesse à laquelle la jauge se remplit en l'air (1 : comme sur la route)
  jaugeParChoc: 0,     // part de la jauge gagnée à chaque vrai choc
  jaugeMax: 1,         // nombre de turbos qu'on peut garder en réserve
  jaugeFrein: 0,       // jauge gagnée par seconde de freinage au sol, même hors piste
  directionTurbo: 1,   // part de la maniabilité gardée pendant la poussée
  attraction: 0,       // force qui attire vers l'obstacle le plus proche
  atterrissage: 1,     // part du ralentissement subi en retombant hors piste
  planer: 0,           // Espace maintenu en l'air : vitesse de chute maximum (0 : ne plane pas)
  rebond: 0,           // part de la chute rendue en rebond à l'atterrissage
  plongee: 0,          // Frein en l'air : force qui tire vers le sol ; l'impact remplit la jauge
  sautsEnAir: 0,       // petits sauts possibles sans retoucher le sol
  coussin: 0,          // 1 : aéroglisseur, la glace et la nature du sol ne changent rien
};
const PORTEE_AIMANT = 75, PRISE_AIMANT = 24, REBOND_MINIMUM = 130, ELAN_REBOND = .75;
const PLONGEE_MINIMUM = 160, JAUGE_PLONGEE = 700; // un petit saut ne rapporte rien : il faut tomber de haut

// Applique les runes (donnees/runes.json) : chaque effet multiplie un réglage de la voiture,
// chaque ajout s'y additionne.
export function equiper(voiture, runes) {
  const equipee = { ...DE_SERIE, ...voiture };
  for (const { effets, ajouts = {} } of runes) {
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
export function creerEtatDepart(trace, relief, voiture = DE_SERIE) {
  const [depart, , suite] = trace.points.slice(1, 4);
  const [x, z] = depart;
  return {
    x, z, y: relief.sol(x, z),
    vx: 0, vz: 0, vy: 0,
    angle: Math.atan2(suite[1] - z, suite[0] - x),
    enLair: false, surVerglas: false, horsPiste: false,
    jauge: voiture.jaugeMax, turbo: 0, // jauge pleine au départ (1 par turbo en réserve), secondes de poussée restantes
    appuye: false, demande: 0,   // Espace est enfoncé ; secondes pendant lesquelles l'appui compte encore
    saute: false,                // la voiture est en l'air à cause d'un saut
    repit: 0,                    // secondes sans nouvelle perte de jauge après un choc
    distance: 0, derape: 0,      // distance au centre de la route ; secondes de dérapage restantes
    frole: null,                 // dernier obstacle frôlé, pour ne le compter qu'une fois
    sauts: 0, plonge: false,     // sauts déjà faits en l'air ; la voiture plonge
    temps: 0, repitMecanisme: 0, // secondes depuis que la voiture a bougé ; repos après un geyser, un portail...
  };
}

// Avance la voiture de dt secondes et renvoie ce dont les sons et effets ont besoin.
export function avancerVoiture(etat, voiture, commandes, monde, arrivee, dt) {
  const { trace, relief, obstacles, mecanismes } = monde;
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
  etat.plonge = !!voiture.plongee && enLair && commandes.frein;
  if (commandes.frein && !etat.plonge) avant -= FREINAGE * dt;
  const frottement = arrivee ? 2 : voiture.frottement;
  const adherence = enLair ? 0 : derape ? voiture.adherence * BORD.adherence : voiture.adherence;
  avant *= Math.exp(-frottement * dt);
  laterale *= Math.exp(-adherence * (voiture.coussin ? 1 : etat.surLac ? mecanismes.lacGele.adherence * voiture.verglas * 5 : etat.surVerglas ? voiture.verglas : 1) * dt);

  // 3. Direction (inversée en marche arrière, faible à basse vitesse)
  const rotation = volant * (derape ? voiture.maniabilite + BORD.pivot : voiture.maniabilite)
    * Math.min(1, Math.abs(avant) / 140) * Math.sign(avant || 1)
    * (enLair ? voiture.directionAir : (etat.surVerglas || etat.surLac) && !voiture.coussin ? .75 : 1)
    * (etat.turbo > 0 ? voiture.directionTurbo : 1);

  // 4. Déplacement
  etat.vx = cos * avant - sin * laterale;
  etat.vz = sin * avant + cos * laterale;
  etat.angle += rotation * dt;
  etat.x += etat.vx * dt;
  etat.z += etat.vz * dt;

  if (voiture.attraction) attirer(etat, voiture, obstacles, dt);

  // 5. Collisions
  const route = trace.plusProche(etat.x, etat.z);
  etat.distance = route.distance;
  etat.surVerglas = route.distance < 95 && trace.surVerglas(route.i);
  const choc = heurterObstacles(etat, voiture, obstacles);
  if (trace.aDesMurs(route.i)) heurterMur(etat, route);

  // 6. Hauteur : sauts et atterrissages
  const chute = -etat.vy;
  if (etat.plonge) etat.vy -= voiture.plongee * dt;
  else if (voiture.planer && commandes.turbo && etat.vy < -voiture.planer) etat.vy = -voiture.planer;
  suivreLeSol(etat, relief.sol(etat.x, etat.z), dt, GRAVITE * (mecanismes?.gravite ?? 1));
  const impact = enLair && !etat.enLair ? Math.max(0, chute) : 0;
  if (impact) retomber(etat, voiture, impact);

  // 7. Hors piste, on ralentit, plus ou moins selon la voiture, et bien moins en plein turbo
  const horsPiste = etat.horsPiste = route.distance > LIMITE_PISTE;
  etat.surLac = !!mecanismes?.lacGele && horsPiste && !etat.enLair && etat.y <= relief.mer + 1;
  if (horsPiste && !etat.enLair) {
    const duree = etat.turbo ? dt * TURBO.freinHerbe : etat.saute ? Math.max(dt, TURBO.atterrissage * voiture.atterrissage) : dt;
    const ralenti = Math.exp(-voiture.horsPiste * duree * (etat.surLac ? mecanismes.lacGele.frein : 1));
    etat.vx *= ralenti;
    etat.vz *= ralenti;
  }
  if (!etat.enLair) { etat.saute = false; etat.sauts = 0; }
  const evenement = arrivee ? null : mecanismes?.agir(etat, relief, dt) ?? null;
  const vitesse = Math.hypot(etat.vx, etat.vz);
  if (etat.temps || vitesse > 1) etat.temps += dt;
  const frolement = remplirJauge(etat, voiture, { laterale, vitesse, choc, obstacles, frein: commandes.frein }, dt);
  etat.x = borner(etat.x, LIMITES_CARTE.xMin, LIMITES_CARTE.xMax);
  etat.z = borner(etat.z, LIMITES_CARTE.zMin, LIMITES_CARTE.zMax);

  return { route, choc, horsPiste, cos, sin, avant, laterale, volant, rotation, derape, saut, impact, frolement, vitesse, evenement };
}

// Réagit dès l'appui. Renvoie 'grand' (turbo) ou 'petit' (petit saut) à cet instant, sinon null.
function gererTurbo(etat, voiture, enfonce, dt) {
  etat.demande = enfonce && !etat.appuye ? TURBO.avance : Math.max(0, etat.demande - dt);
  etat.appuye = enfonce;
  etat.turbo = Math.max(0, etat.turbo - dt);
  const grand = etat.jauge >= 1;
  // Le turbo part même en l'air ; le petit saut, seulement avec une voiture qui sait resauter
  const ressaut = etat.enLair && !grand && etat.sauts < voiture.sautsEnAir;
  if (!etat.demande || (etat.enLair && !grand && !ressaut)) return null;
  etat.demande = 0;
  if (ressaut) { etat.sauts++; etat.vy = TURBO.petitSaut; return 'petit'; }
  // Avec deux turbos en réserve, le second prolonge le premier au lieu de le remplacer
  if (grand) { etat.jauge--; etat.turbo = TURBO.duree * voiture.dureeTurbo + (voiture.jaugeMax > 1 ? etat.turbo : 0); }
  if (!etat.enLair) {
    etat.saute = true;
    // En montée, le saut s'ajoute à l'élan de la pente ; borné, sinon une falaise ferait décoller très haut
    etat.vy = borner(etat.vy, 0, ELAN_PENTE) + (grand ? TURBO.grandSaut : TURBO.petitSaut);
  }
  return grand ? 'grand' : 'petit';
}

// Remplit la jauge. Renvoie true à l'instant où la voiture frôle un obstacle.
function remplirJauge(etat, voiture, { laterale, vitesse, choc, obstacles, frein }, dt) {
  // Un vrai choc coûte une partie de la jauge, une seule fois : les rebonds qui suivent ne comptent pas
  etat.repit = Math.max(0, etat.repit - dt);
  if (!etat.repit && choc.some(force => force > CHOC_FORT)) {
    etat.turbo = 0;
    etat.jauge = Math.min(voiture.jaugeMax, etat.jauge * voiture.jaugeChoc + voiture.jaugeParChoc);
    etat.repit = .5;
  }
  if (choc.length) return false;
  // Seulement au sol et sur la route : en l'air, on pourrait enchaîner les turbos sans jamais retomber
  // (la rune Planeur le permet : voir jaugeAir)
  const rythme = etat.enLair ? voiture.jaugeAir : etat.horsPiste ? 0 : 1;
  if (rythme && !etat.turbo && vitesse > 100) {
    const gain = rythme * (etat.derape && Math.abs(laterale) > GLISSE_DERAPAGE ? TURBO.derapage * voiture.gainDerapage : 1);
    etat.jauge = Math.min(voiture.jaugeMax, etat.jauge + gain * dt / TURBO.remplissage);
  }
  if (frein && voiture.jaugeFrein && !etat.enLair && vitesse > 100) etat.jauge = Math.min(voiture.jaugeMax, etat.jauge + voiture.jaugeFrein * dt);

  if (vitesse < VITESSE_FROLEMENT) return false;
  const frole = obstacles.find(o => o !== etat.frole
    && etat.y < o.sommet + DISTANCE_FROLEMENT
    && Math.hypot(etat.x - o.x, etat.z - o.z) < o.rayon + RAYON_VOITURE + DISTANCE_FROLEMENT);
  if (!frole) return false;
  etat.frole = frole;
  etat.jauge = Math.min(voiture.jaugeMax, etat.jauge + TURBO.frolement * voiture.gainFrolement);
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

// Aimant : la voiture est tirée vers l'obstacle le plus proche. Il lâche prise juste avant le contact : c'est là qu'on frôle
function attirer(etat, { attraction }, obstacles, dt) {
  let proche = null, mini = PORTEE_AIMANT;
  for (const o of obstacles) {
    const distance = Math.hypot(o.x - etat.x, o.z - etat.z) - o.rayon;
    if (distance < mini && etat.y < o.sommet) { mini = distance; proche = o; }
  }
  if (!proche || mini < PRISE_AIMANT) return;
  const dx = proche.x - etat.x, dz = proche.z - etat.z, distance = Math.hypot(dx, dz) || 1;
  etat.vx += dx / distance * attraction * dt;
  etat.vz += dz / distance * attraction * dt;
}

// Ce qu'une grosse chute rapporte avec certaines runes
function retomber(etat, voiture, impact) {
  if (voiture.plongee && etat.plonge) etat.jauge = Math.min(voiture.jaugeMax, etat.jauge + Math.max(0, impact - PLONGEE_MINIMUM) / JAUGE_PLONGEE);
  if (!voiture.rebond || impact < REBOND_MINIMUM) return;
  etat.vy = impact * voiture.rebond;
  etat.y += .7;
  etat.enLair = true;
  const vitesse = Math.hypot(etat.vx, etat.vz) || 1, gain = 1 + impact * ELAN_REBOND / Math.max(200, vitesse);
  etat.vx *= gain;
  etat.vz *= gain;
}

function suivreLeSol(etat, hauteurSol, dt, gravite) {
  const prochaine = etat.y + (etat.vy - gravite * dt) * dt;
  if (prochaine > hauteurSol + .6) {
    etat.y = prochaine;
    etat.vy -= gravite * dt;
    etat.enLair = true;
  } else {
    etat.vy = borner((hauteurSol - etat.y) / (dt || 1), -150, 150);
    etat.y = hauteurSol;
    etat.enLair = false;
  }
}
