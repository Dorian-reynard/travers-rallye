// Les écrans du mode Rallye : départ, choix d'une pièce entre deux spéciales, pause et arrivée.
import { VOITURES } from '../donnees/voitures.js';
import { TYPES } from '../donnees/circuits.js';
import { jeu, recommencerCourse } from '../jeu.js';
import { creerRallye, specialeEnCours, tempsTotal, finirSpeciale, monterPiece } from '../rallye.js';
import { formaterTemps } from '../records.js';
import { ecran, afficher, bouton, lancer, reprendre, miniCarte, nomCourt, particularites } from './ecran.js';

let quitter; // fonction qui ramène à l'accueil

export function ecranRallye(retour, rallye = creerRallye()) {
  quitter = () => { jeu.rallye = null; retour(); };
  ecranDepart(rallye);
}

const partir = () => lancer(specialeEnCours(jeu.rallye), quitter);

// Les spéciales du rallye : le temps de celles qui sont finies, le terrain des autres
const parcours = rallye => `<div class="grille parcours">${rallye.speciales.map((c, i) => {
  const temps = rallye.temps[i], favorite = VOITURES.find(v => v.specialite === c.type)?.id;
  return `<div class="carte ${temps ? 'finie' : ''}">${miniCarte(c.points)}<b>${i + 1}. ${c.nom}</b>${
    temps ? formaterTemps(temps) : `${TYPES[c.type]} · ${particularites(c)}<br>★ ${nomCourt(favorite)}`}</div>`;
}).join('')}</div>`;

const cartePiece = p => `<b>${p.nom}</b><span class="plus">+ ${p.texte}</span>${
  p.risque ? `<span class="moins">− ${p.risque}</span>` : ''}`;

const piecesMontees = rallye => rallye.bonus.length
  ? `<p>Pièces montées : <strong>${rallye.bonus.map(p => p.nom).join(' + ')}</strong></p>` : '';

function ecranDepart(rallye) {
  const voitures = VOITURES.map((v, i) => `
    <button class="carte" style="border-bottom:8px solid ${v.couleur}" data-action="choisir" data-numero="${i}"
      aria-pressed="${v === jeu.voiture}">${nomCourt(v.id)}</button>`).join(' ');
  afficher(`<h2>Rallye</h2>
    <p>${rallye.speciales.length} spéciales à la suite, avec la même voiture. Entre deux spéciales, tu gagnes une pièce.
      C'est le temps total qui compte.</p>
    ${parcours(rallye)}
    <h3>Ta voiture</h3><div class="voitures">${voitures}</div>
    ${bouton('quitter', 'Retour')}${bouton('partir', 'Départ !', true)}`,
  {
    choisir: i => { jeu.voiture = VOITURES[i]; ecranDepart(rallye); },
    quitter,
    partir: () => { jeu.rallye = rallye; partir(); },
  });
}

// Appelé à la fin de chaque spéciale
export function ecranFinSpeciale() {
  const { rallye } = jeu;
  finirSpeciale(rallye, jeu.course.temps);
  if (specialeEnCours(rallye)) ecranChoix(rallye);
  else ecranArrivee(rallye);
}

function ecranChoix(rallye, choisie = null) {
  const defilement = ecran.scrollTop;
  const pieces = rallye.choix.map((p, i) => `
    <button class="carte piece" data-action="choisir" data-numero="${i}" aria-pressed="${p === choisie}">${cartePiece(p)}</button>`).join('');
  afficher(`<h2>${formaterTemps(rallye.temps.at(-1))} · Total : ${formaterTemps(tempsTotal(rallye))}</h2>
    ${parcours(rallye)}
    ${piecesMontees(rallye)}
    <h3>Choisis une pièce pour la suite</h3><div class="grille pieces">${pieces}</div>
    ${bouton('quitter', 'Abandonner')}${bouton('suivante', 'Spéciale suivante', true)}`,
  {
    choisir: i => {
      ecranChoix(rallye, rallye.choix[i]);
      ecran.querySelector(`[data-numero="${i}"]`).focus({ preventScroll: true });
    },
    quitter,
    suivante: () => { monterPiece(rallye, choisie); partir(); },
  });
  ecran.querySelector('[data-action=suivante]').disabled = !choisie;
  ecran.scrollTop = defilement;
}

function ecranArrivee(rallye) {
  afficher(`<h2>Rallye terminé !</h2><h1>${formaterTemps(tempsTotal(rallye))}</h1>
    <p>En ${nomCourt(jeu.voiture.id)}</p>
    ${parcours(rallye)}
    ${piecesMontees(rallye)}
    ${bouton('nouveau', 'Nouveau rallye', true)}${bouton('rejouer', 'Rejouer ces spéciales')}${bouton('quitter', 'Accueil')}`,
  {
    nouveau: () => { jeu.rallye = null; ecranDepart(creerRallye()); },
    rejouer: () => { jeu.rallye = null; ecranDepart(creerRallye(rallye.speciales)); },
    quitter,
  });
}

export function ecranPauseRallye() {
  afficher(`<h2>Pause</h2>${piecesMontees(jeu.rallye)}
    ${bouton('reprendre', 'Reprendre', true)}${bouton('recommencer', 'Repartir du départ')}${bouton('quitter', 'Abandonner')}
    <p>Repartir du départ ne remet pas le chrono à zéro.</p>`,
  { reprendre, recommencer: () => lancer(jeu.circuit, quitter, recommencerCourse), quitter });
}
