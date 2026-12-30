// Les écrans : menu principal, préparation (circuit, voiture, runes), pause et résultats.
import { VOITURES } from '../donnees/voitures.js';
import { CIRCUITS, TYPES } from '../donnees/circuits.js';
import { RUNES, EMPLACEMENTS, changerRune, retenirRunes } from '../donnees/runes.js';
import { jeu, preparerCourse, preparerRediffusion, arreterRediffusion } from '../jeu.js';
import { lireRecord, formaterTemps } from '../records.js';
import { compte, sortir, retrouverCompte } from '../compte.js';
import { ecran, afficher, brancher, bouton, echapper, nomCourt } from './ecran.js';
import { ouvrirSession, ecranConnexion } from './connexion.js';
import { afficherClassement, ecart, place } from './classement.js';
import { medaille, prochaine, insigne } from '../medailles.js';
import { trouverPilote, NOM_PILOTE } from '../rival.js';
import { lireClassement, lireGeneral, lireMeilleurParcours } from '../serveur.js';
import { exposerVoiture, ecouterRotation } from './garage.js';
import { fiche } from './fiche.js';
import { miniature } from './miniatures.js';

export const auGarage = () => !ecran.hidden && ecran.classList.contains('garage');
ecouterRotation(ecran, auGarage);

// ---------- Se déplacer entre les écrans ----------

// Les écrans traversés depuis le menu principal : « retour » revient toujours au précédent.
let chemin = [];

export function aller(destination) {
  arreterRediffusion();
  const deja = chemin.indexOf(destination);
  if (deja >= 0) chemin.length = deja; // on y est déjà passé : on revient en arrière au lieu de tourner en rond
  chemin.push(destination);
  destination();
}

function retour() {
  chemin.pop();
  aller(chemin.at(-1));
}

// Le haut de tous les écrans, sauf le menu principal et la course : où mène le retour, et où on est
function entete(milieu) {
  const noms = new Map([[ecranAccueil, 'Menu principal'], [ecranCircuits, 'Circuits'], [ecranGarage, 'Garage'], [ecranRunes, 'Runes'],
    [ecranClassement, 'Classement'], [ecranRediffusion, 'Rediffusion'], [ecranPause, 'Pause'], [ecranResultats, 'Résultats'], [ecranEntree, 'Jeu']]);
  return `<header class="entete"><button class="retour" data-action="retour">‹ ${noms.get(chemin.at(-2))}</button>${milieu}</header>`;
}

// Les trois étapes avant de partir, avec le choix actuel. On peut cliquer sur chacune.
function etapes(numero) {
  const liste = [['Circuit', jeu.circuit.nom], ['Voiture', nomCourt(jeu.voiture.id)], ['Runes', bilanRunes()]];
  return entete(`<nav class="etapes" aria-label="Préparation">${liste.map(([nom, choix], i) => `
    <button data-action="etape" data-numero="${i}" ${i === numero ? 'aria-current="step"' : ''}><i>${i + 1}</i><span>${nom}<b>${choix}</b></span></button>`).join('')}</nav>`);
}
const etape = i => aller([ecranCircuits, ecranGarage, ecranRunes][i]);

const bilanRunes = () => jeu.runes.length ? `${jeu.runes.length} sur ${Object.keys(EMPLACEMENTS).length}` : 'Aucune';

function reprendre() {
  chemin = [ecranAccueil];
  jeu.enPause = false;
  ecran.hidden = true;
}

// Part avec le circuit, la voiture et les runes choisis
async function partir() {
  afficher(`<h2>${jeu.circuit.nom}</h2><p>Chargement…</p>`, {});
  try {
    if (await preparerCourse()) reprendre();
  } catch (erreur) {
    console.error(erreur);
    afficher(`<h2>Chargement impossible</h2><p>Le circuit ou la voiture n'a pas pu être chargé.</p>
      ${bouton('partir', 'Réessayer', true)}${bouton('accueil', 'Menu principal')}`,
    { partir, accueil: () => aller(ecranAccueil) });
  }
}

// ---------- Menu principal ----------

