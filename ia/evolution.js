// L'évolution d'une IA sur un circuit : des générations de pilotes, dont seuls les meilleurs ont des enfants.
// Lancé par ia/serveur.py avec le moteur JavaScript de macOS :  jsc -m ia/evolution.js -- demande.json
//
// La physique est celle du jeu (js/physique.js) : une IA ne peut rien faire qu'un joueur ne puisse faire.
import { creerTrace } from '../js/circuit/trace.js';
import { creerRelief } from '../js/circuit/relief.js';
import { creerMecanismes } from '../js/circuit/mecanismes.js';
import { creerEtatDepart, avancerVoiture, equiper, reglerPour } from '../js/physique.js';
import { courir, NB_POIDS } from './cerveau.js';

globalThis.THREE = { Vector3: class {} }; // relief.js en a besoin, mais rien n'est dessiné ici
const lire = fichier => JSON.parse(read(fichier));
const { racine, circuit: idCircuit, etat: fichierEtat, obstacles, pilote, duree, modele, graine } = lire(arguments[0]);
const VOITURES = lire(`${racine}/donnees/voitures.json`), RUNES = lire(`${racine}/donnees/runes.json`);
const EMPLACEMENTS = [...new Set(RUNES.map(r => r.emplacement))];
const circuit = lire(`${racine}/donnees/circuits.json`).find(c => c.id === idCircuit);
const DUREE_MAX = 60;     // secondes de course avant d'abandonner
const MARGE = 1.6;        // une course bien plus lente que le record est arrêtée
const PATIENCE = 250;     // générations sans progrès avant une extinction
const ELITE = 3;          // les meilleurs, recopiés sans changement

let s = graine % 2147483646 + 1;
const hasard = () => (s = s * 16807 % 2147483647) / 2147483647;
const choisir = liste => liste[Math.floor(hasard() * liste.length)];
const cloche = () => Math.sqrt(-2 * Math.log(hasard())) * Math.cos(2 * Math.PI * hasard()); // hasard « en cloche »

// ---------- Le monde ----------

function preparerMonde() {
  const trace = creerTrace(circuit);
  accelerer(trace);
  const relief = creerRelief(circuit, trace, { traverse() {} });
  const TAILLE = 220, cases = new Map(), VIDE = [];
  const cle = (i, j) => i * 1000 + j;
  for (const o of lire(obstacles)) {
    if (o.sommet === null) o.sommet = Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const k = cle(Math.floor(o.x / TAILLE) + a, Math.floor(o.z / TAILLE) + b);
      if (!cases.has(k)) cases.set(k, []);
      cases.get(k).push(o);
    }
  }
  return { trace, relief, mecanismes: creerMecanismes(circuit), obstaclesPres: (x, z) => cases.get(cle(Math.floor(x / TAILLE), Math.floor(z / TAILLE))) ?? VIDE };
}

// Même résultat que trace.plusProche, mais en ne regardant que les morceaux de route possibles dans chaque case
function accelerer(trace) {
  const { points, nb } = trace, CASE = 60, cases = new Map(), complet = trace.plusProche;
  const mesurer = (i, px, pz) => {
    const a = points[i], b = points[i + 1], dx = b[0] - a[0], dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    const x = a[0] + dx * t, z = a[1] + dz * t;
    return { distance: Math.hypot(px - x, pz - z), x, z, i, hauteur: a[2] + (b[2] - a[2]) * t };
  };
  let dernier = null, dx, dz;
  trace.plusProche = (px, pz) => {
    if (px === dx && pz === dz) return dernier;
    const ci = Math.floor(px / CASE), cj = Math.floor(pz / CASE), cle = ci * 10000 + cj;
    let possibles = cases.get(cle);
    if (!possibles) {
      const x = (ci + .5) * CASE, z = (cj + .5) * CASE, limite = complet(x, z).distance + CASE * 1.42 + 1;
      possibles = [];
      for (let i = 0; i < nb - 1; i++) if (mesurer(i, x, z).distance <= limite) possibles.push(i);
      cases.set(cle, possibles);
    }
    let mieux = null;
    for (const i of possibles) { const m = mesurer(i, px, pz); if (!mieux || m.distance < mieux.distance) mieux = m; }
    [dernier, dx, dz] = [mieux, px, pz];
    return mieux;
  };
}

const monde = preparerMonde();
const equipees = new Map();
function preparerVoiture({ voiture, runes }) {
  const cle = `${voiture} ${runes}`;
  if (!equipees.has(cle)) {
    equipees.set(cle, reglerPour(equiper(VOITURES.find(v => v.id === voiture), RUNES.filter(r => runes.includes(r.id))), circuit));
  }
  return equipees.get(cle);
}

// ---------- Naissances ----------

const runeAuHasard = emplacement => choisir(RUNES.filter(r => r.emplacement === emplacement)).id;

const naitreAuHasard = () => ({
  poids: Array.from({ length: NB_POIDS }, () => cloche() * .6),
  voiture: hasard() < .5 ? pilote.voiture : choisir(VOITURES).id,
  runes: EMPLACEMENTS.map(runeAuHasard),
});

