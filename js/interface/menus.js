// Les écrans du jeu (ceux du mode Rallye sont dans rallye.js) : accueil, garage, choix de la spéciale, classement, pause et résultats.
import { VOITURES } from '../donnees/voitures.js';
import { CIRCUITS, TYPES } from '../donnees/circuits.js';
import { PIECES, EMPLACEMENTS, nomDuBuild } from '../donnees/pieces.js';
import { equiper } from '../physique.js';
import { jeu } from '../jeu.js';
import { lireRecord, formaterTemps } from '../records.js';
import { lireClassement, publierTemps, lirePseudo, retenirPseudo } from '../classement.js';
import { exposerVoiture, ecouterRotation } from './garage.js';
import { ecran, afficher, bouton, lancer, reprendre, fiche, echapper, miniCarte, nomCourt, particularites } from './ecran.js';
import { ecranRallye, ecranPauseRallye, ecranFinSpeciale } from './rallye.js';

export const auGarage = () => !ecran.hidden && ecran.classList.contains('garage');
ecouterRotation(ecran, auGarage);

const recommencer = () => lancer(jeu.circuit, ecranSpeciales);

export function ecranAccueil() {
  afficher(`<h1>TRAVERS</h1><h2>Rallye de montagne</h2>${bouton('garage', 'Jouer', true)}${bouton('rallye', 'Mode Rallye')}${bouton('classement', 'Classement')}`,
    { garage: ecranGarage, rallye: () => ecranRallye(ecranAccueil), classement: () => ecranClassement() });
}

function ecranGarage() {
  const { nom, specialite } = jeu.voiture;
  const favoris = CIRCUITS.filter(c => c.type === specialite).map(c => c.nom).join(', ');
  const choix = VOITURES.map((v, i) => `
    <button class="carte" style="border-bottom:8px solid ${v.couleur}" data-action="choisir" data-numero="${i}"
      aria-pressed="${v === jeu.voiture}">${v.nom.split(' ')[0]}</button>`).join(' ');

  afficher(`
    <h2>Garage</h2>
    <div class="fiche"><b>${nom}</b>
      ${fiche(jeu.voiture)}
      <p class="specialite">★ ${TYPES[specialite]}<br><small>${favoris}</small></p>
    </div>
    <div>${choix}</div>
    <div>${bouton('accueil', 'Retour')}${bouton('speciales', 'Choisir la spéciale', true)}</div>`,
  {
    choisir: i => { jeu.voiture = VOITURES[i]; ecranGarage(); },
    accueil: ecranAccueil,
    speciales: ecranSpeciales,
  }, 'garage');
  exposerVoiture(jeu.voiture);
}

function ecranSpeciales() {
  const cartes = CIRCUITS.map((c, i) => {
    const record = lireRecord(c), favorite = VOITURES.find(v => v.specialite === c.type)?.id;
    return `<button class="carte" data-action="choisir" data-numero="${i}">${miniCarte(c.points)}
      <b>${c.nom}</b>${TYPES[c.type]} · ${particularites(c)}
      <br><span class="${c.type === jeu.voiture.specialite ? 'favorite' : ''}">★ ${nomCourt(favorite)}</span>
      <br>Record : ${record ? `${formaterTemps(record.temps)} (${nomCourt(record.voiture)})` : '--'}</button>`;
  }).join('');

  afficher(`<h2>Choisis ta spéciale</h2><p>Tu roules en ${nomCourt(jeu.voiture.id)}. ★ : voiture avantagée sur ce circuit.</p><div class="grille">${cartes}</div>${bouton('garage', 'Retour au garage')}${bouton('classement', 'Classement')}`, {
    choisir: i => ecranBuild(CIRCUITS[i]),
    classement: () => ecranClassement(),
    garage: ecranGarage,
  });
}

// Le build : une pièce par emplacement, choisie avant la course
function ecranBuild(circuit) {
  const choix = emplacement => PIECES.map((p, i) => p.emplacement !== emplacement ? '' : `
    <button class="carte piece" data-action="monter" data-numero="${i}" aria-pressed="${p === jeu.build[emplacement]}">
      <b>${p.nom}</b><span class="plus">+ ${p.plus}</span><span class="moins">− ${p.moins}</span></button>`).join('');
  const defilement = ecran.scrollTop;

  afficher(`<h2>${circuit.nom}</h2>
    <p>${TYPES[circuit.type]}. Choisis tes pièces : chacune a un avantage et un défaut.</p>
    ${Object.entries(EMPLACEMENTS).map(([emplacement, nom]) =>
      `<h3>${nom}</h3><div class="grille pieces">${choix(emplacement)}</div>`).join('')}
    <div class="fiche equipee"><b>${nomCourt(jeu.voiture.id)} équipée</b>${fiche(equiper(jeu.voiture, jeu.build))}</div>
    ${bouton('speciales', 'Retour')}${bouton('partir', 'Départ !', true)}`,
  {
    monter: i => {
      jeu.build[PIECES[i].emplacement] = PIECES[i];
      ecranBuild(circuit);
      ecran.querySelector(`[data-numero="${i}"]`).focus({ preventScroll: true });
    },
    speciales: ecranSpeciales,
    partir: () => lancer(circuit, ecranSpeciales),
  }, 'build');
  ecran.scrollTop = defilement;
}