export function ecranAccueil() {
  const pilote = compte.connecte ? `Pilote : <b>${echapper(compte.pseudo)}</b>` : 'Hors ligne : temps non publiés';
  const entree = (action, nom, texte, principale = '') => `<button class="entree ${principale}" data-action="${action}"><b>${nom}</b><small>${texte}</small></button>`;
  afficher(`<div class="panneau"><h1>TRAVERS</h1><p class="lieu">Rallye de montagne</p>
    ${entree('jouer', 'Jouer', 'Choisis ton circuit, ta voiture et tes runes', 'principale')}
    ${entree('classement', 'Classement', 'Les meilleurs temps de chaque circuit')}
    <p class="pilote">${pilote} <button class="lien" data-action="changer">${compte.connecte ? 'Se déconnecter' : 'Se connecter'}</button></p>
    <p class="avis" role="alert"></p></div>`,
  { jouer: () => aller(ecranCircuits), classement: () => voirClassement(null), changer }, 'garage accueil');
  exposerVoiture(jeu.voiture, jeu.runes);

  const texte = ecran.querySelector('[data-action=classement] small');
  if (compte.connecte) lireGeneral().then(({ moi }) => { if (moi) texte.innerHTML = `Tu es ${place(moi.rang)} au général`; }).catch(() => {});
}

async function changer() {
  try {
    if (!compte.connecte) return ouvrirSession(() => aller(ecranAccueil));
    await sortir();
    ecranConnexion(() => aller(ecranAccueil));
  } catch (erreur) {
    ecran.querySelector('.avis').textContent = erreur.message;
  }
}

// ---------- Classement ----------

let circuitClasse = null; // null : le classement général

function voirClassement(circuit) {
  circuitClasse = circuit;
  aller(ecranClassement);
}

const ecranClassement = () => afficherClassement(circuitClasse, {
  entete: entete('<h2>Classement</h2>'), retour, voir: voirClassement, courir: choisirCircuit,
  revoir: () => revoir(false), revoirPilote: () => revoir(true), defierPilote,
});

let filmDuPilote = false; // la rediffusion montre le pilote automatique, ou le meilleur joueur
let filmDe = '';          // ou ce joueur-là

// Ouvre directement une course, depuis la page des IA : /?revoir=volcan&pseudo=IA Ada
export async function ouvrirFilm(circuit, pseudo) {
  await retrouverCompte().catch(() => {}); // on peut regarder sans compte
  chemin = [ecranEntree];
  circuitClasse = circuit;
  filmDe = pseudo;
  aller(ecranRediffusion);
}

const ecranEntree = () => ouvrirSession(() => { chemin = []; aller(ecranAccueil); });

function revoir(pilote) {
  filmDuPilote = pilote;
  filmDe = '';
  aller(ecranRediffusion);
}

function defierPilote(circuit) {
  jeu.contrePilote = true;
  choisirCircuit(circuit);
}

// La course du meilleur ou du pilote automatique, en boucle, derrière un écran transparent
async function ecranRediffusion() {
  const circuit = circuitClasse, pilote = filmDuPilote;
  const actions = { retour, courir: () => pilote ? defierPilote(circuit) : choisirCircuit(circuit) };
  afficher('<p>Chargement…</p>', actions, 'rediffusion', entete(`<h2>${circuit.nom}</h2>`));
  const contenu = ecran.querySelector('.contenu'), chrono = document.createElement('strong');
  try {
    const film = pilote ? await trouverPilote(circuit) : await lireMeilleurParcours(circuit, filmDe);
    if (!film) throw new Error('Pilote automatique indisponible');
    if (!contenu.isConnected || !await preparerRediffusion(circuit, film, chrono)) return;
    const equipement = [nomCourt(film.voiture), ...RUNES.filter(r => film.runes.includes(r.id)).map(r => r.nom)].join(' · ');
    contenu.innerHTML = `<div class="film"><span><b>${echapper(film.pseudo)}</b><small>${equipement}</small></span></div>${bouton('courir', 'À mon tour', true)}`;
    contenu.firstElementChild.append(chrono);
    brancher(contenu, actions);
  } catch (erreur) {
    if (!contenu.isConnected) return;
    console.error(erreur);
    contenu.innerHTML = `<p>${echapper(erreur.message)}</p>`;
  }
}

// ---------- Avant de partir : circuit, voiture, runes ----------

function choisirCircuit(circuit) {
  jeu.circuit = circuit;
  aller(ecranGarage);
}

function ecranGarage() {
  const choix = VOITURES.map((v, i) => `
    <button class="vehicule" style="--couleur:${v.couleur}" data-action="choisir" data-numero="${i}"
      aria-pressed="${v === jeu.voiture}">${miniature(v.id)}<b>${v.specialite === jeu.circuit.type ? '★ ' : ''}${nomCourt(v.id)}</b></button>`).join('');

  afficher(`
    <p class="astuce">★ : voiture avantagée sur ${jeu.circuit.nom}</p>
    ${fiche(jeu.voiture, jeu.runes)}
    <div class="vehicules">${choix}</div>
    ${choixFantome()}
    <div>${bouton('runes', 'Choisir les runes')}${bouton('partir', 'Partir', true)}</div>`,
  {
    choisir: i => {
      jeu.voiture = VOITURES[i];
      ecranGarage();
      ecran.querySelector(`.vehicule[data-numero="${i}"]`).focus();
    },
    fantome: i => {
      jeu.contrePilote = !!i;
      ecranGarage();
      ecran.querySelector(`[data-action=fantome][data-numero="${i}"]`).focus();
    },
    runes: () => aller(ecranRunes), partir, retour, etape,
  }, 'garage', etapes(1));
  exposerVoiture(jeu.voiture, jeu.runes);
}

