// Les écrans : accueil, garage, runes, choix de la spéciale, pause et résultats.
import { VOITURES } from '../donnees/voitures.js';
import { CIRCUITS, TYPES } from '../donnees/circuits.js';
import { RUNES, EMPLACEMENTS, trouverRunes, changerRune, retenirRunes } from '../donnees/runes.js';
import { jeu, preparerCourse } from '../jeu.js';
import { lireRecord, formaterTemps } from '../records.js';
import { compte, sortir } from '../compte.js';
import { ecran, afficher, bouton, echapper, nomCourt } from './ecran.js';
import { ouvrirSession, ecranConnexion } from './connexion.js';
import { ecranClassement, ecart, place } from './classement.js';
import { lireClassement } from '../serveur.js';
import { exposerVoiture, ecouterRotation } from './garage.js';
import { fiche } from './fiche.js';
import { miniature } from './miniatures.js';

export const auGarage = () => !ecran.hidden && ecran.classList.contains('garage');
ecouterRotation(ecran, auGarage);

// ---------- Outils ----------

function reprendre() {
  jeu.enPause = false;
  ecran.hidden = true;
}

const recommencer = () => lancer(jeu.circuit);

async function lancer(circuit) {
  afficher(`<h2>${circuit.nom}</h2><p>Chargement…</p>`, {});
  try {
    if (await preparerCourse(circuit)) reprendre();
  } catch (erreur) {
    console.error(erreur);
    afficher(`<h2>Chargement impossible</h2><p>Le circuit ou la voiture n'a pas pu être chargé.</p>
      ${bouton('reessayer', 'Réessayer', true)}${bouton('speciales', 'Spéciales')}`,
    { reessayer: () => lancer(circuit), speciales: ecranSpeciales });
  }
}

// ---------- Écrans ----------

export function ecranAccueil() {
  const pilote = compte.connecte ? `Pilote : <b>${echapper(compte.pseudo)}</b>` : 'Hors ligne : temps non publiés';
  afficher(`<h1>TRAVERS</h1><h2>Rallye de montagne</h2>${bouton('garage', 'Jouer', true)}${bouton('classement', 'Classement')}
    <p class="pilote">${pilote} <button class="lien" data-action="changer">${compte.connecte ? 'Se déconnecter' : 'Se connecter'}</button></p>
    <p class="avis" role="alert"></p>`,
  { garage: ecranGarage, classement: () => voirClassement(null), changer });
}

async function changer() {
  try {
    if (!compte.connecte) return ouvrirSession(ecranAccueil);
    await sortir();
    ecranConnexion(ecranAccueil);
  } catch (erreur) {
    ecran.querySelector('.avis').textContent = erreur.message;
  }
}

const voirClassement = circuit => ecranClassement(circuit, { lancer, accueil: ecranAccueil, garage: ecranGarage });

function ecranGarage() {
  const choix = VOITURES.map((v, i) => `
    <button class="vehicule" style="--couleur:${v.couleur}" data-action="choisir" data-numero="${i}"
      aria-pressed="${v === jeu.voiture}">${miniature(v.id)}<b>${nomCourt(v.id)}</b></button>`).join('');

  afficher(`
    <h2>Garage</h2>
    ${fiche(jeu.voiture, jeu.runes)}
    <div class="vehicules">${choix}</div>
    <div>${bouton('accueil', 'Retour')}${bouton('runes', 'Choisir les runes', true)}</div>`,
  {
    choisir: i => {
      jeu.voiture = VOITURES[i];
      ecranGarage();
      ecran.querySelector(`[data-numero="${i}"]`).focus();
    },
    accueil: ecranAccueil,
    runes: () => ecranRunes(),
  }, 'garage');
  exposerVoiture(jeu.voiture, jeu.runes);
}

// Les runes : une augmentation par emplacement, visible aussitôt sur la voiture.
// « rejouer » : on vient d'une course, donc on y retourne au lieu de choisir une spéciale.
function ecranRunes(rejouer = false) {
  const ligne = ([emplacement, nom]) => `<div class="ligne"><h3>${nom}</h3>${RUNES.map((r, i) => r.emplacement !== emplacement ? '' : `
    <button class="rune" data-action="choisir" data-numero="${i}" aria-pressed="${jeu.runes.includes(r)}">
      ${miniature(r.id)}<span><b>${r.nom}</b><small>${r.texte}</small></span></button>`).join('')}</div>`;
  const choisies = jeu.runes.map(r => `<li><b>${r.nom}</b> : ${r.texte}</li>`).join('');

  afficher(`<h2>Runes</h2>
    <p>Une par ligne : elles changent ta façon de rouler.</p>
    ${fiche(jeu.voiture, jeu.runes)}
    <div class="runes">${Object.entries(EMPLACEMENTS).map(ligne).join('')}</div>
    <ul class="choisies">${choisies}</ul>
    <div>${bouton('garage', 'Garage')}${rejouer ? bouton('recommencer', 'Repartir', true) : bouton('speciales', 'Choisir la spéciale', true)}</div>`,
  {
    choisir: i => {
      jeu.runes = changerRune(jeu.runes, RUNES[i]);
      retenirRunes(jeu.runes);
      ecranRunes(rejouer);
      ecran.querySelector(`[data-numero="${i}"]`).focus();
    },
    garage: ecranGarage, recommencer, speciales: ecranSpeciales,
  }, 'garage');
  exposerVoiture(jeu.voiture, jeu.runes);
}

