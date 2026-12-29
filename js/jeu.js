// L'état général du jeu : quelle voiture, quel circuit, en pause ou non.
import { VOITURES } from './donnees/voitures.js';
import { CIRCUITS } from './donnees/circuits.js';
import { buildDeSerie } from './donnees/pieces.js';
import { chargerMonde } from './circuit/monde.js';
import { creerVoiture } from './voiture/modele.js';
import { creerCourse } from './course.js';
import { equiper, reglerPour } from './physique.js';
import { lireRecord } from './records.js';
import { relacherTout } from './commandes.js';

export const jeu = {
  voiture: VOITURES[0],
  circuit: CIRCUITS[0],
  build: buildDeSerie(), // { pneus, chassis }
  rallye: null,          // le rallye en cours (rallye.js), ou null hors du mode Rallye
  course: null,
  enPause: true,
};

let monde = null; // dernier circuit chargé, gardé pour recommencer sans attendre
let demande = 0;

// (Re)commence une course avec la voiture et le circuit choisis.
// Renvoie false si une autre course a été demandée pendant le chargement.
export async function preparerCourse(circuit = jeu.circuit) {
  const numero = ++demande, { voiture, rallye } = jeu;
  const build = rallye ? [...rallye.bonus] : { ...jeu.build };
  // Le fantôme roule avec la voiture qui a fait le record
  const voitureRecord = VOITURES.find(v => v.id === lireRecord(circuit)?.voiture) || voiture;
  const [nouveau, joueur, fantome] = await Promise.all([
    monde?.circuit === circuit ? monde : chargerMonde(circuit), creerVoiture(voiture), creerVoiture(voitureRecord)]);
  if (numero !== demande) {
    if (nouveau !== monde) nouveau.liberer();
    return false;
  }
  jeu.course?.liberer();
  if (nouveau !== monde) monde?.liberer();
  monde = nouveau;
  relacherTout();
  jeu.circuit = circuit;
  jeu.course = creerCourse(monde, reglerPour(equiper(voiture, build), circuit), { joueur, fantome }, rallye);
  jeu.course.build = build; // celui de cette course, même si le joueur en choisit un autre ensuite
  jeu.course.avancer(0); // dessine une première image
  return true;
}

// Remet la voiture au départ. En rallye, le chrono garde le temps déjà perdu.
export async function recommencerCourse() {
  if (jeu.rallye) {
    if (jeu.course.arrivee) return true; // la spéciale est finie : son temps compte
    jeu.rallye.retard = jeu.course.temps;
  }
  return preparerCourse();
}