// Avec l'or sur ce circuit, on choisit contre qui courir
function choixFantome() {
  const temps = compte.pilotes[jeu.circuit.id];
  if (!temps) return '';
  return `<div class="fantomes" role="group" aria-label="Fantôme"><span>Fantôme</span>${['Joueur devant', `${NOM_PILOTE} · ${formaterTemps(temps)}`].map((nom, i) => `
    <button data-action="fantome" data-numero="${i}" aria-pressed="${jeu.contrePilote === !!i}">${nom}</button>`).join('')}</div>`;
}

// Les runes : une augmentation par emplacement, visible aussitôt sur la voiture.
function ecranRunes() {
  const ligne = ([emplacement, nom]) => `<div class="ligne"><h3>${nom}</h3>${RUNES.map((r, i) => r.emplacement !== emplacement ? '' : `
    <button class="rune" data-action="choisir" data-numero="${i}" aria-pressed="${jeu.runes.includes(r)}">
      ${miniature(r.id)}<span><b>${r.nom}</b><small>${r.texte}</small></span></button>`).join('')}</div>`;
  const choisies = jeu.runes.map(r => `<li><b>${r.nom}</b> : ${r.texte}</li>`).join('');

  afficher(`<p class="astuce">Une par ligne : elles changent ta façon de rouler.</p>
    ${fiche(jeu.voiture, jeu.runes)}
    <div class="runes">${Object.entries(EMPLACEMENTS).map(ligne).join('')}</div>
    <ul class="choisies">${choisies}</ul>
    <div>${bouton('partir', 'Partir', true)}</div>`,
  {
    choisir: i => {
      jeu.runes = changerRune(jeu.runes, RUNES[i]);
      retenirRunes(jeu.runes);
      ecranRunes();
      ecran.querySelector(`[data-numero="${i}"]`).focus();
    },
    partir, retour, etape,
  }, 'garage', etapes(2));
  exposerVoiture(jeu.voiture, jeu.runes);
}

function ecranCircuits() {
  const cartes = CIRCUITS.map((c, i) => {
    const particularites = [c.biome, c.regle, c.bosses && 'bosses', c.tunnels && 'tunnels', c.ponts && 'ponts', c.verglas && 'verglas']
      .filter(p => p && p !== c.type).join(', ') || 'route ouverte';
    const record = lireRecord(c), but = prochaine(c, record?.temps), favorite = VOITURES.find(v => v.specialite === c.type)?.id;
    return `<button class="carte" data-action="choisir" data-numero="${i}" aria-pressed="${c === jeu.circuit}">${miniCarte(c.points)}
      ${insigne(medaille(c, record?.temps))}<b>${c.nom}</b>${TYPES[c.type]} · ${particularites}
      <br><span class="favorite">★ ${nomCourt(favorite)}</span>
      <br>Record : ${record ? `${formaterTemps(record.temps)} (${nomCourt(record.voiture)})` : '--'}
      <br><small>${but ? `${but.nom} : ${c.medailles[but.id]} s` : texteOr(c, record.temps)}</small></button>`;
  }).join('');

  afficher(`<h2>Choisis ton circuit</h2><div class="grille">${cartes}</div><p class="astuce">★ : la voiture avantagée sur ce circuit</p>`,
    { choisir: i => choisirCircuit(CIRCUITS[i]), retour, etape }, '', etapes(0));
}

// ---------- Pause et arrivée : un panneau à gauche, la course reste visible à côté ----------

export function ecranPause() {
  const { temps, ancienTemps, rival } = jeu.course, { voiture, runes, contrePilote } = jeu.depart;
  const but = prochaine(jeu.depart.circuit, ancienTemps);
  const change = voiture !== jeu.voiture || contrePilote !== jeu.contrePilote || `${runes.map(r => r.id).sort()}` !== `${jeu.runes.map(r => r.id).sort()}`;
  const ligne = (nom, valeur) => `<div><dt>${nom}</dt><dd>${valeur}</dd></div>`;
  ecranCourse(`<h2>Pause</h2>
    <dl class="temps">${ligne('Chrono', formaterTemps(temps))}${ligne('Ton record', formaterTemps(ancienTemps))}
      ${but ? ligne(`${but.titre}`, `${jeu.depart.circuit.medailles[but.id]} s`) : ''}
      ${rival ? ligne(echapper(rival.pseudo), formaterTemps(rival.temps)) : ''}</dl>
    ${change ? '<p class="change">Tes nouveaux choix serviront en recommençant.</p>' : ''}`,
  `${boutonTouche('reprendre', 'Reprendre', 'Échap', true)}${boutonTouche('recommencer', 'Recommencer', 'R')}`);
}

