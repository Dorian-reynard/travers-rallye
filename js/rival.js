// Le joueur à battre : celui qui est juste devant toi au classement du circuit. Son parcours sert de fantôme.
import { compte } from './compte.js';
import { demander, lireParcoursPilote } from './serveur.js';
import { lireLocal } from './records.js';
import { CIRCUITS } from './donnees/circuits.js';

export const NOM_PILOTE = 'Pilote auto';
const FRAICHEUR = 30000;   // millisecondes : ensuite on redemande qui est devant, sans faire attendre
const PATIENCE = 1500;     // au-delà, la course part sans rival

let connu = {}; // la dernière réponse, pour que R relance la course sans attendre

// Renvoie { pseudo, voiture, runes, temps, parcours }, ou null : premier du classement, hors ligne...
export async function trouverRival(circuit) {
  if (!compte.connecte) return null;
  const cle = [compte.pseudo, circuit.id, compte.scores[circuit.id]?.temps].join('|');
  const memeCas = connu.cle === cle;
  if (!memeCas || performance.now() - connu.date > FRAICHEUR) {
    const demande = { cle, date: performance.now(), rival: memeCas ? connu.rival : null };
    demande.promesse = demander(`api/fantome?circuit=${encodeURIComponent(circuit.id)}`)
      .then(({ rival }) => { demande.rival = rival; }, () => {}); // sans réponse, on garde ce qu'on savait
    connu = demande;
    if (!memeCas) await Promise.race([demande.promesse, new Promise(suite => setTimeout(suite, PATIENCE))]);
    return demande.rival;
  }
  return connu.rival;
}

// Le pilote automatique, pour s'entraîner contre lui. null si on n'a pas l'or ici, ou sans réponse du serveur.
const pilotes = new Map(); // sa course ne change jamais : une seule demande par circuit

export async function trouverPilote(circuit) {
  if (!compte.pilotes[circuit.id]) return null;
  if (!pilotes.has(circuit.id)) {
    try {
      pilotes.set(circuit.id, { ...await lireParcoursPilote(circuit), pseudo: NOM_PILOTE });
    } catch (erreur) { console.warn('Pilote automatique absent :', erreur.message); }
  }
  return pilotes.get(circuit.id) ?? null;
}

// Envoie le parcours d'un temps qui vient d'être publié. Sans lui, le temps compte quand même.
export async function envoyerFantome(circuit, temps, parcours) {
  try {
    await demander('api/fantome', { circuit: circuit.id, temps, parcours });
    if (compte.scores[circuit.id]) compte.scores[circuit.id].fantome = 1;
  } catch (erreur) { console.warn('Fantôme non publié :', erreur.message); }
}

// Les temps publiés sans parcours : on l'envoie s'il est encore dans ce navigateur
export async function envoyerFantomesManquants() {
  for (const circuit of CIRCUITS) {
    const publie = compte.scores[circuit.id], local = lireLocal(circuit);
    if (publie?.fantome === 0 && local?.parcours && Math.abs(local.temps - publie.temps) <= .001) {
      await envoyerFantome(circuit, local.temps, local.parcours);
    }
  }
}