// Un enfant : les gènes d'un parent, parfois mélangés à ceux d'un autre, puis quelques mutations
function faireEnfant(parents) {
  const mere = selectionner(parents), pere = selectionner(parents);
  const enfant = { poids: mere.poids.slice(), voiture: mere.voiture, runes: mere.runes.slice() };
  if (hasard() < pilote.croisement) {
    enfant.poids = enfant.poids.map((p, i) => hasard() < .5 ? p : pere.poids[i]);
    enfant.runes = enfant.runes.map((r, i) => hasard() < .5 ? r : pere.runes[i]);
  }
  // Des mutations tantôt minuscules, tantôt énormes : les premières affinent, les secondes inventent
  const force = .004 * (150 * pilote.mutation) ** hasard(), part = choisir([.01, .05, .2, 1]);
  enfant.poids = enfant.poids.map(p => hasard() < part ? p + cloche() * force : p);
  enfant.poids[Math.floor(hasard() * NB_POIDS)] += cloche() * force;
  if (hasard() < .05) enfant.voiture = choisir(VOITURES).id;
  if (hasard() < .08) { const i = Math.floor(hasard() * 3); enfant.runes[i] = runeAuHasard(EMPLACEMENTS[i]); }
  return enfant;
}

// Un tournoi : trois candidats au hasard, le meilleur devient parent
const selectionner = parents => [0, 0, 0].map(() => choisir(parents)).reduce((a, b) => b.note > a.note ? b : a);

// ---------- Sélection naturelle ----------

// Arriver vaut toujours mieux que ne pas arriver ; ensuite, seul le temps compte
const noter = ({ temps, progres, quand }) => temps ? 100 - temps : progres - quand * .001;

const etat = (() => {
  try { return lire(fichierEtat); } catch { /* première fois sur ce circuit */ }
  const population = Array.from({ length: pilote.population }, naitreAuHasard);
  // Ce qu'elle a appris ailleurs lui sert de point de départ
  if (modele) for (let i = 0; i < population.length / 2; i++) {
    population[i] = i ? faireEnfant([{ ...modele, note: 0 }]) : modele;
  }
  return { generation: 0, population, meilleur: null, historique: [], extinctions: 0, lignee: null };
})();

// La lignée est coincée sur une idée : presque tout disparaît. Une fois sur deux, on repart sans le champion, avec des
// inconnus qui trouveront peut-être un autre chemin. L'autre fois, il revient avec des enfants très différents de lui.
function eteindre() {
  const taille = etat.population.length, champion = { ...etat.meilleur, note: 0 };
  const avecChampion = ++etat.extinctions % 2 === 0;
  etat.population = Array.from({ length: taille }, (_, i) => !avecChampion || i > taille / 2 ? naitreAuHasard()
    : i ? faireEnfant([champion]) : { poids: champion.poids, voiture: champion.voiture, runes: champion.runes });
  etat.lignee = null;
}

// Compte les courses de chaque build, pour la tier list : « voiture|rune+rune+rune » → [courses, arrivées, meilleur temps]
if (!etat.builds) {
  etat.builds = {};
  if (etat.meilleur) compter(etat.meilleur, etat.meilleur.temps);
}
function compter({ voiture, runes }, temps) {
  const compte = etat.builds[`${voiture}|${runes.join('+')}`] ??= [0, 0, null];
  compte[0]++;
  if (!temps) return;
  compte[1]++;
  compte[2] = Math.min(compte[2] ?? Infinity, +temps.toFixed(3));
}

const debut = Date.now();
let derniere;
do {
  const limite = etat.lignee?.temps ? Math.min(DUREE_MAX, etat.lignee.temps * MARGE + 1) : DUREE_MAX;
  derniere = etat.population.map(gene => {
    const course = courir(gene, preparerVoiture(gene), monde, creerEtatDepart, avancerVoiture, limite);
    compter(gene, course.temps);
    return { ...gene, note: noter(course), course };
  }).sort((a, b) => b.note - a.note);
  etat.generation++;
  const [premier] = derniere;
  if (!etat.meilleur || premier.note > etat.meilleur.note + 1e-9) {
    const { poids, voiture, runes, note, course: { temps, progres, parcours } } = premier;
    etat.meilleur = { poids, voiture, runes, note, temps, progres, parcours, generation: etat.generation };
    etat.historique.push([etat.generation, temps, +progres.toFixed(3)]);
  }
  if (!etat.lignee || premier.note > etat.lignee.note + 1e-9) {
    etat.lignee = { note: premier.note, temps: premier.course.temps, depuis: etat.generation };
  }
  if (etat.generation - etat.lignee.depuis > PATIENCE) {
    eteindre();
    continue;
  }
  // La moitié la plus lente disparaît ; les survivants ont des enfants, et quelques inconnus arrivent
  const parents = derniere.slice(0, Math.ceil(derniere.length / 2)), taille = derniere.length;
  etat.population = derniere.slice(0, ELITE).map(({ poids, voiture, runes }) => ({ poids, voiture, runes }));
  while (etat.population.length < taille) {
    etat.population.push(hasard() < pilote.immigres ? naitreAuHasard() : faireEnfant(parents));
  }
} while (Date.now() - debut < duree * 1000);

const arrondir = g => ({ ...g, poids: g.poids.map(p => +p.toFixed(5)) });
print(JSON.stringify({
  etat: { ...etat, population: etat.population.map(arrondir) },
  // La dernière génération, pour la voir courir sur la page des IA
  courses: derniere.map(({ voiture, course }) => ({ voiture, temps: course.temps, parcours: course.parcours.map(([x, z]) => [x, z]) })),
}));
