// L'écran du classement : podium, prochaine cible et écarts, par circuit ou tous circuits réunis.
import { CIRCUITS } from '../donnees/circuits.js';
import { trouverRunes } from '../donnees/runes.js';
import { formaterTemps } from '../records.js';
import { lireClassement, lireGeneral } from '../serveur.js';
import { compte } from '../compte.js';
import { ecran, afficher, brancher, echapper, nomCourt } from './ecran.js';
import { miniature } from './miniatures.js';
import { insigne, medaille } from '../medailles.js';

export const ecart = secondes => `${Math.max(.001, secondes).toFixed(3)} s`;
export const place = rang => rang === 1 ? '1<sup>er</sup>' : `${rang}<sup>e</sup>`;
const pluriel = (nombre, mot) => `${nombre} ${mot}${nombre > 1 ? 's' : ''}`;
const estMoi = ligne => compte.connecte && ligne.pseudo === compte.pseudo;

// circuit : null pour le classement général. « suite » : { entete, retour(), voir(circuit), courir(circuit), revoir(circuit),
//            revoirPilote(circuit), defierPilote(circuit) }
export async function afficherClassement(circuit, suite) {
  const onglet = (c, i) => `<button class="onglet" data-action="choisir" data-numero="${i}" aria-pressed="${c === circuit}">
    <span>${c ? c.nom : 'Général'}</span><b data-rang="${c ? c.id : 'general'}"></b></button>`;
  afficher(`<div class="palmares">
      <nav class="onglets" aria-label="Circuits">${onglet(null, -1)}${CIRCUITS.map(onglet).join('')}</nav>
      <section class="tableau" aria-live="polite"><p>Chargement…</p></section>
    </div>`,
  { choisir: i => suite.voir(CIRCUITS[i] ?? null), retour: suite.retour }, 'classement', suite.entete);
  const zone = ecran.querySelector('.tableau');
  try {
    const [general, scores] = await Promise.all([lireGeneral(), circuit && lireClassement(circuit)]);
    if (!zone.isConnected) return; // le joueur est déjà passé à un autre écran
    noterRangs(general);
    const onglets = ecran.querySelector('.onglets'), choisi = onglets.querySelector('[aria-pressed=true]');
    onglets.scrollLeft = choisi.offsetLeft - (onglets.clientWidth - choisi.offsetWidth) / 2; // sur téléphone
    zone.innerHTML = circuit ? tableauCircuit(circuit, scores) : tableauGeneral(general);
    brancher(zone, { courir: i => suite.courir(CIRCUITS[i]), revoir: () => suite.revoir(circuit),
      revoirPilote: () => suite.revoirPilote(circuit), defierPilote: () => suite.defierPilote(circuit) });
  } catch (erreur) {
    zone.innerHTML = `<p>${echapper(erreur.message)}</p>`;
  }
}

// Ta place, à côté du nom de chaque circuit
function noterRangs({ moi, mesRangs }) {
  for (const badge of ecran.querySelectorAll('[data-rang]')) {
    const rang = badge.dataset.rang === 'general' ? moi?.rang : mesRangs[badge.dataset.rang]?.rang;
    badge.textContent = rang ?? '–';
    badge.className = rang <= 3 ? `medaille m${rang}` : 'medaille';
    badge.setAttribute('aria-label', rang ? `ta place : ${rang}` : 'pas encore de temps');
  }
}

// ---------- Un circuit ----------

function tableauCircuit(circuit, { scores, moi, devant, aRevoir, pilote, libre }) {
  const premier = scores[0]?.temps;
  const ligne = s => ({
    ...s, image: miniature(s.voiture), valeur: formaterTemps(s.temps, 3),
    detail: [nomCourt(s.voiture), ...trouverRunes(s.runes).map(r => r.nom)].join(' · '),
    ecart: s.temps > premier ? `+${ecart(s.temps - premier)}` : '',
    part: premier / s.temps,
  });
  return cibleCircuit(scores, moi, devant) + courses(circuit, moi, aRevoir, pilote, libre) + podium(scores.slice(0, 3).map(ligne)) + liste(scores.map(ligne), moi && ligne(moi));
}

// Les courses à revoir montrent des raccourcis : il faut d'abord l'or (le serveur le vérifie aussi).
// « libre » : le serveur des IA montre tout, même sans l'or.
// « pilote » est le pilote automatique : hors classement, et absent tant qu'on n'a pas l'or.
function courses(circuit, moi, aRevoir, pilote, libre) {
  if (!libre && medaille(circuit, moi?.temps)?.id !== 'or') {
    return `<p class="revoir">${insigne(null)}<span>Gagne l'or, ${circuit.medailles.or} s, pour débloquer le pilote automatique${aRevoir ? ` et revoir la course de ${echapper(aRevoir.pseudo)}` : ''}</span></p>`;
  }
  const meilleur = aRevoir ? `<button class="revoir" data-action="revoir">▶ Revoir la course de ${echapper(aRevoir.pseudo)} (${formaterTemps(aRevoir.temps, 3)})</button>` : '';
  if (!pilote) return meilleur;
  const ecartPilote = moi.temps - pilote.temps;
  return `${meilleur}<div class="pilote-auto">${miniature(pilote.voiture)}
    <span><b>Pilote automatique · ${formaterTemps(pilote.temps, 3)}</b><small>${ecartPilote < 0 ? `Battu de ${ecart(-ecartPilote)} !` : `Il est devant toi de ${ecart(ecartPilote)}.`} Hors classement.</small></span>
    <button class="action" data-action="revoirPilote">▶ Revoir</button><button class="action" data-action="defierPilote">Le défier</button></div>`;
}

