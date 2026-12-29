// Sons fabriqués en direct par le navigateur, sans aucun fichier audio.
// Un navigateur n'autorise le son qu'après une première action du joueur.

let audio = null;

export function demarrerSons() {
  if (audio) { audio.contexte.resume(); return; }
  const Contexte = window.AudioContext || window.webkitAudioContext;
  if (!Contexte) return;
  const c = new Contexte();
  const creerVolume = () => {
    const volume = c.createGain();
    volume.gain.value = 0;
    volume.connect(c.destination);
    return volume;
  };

  // Moteur : une onde en dents de scie adoucie par un filtre
  const moteur = c.createOscillator(), filtre = c.createBiquadFilter(), volumeMoteur = creerVolume();
  moteur.type = 'sawtooth';
  filtre.frequency.value = 700;
  moteur.connect(filtre);
  filtre.connect(volumeMoteur);
  moteur.start();

  // Pneus, terre et chocs : un même souffle, filtré différemment
  const souffle = c.createBuffer(1, c.sampleRate, c.sampleRate), donnees = souffle.getChannelData(0);
  for (let i = 0; i < donnees.length; i++) donnees[i] = Math.random() * 2 - 1;
  const creerSouffle = (type, frequence) => {
    const source = c.createBufferSource(), filtreSouffle = c.createBiquadFilter(), volume = creerVolume();
    source.buffer = souffle;
    source.loop = true;
    filtreSouffle.type = type;
    filtreSouffle.frequency.value = frequence;
    source.connect(filtreSouffle);
    filtreSouffle.connect(volume);
    source.start();
    return volume;
  };

  audio = {
    contexte: c, moteur, volumeMoteur,
    crissement: creerSouffle('bandpass', 1800),
    gravier: creerSouffle('lowpass', 400),
    choc: creerSouffle('lowpass', 180),
  };
}

export function sonsDeConduite({ vitesse, glisse, horsPiste, enLair }) {
  if (!audio) return;
  const t = audio.contexte.currentTime;
  const regler = (parametre, valeur) => parametre.setTargetAtTime(valeur, t, .05);
  const regime = vitesse < 1 ? 0 : (vitesse % 260) / 260; // retombe à chaque « changement de vitesse »
  regler(audio.moteur.frequency, 45 + vitesse * .07 + regime * 70);
  regler(audio.volumeMoteur.gain, .07);
  regler(audio.crissement.gain, !horsPiste && !enLair && glisse > 60 ? Math.min(.12, glisse / 2500) : 0);
  regler(audio.gravier.gain, horsPiste && !enLair && vitesse > 30 ? .3 : 0);
}

export function sonDeChoc(force) {
  if (!audio || force < 40) return;
  const volume = audio.choc.gain, t = audio.contexte.currentTime;
  volume.cancelScheduledValues(t);
  volume.setValueAtTime(Math.min(.8, force / 600), t);
  volume.setTargetAtTime(0, t + .02, .07);
}

// Saut et turbo, une note par moment : [fréquence de départ, d'arrivée, durée]
const NOTES = {
  pret: [870, 870, .1], petit: [260, 420, .1], grand: [300, 870, .18], poussee: [430, 1300, .35], frolement: [1200, 1700, .07],
};

export function sonDeTurbo(moment) {
  if (!audio) return;
  const { contexte: c } = audio, t = c.currentTime;
  const [debut, fin, duree] = NOTES[moment];
  const note = c.createOscillator(), volume = c.createGain();
  note.type = 'triangle';
  note.frequency.setValueAtTime(debut, t);
  note.frequency.exponentialRampToValueAtTime(fin, t + duree);
  volume.gain.setValueAtTime(.12, t);
  volume.gain.exponentialRampToValueAtTime(.001, t + duree);
  note.connect(volume);
  volume.connect(c.destination);
  note.start(t);
  note.stop(t + duree);
}

export function couperSons() {
  if (!audio) return;
  for (const volume of [audio.volumeMoteur, audio.crissement, audio.gravier]) {
    volume.gain.setTargetAtTime(0, audio.contexte.currentTime, .03);
  }
}
