// Sons fabriqués en direct par le navigateur, sans aucun fichier audio.
// Un navigateur n'autorise le son qu'après une première action du joueur.
//
// Deux familles : les sons continus (moteur, vent, pneus...), dont on règle le volume à chaque image,
// et les sons courts (turbo, choc, arrivée...), construits à la demande avec deux briques : note() et bruit().

let audio = null;

export function demarrerSons() {
  if (audio) { audio.contexte.resume(); return; }
  const Contexte = window.AudioContext || window.webkitAudioContext;
  if (Contexte) audio = creerTable(new Contexte());
}

// La table de mixage. Séparée pour pouvoir aussi l'écouter hors du jeu, avec un OfflineAudioContext.
export function creerTable(c) {
  // Tout passe par un compresseur : beaucoup de sons à la fois ne saturent pas
  const sortie = c.createDynamicsCompressor();
  sortie.threshold.value = -16;
  sortie.ratio.value = 8;
  sortie.attack.value = .004;
  sortie.release.value = .16;
  sortie.connect(c.destination);

  // Sons courts : un léger écho leur donne de l'espace
  const courts = c.createGain(), echo = c.createDelay(.5), retour = c.createGain();
  echo.delayTime.value = .13;
  retour.gain.value = .2;
  courts.connect(sortie);
  courts.connect(echo);
  echo.connect(retour);
  retour.connect(echo);
  retour.connect(sortie);

  const souffle = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), donnees = souffle.getChannelData(0);
  for (let i = 0; i < donnees.length; i++) donnees[i] = Math.random() * 2 - 1;

  const creerFiltre = (type, frequence, q = 1) => {
    const filtre = c.createBiquadFilter();
    filtre.type = type;
    filtre.frequency.value = frequence;
    filtre.Q.value = q;
    return filtre;
  };
  const creerVolume = () => {
    const volume = c.createGain();
    volume.gain.value = 0;
    volume.connect(sortie);
    return volume;
  };
  // Vent, pneus, terre et flammes : un même souffle, filtré différemment
  const creerSouffle = (type, frequence, q) => {
    const source = c.createBufferSource(), filtre = creerFiltre(type, frequence, q), volume = creerVolume();
    source.buffer = souffle;
    source.loop = true;
    source.connect(filtre);
    filtre.connect(volume);
    source.start();
    return { filtre, volume };
  };

  // Moteur : deux ondes presque accordées, qui battent entre elles, et une basse une octave dessous
  const filtreMoteur = creerFiltre('lowpass', 700, 2), volumeMoteur = creerVolume();
  const ondes = [['sawtooth', 1, .5], ['sawtooth', 1.012, .5], ['square', .5, .45]].map(([type, rapport, force]) => {
    const onde = c.createOscillator(), volume = c.createGain();
    onde.type = type;
    onde.frequency.value = 50 * rapport;
    volume.gain.value = force;
    onde.connect(volume);
    volume.connect(filtreMoteur);
    onde.start();
    return { onde, rapport };
  });
  filtreMoteur.connect(volumeMoteur);

  return {
    contexte: c, courts, souffle, creerFiltre, ondes, filtreMoteur, volumeMoteur, vitesseEngagee: 0,
    crissement: creerSouffle('bandpass', 1700, 5),
    gravier: creerSouffle('lowpass', 420),
    vent: creerSouffle('bandpass', 700, .7),
    flamme: creerSouffle('lowpass', 520, 1.5),
    sifflement: creerSouffle('bandpass', 3200, 3),
  };
}

// ---------- Sons continus ----------

const LONGUEUR_RAPPORT = 190; // le moteur change de vitesse tous les 190