function cibleCircuit(scores, moi, devant) {
  if (!scores.length) return cible('Aucun temps ici', 'La première place est libre.', circuitAffiche());
  if (!moi) return cible(`${formaterTemps(scores[0].temps, 3)} à battre`, `${echapper(scores[0].pseudo)} est en tête. Tu n'as pas encore de temps ici.`, circuitAffiche());
  if (devant) {
    return cible(`${ecart(moi.temps - devant.temps)} à gagner`,
      `pour passer devant ${echapper(devant.pseudo)} et prendre la ${place(devant.rang).replace('1<sup>er', '1<sup>re')} place.`, circuitAffiche());
  }
  const second = scores.find(s => s.temps > moi.temps);
  return cible('Tu es en tête', second ? `${echapper(second.pseudo)} n'est qu'à ${ecart(second.temps - moi.temps)}.` : 'Personne d\'autre n\'a encore osé.', circuitAffiche());
}

// ---------- Général ----------

function tableauGeneral({ pilotes, moi, devant, mesRangs }) {
  const meilleur = pilotes[0]?.points;
  const ligne = p => ({
    ...p, image: '', valeur: `${p.points} pts`, ecart: p.points < meilleur ? `−${meilleur - p.points}` : '', part: p.points / meilleur,
    detail: `${pluriel(p.victoires, 'victoire')} · ${pluriel(p.circuits, 'circuit')} sur ${CIRCUITS.length}`,
  });
  return cibleGeneral(pilotes, moi, devant, mesRangs) + podium(pilotes.slice(0, 3).map(ligne)) + liste(pilotes.map(ligne), moi && ligne(moi))
    + '<p class="aide">Chaque circuit rapporte 25 points au 1<sup>er</sup>, puis 18, 15, 12, 10, 8, 6, 4 et 2. Ensuite, 1 point pour tout temps publié.</p>';
}

// Propose le circuit où il y a le plus à gagner : un circuit sans temps, sinon le plus mauvais rang
function cibleGeneral(pilotes, moi, devant, mesRangs) {
  const rang = c => mesRangs[c.id]?.rang ?? Infinity;
  const circuit = CIRCUITS.reduce((pire, c) => rang(c) > rang(pire) ? c : pire);
  const conseil = rang(circuit) === 1 ? 'Tu es premier partout : reste à défendre ta place.'
    : rang(circuit) === Infinity ? `Tu n'as pas encore de temps sur ${circuit.nom}.` : `Tu n'es que ${place(rang(circuit))} sur ${circuit.nom}.`;
  const titre = !moi ? 'Marque tes premiers points' : !devant ? 'Tu mènes le championnat'
    : devant.points === moi.points ? `À égalité de points avec ${echapper(devant.pseudo)}` : `${pluriel(devant.points - moi.points, 'point')} de retard sur ${echapper(devant.pseudo)}`;
  return cible(titre, conseil, rang(circuit) > 1 && circuit);
}

// ---------- Morceaux d'écran ----------

// Le bouton dit toujours la même chose et mène toujours au garage, avec ce circuit déjà choisi
function cible(titre, texte, circuit) {
  return `<div class="cible"><div><b>${titre}</b><span>${texte}</span></div>
    ${circuit ? `<button class="action principale" data-action="courir" data-numero="${CIRCUITS.indexOf(circuit)}">Courir sur ${circuit.nom}</button>` : ''}</div>`;
}

const circuitAffiche = () => CIRCUITS[ecran.querySelector('.onglet[aria-pressed=true]').dataset.numero];

function podium(lignes) {
  const marche = (l, i) => l ? `<li class="marche m${l.rang}${estMoi(l) ? ' moi' : ''}" style="--ordre:${i}">
      ${l.image}<b>${echapper(l.pseudo)}</b><strong>${l.valeur}</strong><small>${l.detail}</small><i>${l.rang}</i></li>`
    : `<li class="marche m${i + 1} libre" style="--ordre:${i}"><b>À prendre</b><i>${i + 1}</i></li>`;
  return `<ol class="podium">${[0, 1, 2].map(i => marche(lignes[i], i)).join('')}</ol>`;
}

// À partir de la 4e place. Si le joueur est plus loin que la fin du tableau, sa ligne est ajoutée en dessous.
function liste(lignes, moi) {
  const ligne = l => `<li class="${estMoi(l) ? 'moi' : ''}" style="--part:${(l.part * 100).toFixed(1)}%">
    <i>${l.rang}</i>${l.image}<span><b>${echapper(l.pseudo)}</b><small>${l.detail}</small></span><span class="ecart">${l.ecart}</span><strong>${l.valeur}</strong></li>`;
  const suite = lignes.slice(3).map(ligne);
  if (moi && !lignes.some(estMoi)) suite.push('<li class="coupure" aria-hidden="true">⋯</li>', ligne(moi));
  return suite.length ? `<ol class="poursuivants">${suite.join('')}</ol>` : '';
}
