// L'état général du jeu : quelle voiture, quel circuit, en pause ou non.
import { VOITURES } from './donnees/voitures.js';
import { CIRCUITS } from './donnees/circuits.js';
import { lireRunes, trouverRunes } from './donnees/runes.js';
import { chargerMonde } from './circuit/monde.js';
import { creerVoiture } from './voiture/modele.js';
import { creerCourse } from './course.js';
import { equiper, reglerPour } from './physique.js';
import { lireRecord } from './records.js';
import { trouverRival } from './rival.js';
import { relacherTout } from './commandes.js';

export const jeu = {
  voiture: VOITURES[0],
  circuit: CIRCUITS[0],
  runes: lireRunes(), // une par emplacement au plus
  course: null,
  depart: null, // { circuit, voiture, runes } de la course en cours : les choix du menu peuvent changer après
  enPause: true,
};

let monde = null; // dernier circuit chargé, gardé pour recommencer sans attendre
let demande = 0;

// (Re)commence une course avec la voiture et le circuit choisis.
// Renvoie false si une autre course a été demandée pendant le chargement.
export async function preparerCourse(circuit = jeu.circuit) {
  const numero = ++demande, { voiture, runes } = jeu;
  // Le fantôme est le joueur juste devant, ou ton record si personne n'est plus rapide.
  // Il roule avec la voiture et les runes qui ont fait son temps.
  const record = lireRecord(circuit), devant = await trouverRival(circuit);
  const rival = devant && !(record?.temps <= devant.temps) ? devant : null, adversaire = rival ?? record;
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
  jeu.depart = { circuit, voiture, runes };
  jeu.course.avancer(0); // dessine une première image
  return true;
}