export function sonsDeConduite({ vitesse, glisse, horsPiste, enLair, gaz, turbo }, table = audio, t = table?.contexte.currentTime) {
  if (!table) return;
  const regler = (parametre, valeur, delai = .05) => parametre.setTargetAtTime(valeur, t, delai);
  const rapport = Math.floor(vitesse / LONGUEUR_RAPPORT), regime = vitesse / LONGUEUR_RAPPORT - rapport;
  // En l'air les roues tournent dans le vide : le moteur s'emballe
  const frequence = (46 + regime * 58 + Math.min(rapport, 5) * 11) * (enLair && gaz ? 1.22 : 1) * (turbo ? 1.18 : 1);
  for (const { onde, rapport: accord } of table.ondes) regler(onde.frequency, frequence * accord, .035);
  regler(table.filtreMoteur.frequency, 380 + vitesse * .9 + (gaz ? 420 : 0) + (turbo ? 1100 : 0));
  regler(table.volumeMoteur.gain, gaz ? .1 : .055);
  if (rapport > table.vitesseEngagee && gaz) { // court silence au passage de vitesse
    table.volumeMoteur.gain.cancelScheduledValues(t);
    table.volumeMoteur.gain.setTargetAtTime(.02, t, .008);
    table.volumeMoteur.gain.setTargetAtTime(.1, t + .05, .03);
  }
  table.vitesseEngagee = rapport;

  regler(table.crissement.volume.gain, !horsPiste && !enLair && glisse > 60 ? Math.min(.2, glisse / 1500) : 0);
  regler(table.crissement.filtre.frequency, 1300 + Math.min(900, glisse * 3));
  regler(table.gravier.volume.gain, horsPiste && !enLair && vitesse > 30 ? .3 : 0);
  regler(table.vent.volume.gain, Math.min(.16, Math.max(0, vitesse - 220) / 3200) * (enLair ? 1.5 : 1), .12);
  regler(table.vent.filtre.frequency, 500 + vitesse * 1.3, .12);
  regler(table.flamme.volume.gain, turbo ? .42 : 0, turbo ? .03 : .1);
  regler(table.sifflement.volume.gain, turbo ? .06 : 0, turbo ? .05 : .12);
}

export function couperSons() {
  if (!audio) return;
  for (const volume of [audio.volumeMoteur, ...[audio.crissement, audio.gravier, audio.vent, audio.flamme, audio.sifflement].map(s => s.volume)]) {
    volume.gain.cancelScheduledValues(audio.contexte.currentTime);
    volume.gain.setTargetAtTime(0, audio.contexte.currentTime, .03);
  }
}

// ---------- Sons courts ----------

// Une enveloppe : le volume monte très vite, puis s'éteint
function enveloppe(table, source, { volume, duree, retard = 0, attaque = .004 }) {
  const gain = table.contexte.createGain(), t = table.contexte.currentTime + retard;
  gain.gain.setValueAtTime(.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + attaque);
  gain.gain.exponentialRampToValueAtTime(.0001, t + duree);
  source.connect(gain);
  gain.connect(table.courts);
  return t;
}

function note(table, de, vers, reglages) {
  const onde = table.contexte.createOscillator(), juste = reglages.juste ? 1 : .97 + Math.random() * .06; // jamais deux fois le même son
  onde.type = reglages.type ?? 'triangle';
  const t = enveloppe(table, onde, reglages);
  onde.frequency.setValueAtTime(de * juste, t);
  onde.frequency.exponentialRampToValueAtTime(vers * juste, t + reglages.duree);
  onde.start(t);
  onde.stop(t + reglages.duree + .02);
}

function bruit(table, type, de, vers, reglages) {
  const source = table.contexte.createBufferSource(), filtre = table.creerFiltre(type, de, reglages.q);
  source.buffer = table.souffle;
  source.connect(filtre);
  const t = enveloppe(table, filtre, reglages);
  filtre.frequency.setValueAtTime(de, t);
  filtre.frequency.exponentialRampToValueAtTime(vers, t + reglages.duree);
  source.start(t, Math.random());
  source.stop(t + reglages.duree + .02);
}

const melodie = (table, notes, ecart, reglages) =>
  notes.forEach((frequence, i) => note(table, frequence, frequence, { juste: true, retard: i * ecart, ...reglages }));