function ecranSpeciales() {
  const cartes = CIRCUITS.map((c, i) => {
    const particularites = [c.bosses && 'bosses', c.tunnels && 'tunnels', c.ponts && 'ponts', c.verglas && 'verglas']
      .filter(p => p && p !== c.type).join(', ') || 'route ouverte';
    const record = lireRecord(c), favorite = VOITURES.find(v => v.specialite === c.type)?.id;
    return `<button class="carte" data-action="choisir" data-numero="${i}">${miniCarte(c.points)}
      <b>${c.nom}</b>${TYPES[c.type]} · ${particularites}
      <br><span class="${c.type === jeu.voiture.specialite ? 'favorite' : ''}">★ ${nomCourt(favorite)}</span>
      <br>Record : ${record ? `${formaterTemps(record.temps)} (${nomCourt(record.voiture)})` : '--'}</button>`;
  }).join('');

  afficher(`<h2>Choisis ta spéciale</h2><p>Tu roules en ${nomCourt(jeu.voiture.id)}. ★ : voiture avantagée sur ce circuit.</p><div class="grille">${cartes}</div>${bouton('garage', 'Retour au garage')}${bouton('classement', 'Classement')}`, {
    choisir: i => lancer(CIRCUITS[i]),
    classement: () => voirClassement(null),
    garage: ecranGarage,
  });
}

export function ecranPause() {
  afficher(`<h2>Pause</h2>${bouton('reprendre', 'Reprendre', true)}${bouton('recommencer', 'Recommencer')}
    ${bouton('runes', 'Runes')}${bouton('speciales', 'Spéciales')}${bouton('garage', 'Garage')}`,
  { reprendre, recommencer, runes: () => ecranRunes(true), speciales: ecranSpeciales, garage: ecranGarage });
}

export async function ecranResultats() {
  const { circuit, course } = jeu, { temps, ancienTemps } = course;
  const bilan = !ancienTemps ? 'Premier temps sur ce circuit !' : temps < ancienTemps
    ? `Nouveau record ! ${ecart(ancienTemps - temps)} de mieux` : `À ${ecart(temps - ancienTemps)} de ton record (${formaterTemps(ancienTemps)})`;
  afficher(`<h2>${circuit.nom}</h2><h1>${formaterTemps(temps)}</h1>
    <p class="bilan${!ancienTemps || temps < ancienTemps ? ' record' : ''}">${bilan}</p>
    <div class="verdict" role="status"></div>
    ${bouton('recommencer', 'Rejouer', true)}${bouton('classement', 'Classement')}${bouton('runes', 'Runes')}${bouton('speciales', 'Autre spéciale')}${bouton('garage', 'Garage')}`,
  { recommencer, classement: () => voirClassement(circuit), runes: () => ecranRunes(true), speciales: ecranSpeciales, garage: ecranGarage });

  const verdict = ecran.querySelector('.verdict');
  if (!compte.connecte) {
    verdict.innerHTML = '<span>Hors ligne : ce temps sera publié à ta prochaine connexion s\'il est meilleur.</span>';
    return;
  }
  try {
    // La publication est partie dès la ligne d'arrivée ; elle vaut null si le temps publié était déjà meilleur
    const publie = await course.publication, { moi, devant } = publie ?? await lireClassement(circuit);
    if (!moi) return;
    const gagnees = publie?.rangAvant ? publie.rangAvant - moi.rang : 0;
    verdict.innerHTML = `<b class="medaille m${moi.rang}">${moi.rang}</b><span>
      ${publie ? `Temps publié : tu es ${place(moi.rang)} sur ${moi.total}` : `Tu restes ${place(moi.rang)} sur ${moi.total}`}
      ${gagnees > 0 ? `<em>+${gagnees} place${gagnees > 1 ? 's' : ''}</em>` : ''}
      <small>${devant ? `${echapper(devant.pseudo)} est devant toi de ${ecart(moi.temps - devant.temps)}` : 'Personne n\'est plus rapide que toi ici'}</small></span>`;
  } catch (erreur) {
    verdict.innerHTML = `<span>${echapper(erreur.message)}<small>${erreur.refus ? '' : 'Ton temps est gardé : il sera publié à ta prochaine connexion.'}</small></span>`;
    if (erreur.deconnecte) compte.connecte = false;
  }
}

// Le tracé vu du dessus, avec un point jaune au départ
function miniCarte(points) {
  const x = points.map(p => p[0]), z = points.map(p => p[1]);
  const xMin = Math.min(...x), zMin = Math.min(...z);
  const cadre = [xMin - 100, zMin - 100, Math.max(...x) - xMin + 200, Math.max(...z) - zMin + 200].join(' ');
  return `<svg viewBox="${cadre}">
    <polyline points="${points.join(' ')}" fill="none" stroke="#fff" stroke-width="70" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${points[0][0]}" cy="${points[0][1]}" r="90" fill="#ffd23f"/></svg>`;
}
