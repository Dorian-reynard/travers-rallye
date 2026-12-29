// Le compte du joueur connecté. Le mot de passe n'est jamais gardé ici : le serveur
// donne au navigateur un cookie qui l'identifie (voir serveur.py).
import { demander } from './serveur.js';
import { CIRCUITS } from './donnees/circuits.js';

export const compte = {
  pseudo: '',        // '' : personne
  connecte: false,   // false avec un pseudo : le serveur est injoignable, on joue hors ligne
  scores: {},        // meilleurs temps publiés : id du circuit → { voiture, runes, temps }
  pilotes: {},       // temps du pilote automatique, seulement sur les circuits où le joueur a l'or
};

// Retrouve le joueur déjà connecté sur ce navigateur. Échoue si le serveur est injoignable.
export async function retrouverCompte() {
  adopter(await demander('api/moi'));
  return compte.connecte;
}

export async function entrer(nouveau, pseudo, motDePasse) {
  adopter(await demander(nouveau ? 'api/inscription' : 'api/connexion', { pseudo, motDePasse }));
}

export async function sortir() {
  await demander('api/deconnexion', {});
  adopter({ pseudo: null, scores: {} });
}

// Sans serveur, les records restent rangés sous le dernier pseudo utilisé
export function jouerHorsLigne() {
  Object.assign(compte, { pseudo: dernierPseudo(), connecte: false, scores: {}, pilotes: {} });
}

function adopter({ pseudo, scores, pilotes = {} }) {
  Object.assign(compte, { pseudo: pseudo ?? '', connecte: !!pseudo, scores, pilotes });
  if (!pseudo) return;
  ecrire('travers:compte', pseudo);
}

// « travers:pseudo » date d'avant les comptes
export const dernierPseudo = () => lire('travers:compte') || lire('travers:pseudo') || '';
export const dejaInscrit = () => !!lire('travers:compte');

// ---------- Publication ----------

// Publie le temps s'il bat celui du classement. Renvoie la réponse du serveur, ou null s'il n'y a rien à publier.
// Si l'envoi échoue, le temps attend la prochaine connexion.
export async function publierSiMieux(circuit, voiture, runes, temps) {
  if (temps >= (compte.scores[circuit.id]?.temps ?? Infinity)) return null;
  const score = { circuit: circuit.id, voiture: voiture.id, runes: runes.map(r => r.id), temps };
  try {
    const reponse = await envoyer(score);
    envoyerAttente();
    return reponse;
  } catch (erreur) {
    if (!erreur.refus) mettreEnAttente(score);
    throw erreur;
  }
}

async function envoyer(score) {
  const { pseudo } = compte;
  const reponse = await demander('api/scores', score);
  if (compte.pseudo === pseudo) {
    compte.scores[score.circuit] = reponse.moi;
    if (reponse.pilote) compte.pilotes[score.circuit] = reponse.pilote.temps; // l'or vient peut-être d'être gagné
  }
  return reponse;
}

// Au plus un temps par circuit. Sans pseudo, la clé finit par « : » : le prochain joueur connecté les prend.
const cleAttente = () => `travers:attente:${compte.pseudo.toLowerCase()}`;
const lireAttente = (cle = cleAttente()) => JSON.parse(lire(cle) || '{}');

function mettreEnAttente(score) {
  const attente = lireAttente();
  if (score.temps < (attente[score.circuit]?.temps ?? Infinity)) attente[score.circuit] = score;
  ecrire(cleAttente(), JSON.stringify(attente));
}

// Publie les temps qui n'avaient pas pu partir
export async function envoyerAttente() {
  const attente = [cleAttente(), 'travers:attente:'].flatMap(cle => {
    const temps = Object.values(lireAttente(cle));
    if (temps.length) ecrire(cle, '{}');
    return temps;
  });
  for (const score of attente) {
    if (!CIRCUITS.some(c => c.id === score.circuit)) continue;
    try { await envoyer(score); } catch (erreur) { if (!erreur.refus) mettreEnAttente(score); }
  }
}

// ---------- Stockage du navigateur (il peut être interdit) ----------

function lire(cle) {
  try { return localStorage.getItem(cle); } catch { return null; }
}
function ecrire(cle, valeur) {
  try { localStorage.setItem(cle, valeur); } catch { /* stockage indisponible */ }
}