// force : de 0 à 1 selon le son ; serie : combien de frôlements d'affilée
const SONS = {
  pret(t) { // la jauge est pleine : deux notes claires
    melodie(t, [988, 1319], .07, { type: 'sine', volume: .2, duree: .28 });
    melodie(t, [1976, 2637], .07, { type: 'sine', volume: .05, duree: .2 });
  },
  petit(t) {
    note(t, 190, 420, { volume: .38, duree: .13 });
    bruit(t, 'bandpass', 700, 1800, { volume: .1, duree: .12 });
  },
  turbo(t) { // coup de basse, souffle qui monte, puis la note qui s'envole
    note(t, 165, 38, { type: 'sine', volume: .75, duree: .42 });
    bruit(t, 'bandpass', 350, 5200, { volume: .5, duree: .5, q: 1.2, attaque: .03 });
    bruit(t, 'highpass', 2500, 5000, { volume: .16, duree: .09 });
    note(t, 330, 1320, { volume: .13, duree: .36 });
  },
  nitro(t) { // plus grave, plus sale et plus long
    note(t, 210, 30, { type: 'sine', volume: .9, duree: .6 });
    note(t, 95, 48, { type: 'sawtooth', volume: .22, duree: .45 });
    bruit(t, 'bandpass', 250, 7000, { volume: .65, duree: .65, q: 1, attaque: .05 });
    for (const retard of [.05, .11, .19]) bruit(t, 'highpass', 1800, 4000, { volume: .2, duree: .05, retard });
    note(t, 220, 1760, { volume: .13, duree: .5 });
  },
  fin(t) { // la pression s'échappe
    bruit(t, 'highpass', 4800, 1600, { volume: .24, duree: .28 });
    note(t, 700, 240, { type: 'sine', volume: .06, duree: .2 });
  },
  frolement(t, { serie = 0 }) { // chaque frôlement d'affilée monte d'une note
    const gamme = [659, 784, 880, 988, 1175, 1319, 1568, 1760];
    bruit(t, 'bandpass', 900, 3800, { volume: .5, duree: .2, q: 1.5, attaque: .03 });
    note(t, gamme[serie], gamme[serie] * 1.01, { juste: true, type: 'sine', volume: .42, duree: .3 });
    note(t, gamme[serie] * 2, gamme[serie] * 2, { juste: true, type: 'sine', volume: .12, duree: .22, retard: .04 });
  },
  atterrissage(t, { force = .5 }) {
    note(t, 120, 40, { type: 'sine', volume: .25 + force * .5, duree: .18 + force * .12 });
    bruit(t, 'lowpass', 900, 160, { volume: .15 + force * .4, duree: .16 + force * .1 });
  },
  choc(t, { force = .5 }) { // un coup sourd, et de la tôle
    note(t, 105, 32, { type: 'sine', volume: .3 + force * .6, duree: .28 });
    bruit(t, 'lowpass', 2600, 180, { volume: .25 + force * .6, duree: .22 });
    for (const frequence of [431, 677, 1093]) note(t, frequence, frequence * .93, { type: 'square', volume: .015 + force * .035, duree: .09 + force * .1 });
  },
  geyser(t) {
    bruit(t, 'bandpass', 260, 2600, { volume: .8, duree: .8, q: .8, attaque: .02 });
    note(t, 110, 420, { type: 'sine', volume: .35, duree: .5 });
  },
  portail(t) {
    melodie(t, [523, 784, 1047, 1568, 2093], .045, { type: 'sine', volume: .16, duree: .35 });
    bruit(t, 'bandpass', 5000, 400, { volume: .3, duree: .45, q: 3 });
  },
  accelerateur(t) {
    note(t, 220, 1760, { type: 'sawtooth', volume: .17, duree: .22 });
    note(t, 140, 45, { type: 'sine', volume: .7, duree: .25 });
    melodie(t, [1175, 1760], .05, { type: 'square', volume: .035, duree: .1 });
  },
  arrivee(t) { melodie(t, [523, 659, 784, 1047], .1, { volume: .24, duree: .4 }); },
  record(t) {
    melodie(t, [523, 659, 784, 1047, 1319], .09, { volume: .24, duree: .4 });
    for (const frequence of [523, 784, 1047, 1319, 1568]) note(t, frequence, frequence, { juste: true, volume: .13, duree: 1.1, retard: .5 });
  },
};

export function jouerSon(nom, reglages = {}, table = audio) {
  if (table) SONS[nom](table, reglages);
}
export const NOMS_DES_SONS = Object.keys(SONS);