const changerPieces = () => ecranBuild(jeu.circuit);

export function ecranPause() {
  if (jeu.rallye) return ecranPauseRallye();
  afficher(`<h2>Pause</h2>${bouton('reprendre', 'Reprendre', true)}${bouton('recommencer', 'Recommencer')}
    ${bouton('pieces', 'Pièces')}${bouton('speciales', 'Spéciales')}${bouton('garage', 'Garage')}`,
  { reprendre, recommencer, pieces: changerPieces, speciales: ecranSpeciales, garage: ecranGarage });
}

export function ecranResultats() {
  if (jeu.rallye) return ecranFinSpeciale();
  const { circuit, voiture } = jeu, { temps, build } = jeu.course;
  const record = formaterTemps(lireRecord(circuit)?.temps);
  afficher(`<h2>Arrivée !</h2><h1>${formaterTemps(temps)}</h1>
    <p>${circuit.nom} · Ton record : ${record}</p>
    <form class="publier">
      <input name="pseudo" maxlength="16" required placeholder="Ton pseudo" aria-label="Ton pseudo" autocomplete="nickname">
      <button class="action">Publier mon temps</button>
    </form>
    <p class="avis" role="status"></p>
    <div class="tableau"></div>
    ${bouton('recommencer', 'Rejouer', true)}${bouton('pieces', 'Pièces')}${bouton('speciales', 'Autre spéciale')}${bouton('garage', 'Garage')}`,
  { recommencer, pieces: changerPieces, speciales: ecranSpeciales, garage: ecranGarage });

  const formulaire = ecran.querySelector('form'), avis = ecran.querySelector('.avis');
  const tableau = ecran.querySelector('.tableau');
  formulaire.pseudo.value = lirePseudo();
  remplirTableau(tableau, circuit);
  formulaire.onsubmit = async evenement => {
    evenement.preventDefault();
    const pseudo = formulaire.pseudo.value.trim(), envoyer = formulaire.querySelector('button');
    envoyer.disabled = true;
    try {
      const { rang, ameliore } = await publierTemps(pseudo, circuit, voiture, build, temps);
      retenirPseudo(pseudo);
      formulaire.hidden = true;
      avis.textContent = ameliore ? `Temps publié : tu es n° ${rang} !` : `Ton meilleur temps publié reste devant : tu es n° ${rang}.`;
      remplirTableau(tableau, circuit);
    } catch (erreur) {
      avis.textContent = erreur.message;
      envoyer.disabled = false;
    }
  };
}

function ecranClassement(circuit = jeu.circuit) {
  const choix = CIRCUITS.map((c, i) => `<button class="carte" data-action="choisir" data-numero="${i}"
    aria-pressed="${c === circuit}">${c.nom}</button>`).join('');
  afficher(`<h2>Classement</h2><div class="onglets">${choix}</div><div class="tableau"></div>
    ${bouton('accueil', 'Accueil')}${bouton('garage', 'Jouer', true)}`,
  { choisir: i => ecranClassement(CIRCUITS[i]), accueil: ecranAccueil, garage: ecranGarage });
  remplirTableau(ecran.querySelector('.tableau'), circuit);
}

async function remplirTableau(zone, circuit) {
  try {
    const scores = await lireClassement(circuit);
    if (!scores.length) {
      zone.innerHTML = '<p>Aucun temps publié. Sois le premier !</p>';
      return;
    }
    const moi = lirePseudo().toLowerCase();
    zone.innerHTML = `<table><thead><tr><th>#</th><th>Pilote</th><th>Voiture</th><th>Temps</th></tr></thead><tbody>${
      scores.map((s, i) => `<tr class="${s.pseudo.toLowerCase() === moi ? 'moi' : ''}"><td>${i + 1}</td><td>${echapper(s.pseudo)}</td>
        <td>${nomCourt(s.voiture)}<small>${nomDuBuild(s.pneus, s.chassis)}</small></td><td>${formaterTemps(s.temps)}</td></tr>`).join('')
    }</tbody></table>`;
  } catch (erreur) {
    zone.innerHTML = `<p>${echapper(erreur.message)}</p>`;
  }
}
