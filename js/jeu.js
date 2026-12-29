// L'état général du jeu : quelle voiture, quel circuit, en pause ou non.
import { VOITURES } from './donnees/voitures.js';
import { CIRCUITS } from './donnees/circuits.js';
import { lireRunes, trouverRunes } from './donnees/runes.js';
import { chargerMonde } from './circuit/monde.js';
import { creerVoiture } from './voiture/modele.js';
import { creerCourse } from './course.js';
import { creerRediffusion } from './rediffusion.js';
import { equiper, reglerPour } from './physique.js';
import { lireRecord } from './records.js';
import { trouverRival, trouverPilote } from './rival.js';
import { relacherTout } from './commandes.js';

export const jeu = {
  voiture: VOITURES[0],
  circuit: CIRCUITS[0],
  runes: lireRunes(), // une par emplacement au plus
  contrePilote: false, // le fantôme est le pilote automatique, là où on a l'or
  course: null,
  depart: null, // { circuit, voiture, runes, contrePilote } de la course en cours : les choix du menu peuvent changer après
  rediffusion: null, // la course d'un autre, regardée depuis le classement
  enPause: true,
};

let monde = null; // dernier circuit chargé, gardé pour recommencer sans attendre
let demande = 0;

// (Re)commence une course avec la voiture et le circuit choisis.
// Renvoie false si une autre course a été demandée pendant le chargement.
export async function preparerCourse(circuit = jeu.circuit) {
  const numero = ++demande, { voiture, runes, contrePilote } = jeu;
  // Le fantôme est le pilote automatique si on l'a choisi. Sinon, c'est le joueur juste devant, ou ton record si personne n'est plus rapide.
  // Il roule avec la voiture et les runes qui ont fait son temps.
  const record = lireRecord(circuit), pilote = contrePilote ? await trouverPilote(circuit) : null;
  const devant = pilote ? null : await trouverRival(circuit);
  const rival = pilote ?? (devant && !(record?.temps <= devant.temps) ? devant : null), adversaire = rival ?? record;
  const voitureFantome = VOITURES.find(v => v.id === adversaire?.voiture) || voiture;
  const [nouveau, joueur, fantome] = await Promise.all([
    monde?.circuit === circuit ? monde : chargerMonde(circuit),
    creerVoiture(voiture, runes), creerVoiture(voitureFantome, trouverRunes(adversaire?.runes))]);
  if (numero !== demande) {
    if (nouveau !== monde) nouveau.liberer();
    return false;
  }
  jeu.course?.liberer();
  if (nouveau !== monde) monde?.liberer();
  monde = nouveau;
  relacherTout();
  jeu.circuit = circuit;
  jeu.course = creerCourse(monde, reglerPour(equiper(voiture, runes), circuit), { joueur, fantome }, runes, rival);
  jeu.depart = { circuit, voiture, runes, contrePilote };
  jeu.course.avancer(0); // dessine une première image
  return true;
}

// ---------- Revoir une course ----------

let projection = 0;

// film : { voiture, runes, temps, parcours }. Renvoie false si on est passé à autre chose pendant le chargement.
export async function preparerRediffusion(circuit, film, chrono) {
  const numero = ++projection;
  const emprunte = monde?.circuit === circuit; // le circuit de la course en pause resservira tel quel
  const [lieu, voiture] = await Promise.all([
    emprunte ? monde : chargerMonde(circuit),
    creerVoiture(VOITURES.find(v => v.id === film.voiture) || jeu.voiture, trouverRunes(film.runes))]);
  if (numero !== projection) {
    if (!emprunte) lieu.liberer();
    return false;
  }
  const sceneDeCourse = lieu.groupe.parent, rediffusion = creerRediffusion(lieu, voiture, film, chrono);
  jeu.rediffusion = {
    avancer: rediffusion.avancer,
    arreter() {
      rediffusion.liberer();
      if (emprunte) sceneDeCourse?.add(lieu.groupe);
      else lieu.liberer();
    },
  };
  return true;
}

export function arreterRediffusion() {
  projection++;
  jeu.rediffusion?.arreter();
  jeu.rediffusion = null;
}