function ecranCourse(infos, boutons) {
  // Un autre circuit regardé puis abandonné ne compte pas ; la voiture et les runes, elles, sont gardées
  const { circuit } = jeu.depart, { voiture, runes } = jeu;
  jeu.circuit = circuit;
  const tuile = (action, titre, image, valeur) => `<button class="tuile" data-action="${action}">${image}<small>${titre}</small><b>${valeur}</b></button>`;
  afficher(`<div class="infos"><p class="lieu">${circuit.nom}</p>${infos}</div>
    <div class="suite">${boutons}
      <div class="tuiles">${tuile('circuits', 'Circuit', miniCarte(circuit.points), circuit.nom)}${tuile('garage', 'Voiture', miniature(voiture.id), nomCourt(voiture.id))}${
  tuile('runes', 'Runes', `<span class="pieces">${runes.map(r => miniature(r.id)).join('') || '+'}</span>`, bilanRunes())}</div>
      <p class="liens"><button class="lien" data-action="classement">Classement</button><button class="lien" data-action="accueil">Menu principal</button></p>
    </div>`, {
    reprendre, recommencer: partir, circuits: () => aller(ecranCircuits), garage: () => aller(ecranGarage), runes: () => aller(ecranRunes),
    classement: () => voirClassement(circuit), accueil: () => aller(ecranAccueil),
  }, 'course');
  jeu.course.avancer(0); // redessine la course : en revenant du garage, c'est lui qu'on voyait derrière
}

const boutonTouche = (action, texte, touche, principal) => bouton(action, `${texte}<kbd>${touche}</kbd>`, principal);

export async function ecranResultats() {
  const { course, depart: { circuit } } = jeu, { temps, ancienTemps } = course;
  const record = !ancienTemps || temps < ancienTemps;
  const bilan = !ancienTemps ? 'Premier temps sur ce circuit !'
    : record ? `Nouveau record ! ${ecart(ancienTemps - temps)} de mieux` : `À ${ecart(temps - ancienTemps)} de ton record (${formaterTemps(ancienTemps)})`;
  ecranCourse(`<h1>${formaterTemps(temps)}</h1>
    <p class="bilan${record ? ' record' : ''}">${bilan}</p>
    ${palier(circuit, temps, ancienTemps)}
    <div class="verdict" role="status"></div>`, boutonTouche('recommencer', 'Rejouer', 'R', true));

  const verdict = ecran.querySelector('.verdict');
  if (!compte.connecte) {
    verdict.innerHTML = '<span>Hors ligne : ce temps sera publié à ta prochaine connexion s\'il est meilleur.</span>';
    return;
  }
  try {
    // La publication est partie dès la ligne d'arrivée ; elle vaut null si le temps publié était déjà meilleur
    const publie = await course.publication, { moi, devant } = publie ?? await lireClassement(circuit);
    if (!moi) return;
    const suite = ecran.querySelector('.palier small'); // l'or gagné à l'instant débloque le pilote automatique
    if (publie && suite && !prochaine(circuit, moi.temps)) suite.textContent = texteOr(circuit, moi.temps);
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

// Après l'or, il reste le pilote automatique à battre
function texteOr(circuit, temps) {
  const pilote = compte.pilotes[circuit.id];
  if (!pilote) return 'Médaille d\'or gagnée';
  return temps < pilote ? `${NOM_PILOTE} battu ! (${formaterTemps(pilote)})` : `${NOM_PILOTE} : ${formaterTemps(pilote)}`;
}

// La médaille gagnée ou déjà obtenue, et la suivante
function palier(circuit, temps, ancienTemps) {
  const mieux = Math.min(temps, ancienTemps ?? Infinity), obtenue = medaille(circuit, mieux), but = prochaine(circuit, mieux);
  const nouvelle = obtenue !== medaille(circuit, ancienTemps);
  const suite = !but ? texteOr(circuit, mieux)
    : `${but.nom} : ${circuit.medailles[but.id]} s${but.id === 'or' ? '. Impossible en suivant toute la route…' : ''}`;
  return `<div class="palier${nouvelle ? ' nouvelle' : ''}">${insigne(obtenue)}<span>${obtenue ? obtenue.titre + (nouvelle ? ' !' : '') : 'Pas encore de médaille'}<small>${suite}</small></span></div>`;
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
