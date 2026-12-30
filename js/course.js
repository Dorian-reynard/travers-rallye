// Une course : assemble le circuit, la voiture et les effets, et gère le chrono.
import { creerFantome, creerEnregistreur } from './voiture/fantome.js';
import { creerAnimation } from './voiture/animation.js';
import { creerFlammes, styleTurbo } from './voiture/flammes.js';
import { creerScene, creerSoleil, creerCameraPoursuite, lireAmbiance } from './ambiance.js';
import { creerParticules, creerOndes, creerTrainee, creerTracesPneus, creerFlou, COULEURS_TURBO, CALME } from './effets.js';
import { creerEtatDepart, avancerVoiture, TURBO } from './physique.js';
import { sonsDeConduite, jouerSon } from './sons.js';
import { COULEURS_PORTAILS } from './circuit/mecanismes3d.js';
import { lireRecord, enregistrerRecord, formaterTemps } from './records.js';
import { publierSiMieux } from './compte.js';
import { envoyerFantome } from './rival.js';
import { rendu, ajusterTaille } from './rendu.js';
import { commandes } from './commandes.js';
import { creerMiniCarte } from './interface/minicarte.js';
import { mesurerEcart, formaterEcart } from './ecart.js';

// La physique avance toujours par pas de 1/60 s, quel que soit l'écran : les mêmes touches donnent la même course partout.
// L'image, elle, montre la voiture entre deux pas. Les IA s'entraînent avec le même pas (ia/cerveau.js).
const PAS = 1 / 60;
const PRESQUE = 1e-6;      // un pas complet à un arrondi près
const LISSEES = ['x', 'y', 'z', 'angle', 'vx', 'vy', 'vz', 'temps']; // ce qui se dessine entre deux pas

const GLISSE_VISIBLE = 60; // vitesse latérale à partir de laquelle les pneus marquent
const DUREE_SERIE = 2.5;   // secondes pour enchaîner deux frôlements : le son monte à chaque fois
const ENTRE_ECARTS = .5;   // secondes entre deux mesures de l'écart avec le fantôme : plus souvent, il serait illisible
const AIDE = matchMedia('(pointer: coarse)').matches
  ? 'Tourne près des bords : dérapage\nJauge pleine : Turbo !'
  : 'ZQSD ou WASD : conduire. Espace : turbo. R : recommencer\nTourne près des bords pour déraper et remplir la jauge';
let aideVue = false; // l'aide ne s'affiche qu'à la première course
const conseilsVus = new Set(); // circuits dont la règle particulière a déjà été expliquée

const affichage = {
  chrono: document.getElementById('chrono'),
  record: document.getElementById('record'),
  rival: document.getElementById('rival'),
  ecart: document.getElementById('ecart'),
  message: document.getElementById('message'),
  turbo: document.getElementById('turbo'),
};

// monde : circuit chargé (circuit/monde.js) ; modeles : la voiture du joueur et celle du fantôme
// rival : le joueur juste devant (rival.js), ou null pour courir contre son propre record
export function creerCourse(monde, voiture, modeles, runes, rival) {
  const { circuit, trace, relief } = monde;
  const scene = creerScene(circuit);
  const soleil = creerSoleil(scene, circuit);
  scene.add(monde.groupe, modeles.joueur, modeles.fantome);
  const animation = creerAnimation(modeles.joueur);
  const ancienRecord = lireRecord(circuit);
  const adversaire = rival ?? ancienRecord;
  const fantome = creerFantome(modeles.fantome, adversaire?.parcours);
  const tracesPneus = creerTracesPneus(scene);
  const particules = creerParticules(scene, lireAmbiance(circuit));
  const ondes = creerOndes(scene);
  const style = styleTurbo(runes), [couleurTurbo, couleurVive] = style.couleurs;
  const flammes = creerFlammes(modeles.joueur, style), trainees = [-9, 9].map(cote => ({ cote, ruban: creerTrainee(scene, couleurTurbo) }));
  const flou = creerFlou(rendu);
  const miniCarte = creerMiniCarte(trace, monde.mecanismes);

  // --- L'état de la partie ---
  const etat = creerEtatDepart(trace, relief, voiture);
  const poursuite = creerCameraPoursuite(etat.angle);
  const enregistreur = creerEnregistreur();
  let temps = 0, partie = false, arrivee = false;
  let record = ancienRecord?.temps;
  let publication = null; // promesse : la réponse du serveur au temps envoyé
  const conseil = circuit.conseil && !conseilsVus.has(circuit.id);
  let message = conseil ? circuit.conseil : AIDE, dureeMessage = conseil || !aideVue ? 5 : 0;
  aideVue = true;
  conseilsVus.add(circuit.id);
  affichage.rival.textContent = rival ? `${rival.pseudo} ${formaterTemps(rival.temps, 3)}` : '';
  let etaitPleine = true, poussait = false;
  let elan = 0, eclair = 0, teinteEclair = '#ffffff'; // elan : force des effets du turbo ; eclair : de 1 à 0 après un évènement
  let serie = 0, depuisFrolement = Infinity, virage = 0;
  let prochaineMesure = ENTRE_ECARTS;
  let reste = 0;                                // temps réel pas encore simulé, toujours plus court qu'un pas
  let avant = { ...etat, chrono: 0, allure: 0 }; // la voiture au pas précédent
  let dernier = null, sautVu = null;            // résultat du dernier pas ; saut que l'animation n'a pas encore montré
  montrerEcart(null);

  // Vert en avance sur le fantôme, rouge en retard ; rien si on ne peut pas comparer
  function montrerEcart(ecart) {
    affichage.ecart.textContent = ecart === null ? '' : formaterEcart(ecart);
    affichage.ecart.className = ecart > 0 ? 'retard' : 'avance';
  }

  // Avance d'un pas de physique
  function simuler(dt) {
    avant = { ...etat, chrono: temps, allure: dernier?.avant ?? 0 };
    const resultat = dernier = avancerVoiture(etat, voiture, commandes, monde, arrivee, dt);
    sautVu = resultat.saut || sautVu;
    if (resultat.evenement?.type === 'portail') Object.assign(avant, etat); // on ne glisse pas d'un portail à l'autre
    if (resultat.vitesse > 1 && !arrivee) partie = true; // le chrono démarre dès que la voiture bouge
    reagir(resultat, dt);
    if (partie && !arrivee) {
      temps += dt;
      if (resultat.route.i >= trace.nb - 5 && resultat.route.distance < 120) terminer();
      else enregistreur.noter(etat, temps);
      if (!arrivee && adversaire?.parcours && temps >= prochaineMesure) {
        prochaineMesure += ENTRE_ECARTS;
        montrerEcart(mesurerEcart(adversaire.parcours, etat, temps));
      }
    }
    const glisse = Math.abs(resultat.laterale);
    sonsDeConduite({ vitesse: resultat.vitesse, glisse, horsPiste: resultat.horsPiste, enLair: etat.enLair, gaz: commandes.gaz, turbo: poussait });
    virage = Math.max(-.07, Math.min(.07, resultat.laterale / 4500 + resultat.rotation * .012));
    ajouterEffets(resultat, glisse, dt);
  }

  // Les moments forts : un son, et des effets qui partent d'un coup
  function reagir({ choc, saut, frolement, evenement, impact, vitesse, cos, sin }, dt) {
    const { x, y, z } = etat, arriere = [-cos * 160, -sin * 160];
    const illuminer = (couleur, force = 1) => { teinteEclair = couleur; eclair = Math.max(eclair, force); };

    if (saut === 'grand') {
      jouerSon(style.son);
      poursuite.elancer();
      illuminer(couleurTurbo);
      ondes.lancer(x, y + 12, z, couleurVive, 55, etat.angle);
      ondes.lancer(x, y + 12, z, couleurTurbo, 34, etat.angle, .6);
      particules.etinceler(x - cos * 24, y + 5, z - sin * 24, couleurVive, 26, 190, arriere);
      secouerJauge(1.3);
    } else if (saut) jouerSon('petit');

    const force = Math.max(0, ...choc);
    if (force > 40) jouerSon('choc', { force: Math.min(1, force / 600) });
    if (force > 120) {
      poursuite.secouer(110 + force / 3);
      particules.etinceler(x + cos * 18, y + 6, z + sin * 18, '#ffe2a0', Math.min(24, force / 18), 240);
      for (let i = 0; i < 6; i++) particules.emettre(x + cos * 18, y + 4, z + sin * 18, true);
    }
    if (impact > 60) jouerSon('atterrissage', { force: Math.min(1, (impact - 60) / 260) });
    if (impact > 170) ondes.lancer(x, relief.sol(x, z) + 4, z, lireAmbiance(circuit).poussiere, 30 + impact / 6);

    depuisFrolement += dt;
    if (frolement) {
      serie = depuisFrolement < DUREE_SERIE ? Math.min(7, serie + 1) : 0;
      depuisFrolement = 0;
      jouerSon('frolement', { serie });
      illuminer('#ffffff', .35);
      particules.etinceler(x, y + 6, z, COULEURS_TURBO[0], 14, 170, [cos * vitesse * .5, sin * vitesse * .5]);
      secouerJauge(1.15);
    }

    const pleine = etat.jauge >= 1, pousse = etat.turbo > 0;
    if (pleine && !etaitPleine) {
      jouerSon('pret');
      ondes.lancer(x, y + 5, z, COULEURS_TURBO[1], 26);
      secouerJauge(1.25);
    }
    if (!pousse && poussait) {
      jouerSon('fin');
      particules.etinceler(x - cos * 26, y + 5, z - sin * 26, couleurVive, 8, 90, arriere);
    }
    etaitPleine = pleine;
    poussait = pousse;

    if (evenement) {
      const portail = evenement.type === 'portail' ? monde.mecanismes.portails.findIndex(p => p.sortie[0] === x && p.sortie[1] === z) : -1;
      const couleur = { geyser: '#aef4ff', accelerateur: '#3fe8ff', portail: COULEURS_PORTAILS[Math.max(0, portail)] }[evenement.type];
      jouerSon(evenement.type);
      if (evenement.type === 'portail') poursuite.tourner(evenement.tour); else poursuite.elancer();
      illuminer(couleur);
      ondes.lancer(x, y + 12, z, couleur, 60, evenement.type === 'geyser' ? null : etat.angle, .5);
      particules.etinceler(x, y + 8, z, couleur, 34, 260);
    }
  }

  // La jauge saute quand on gagne ou dépense quelque chose
  function secouerJauge(taille) {
    if (!CALME) affichage.turbo.animate([{ transform: `scale(${taille})`, filter: 'brightness(1.8)' }, { transform: 'none', filter: 'none' }], { duration: 260, easing: 'ease-out' });
  }

  function terminer() {
    arrivee = true;
    particules.confettis(etat.x + Math.cos(etat.angle) * 130, etat.y, etat.z + Math.sin(etat.angle) * 130);
    if (adversaire) montrerEcart(temps - adversaire.temps);
    const nouveauRecord = !record || temps < record;
    if (nouveauRecord) {
      record = temps;
      enregistrerRecord(circuit, voiture, temps, enregistreur.images, runes);
    }
    jouerSon(nouveauRecord ? 'record' : 'arrivee');
    publication = publierSiMieux(circuit, voiture, runes, temps);
    publication.then(reponse => reponse?.ameliore && envoyerFantome(circuit, temps, enregistreur.images))
      .catch(() => {}); // l'écran des résultats montre l'erreur éventuelle
    message = `${nouveauRecord ? 'Nouveau record !' : 'Arrivée !'} ${formaterTemps(temps)}`;
    dureeMessage = Infinity;
  }

  function ajouterEffets({ cos, sin, vitesse, horsPiste, impact, saut, derape }, glisse, dt) {
    // Position au sol d'une roue, « recul » derrière le centre et « cote » sur le côté
    const roue = (recul, cote) => {
      const x = etat.x - cos * recul - sin * cote, z = etat.z - sin * recul + cos * cote;
      return [x, relief.sol(x, z), z];
    };
    if (!etat.enLair && vitesse > (horsPiste ? 30 : 150)) {
      const parSeconde = horsPiste ? 45 : glisse > GLISSE_VISIBLE ? 35 : 14;
      for (const cote of [-9, 9]) {
        if (Math.random() < dt * parSeconde) particules.emettre(...roue(14, cote), horsPiste);
      }
    }
    // Étincelles : orange pendant la poussée, bleues quand un dérapage remplit la jauge
    const remplit = derape && glisse > GLISSE_VISIBLE && etat.jauge < 1;
    if ((poussait || remplit) && !etat.enLair) {
      for (const cote of [-9, 9]) if (Math.random() < dt * 55) particules.etinceler(...roue(17, cote), poussait ? couleurVive : COULEURS_TURBO[0], 1, 140, [-cos * 90, -sin * 90]);
    }
    // Nuage au décollage et à l'atterrissage, d'autant plus gros que la chute est rapide
    const nuage = saut === 'grand' ? 10 : Math.min(24, Math.round(impact / 10));
    if (nuage > 5) for (let i = 0; i < nuage; i++) particules.emettre(...roue(Math.random() * 40 - 20, Math.random() * 40 - 20), horsPiste);
    poursuite.secouer(impact);
    if (glisse > GLISSE_VISIBLE) {
      for (const cote of [-9, 9]) tracesPneus.marquer(...roue(12, cote), etat.angle);
    }
  }

  // Dessine la voiture là où elle est vraiment à cet instant, entre les deux derniers pas
  function dessiner(dt) {
    const part = Math.min(1, reste / PAS), entre = (a, b) => a + (b - a) * part;
    const vue = { ...etat }, chrono = entre(avant.chrono, temps);
    for (const nom of LISSEES) vue[nom] = entre(avant[nom], etat[nom]);
    const cos = Math.cos(vue.angle), sin = Math.sin(vue.angle);

    ajusterTaille(poursuite.camera);
    modeles.joueur.position.set(vue.x, vue.y, vue.z);
    modeles.joueur.rotation.y = -vue.angle;
    animation.animer(vue, { ...dernier, cos, sin, avant: entre(avant.allure, dernier.avant), saut: sautVu }, commandes, relief, dt);
    sautVu = null;
    elan += ((poussait ? 1 : 0) - elan) * Math.min(1, dt * (poussait ? 14 : 5));
    eclair *= Math.exp(-9 * dt);
    poursuite.suivre(vue, monde, dt, poussait, virage);
    flammes.animer(elan * (1 + eclair * .5));
    for (const { cote, ruban } of trainees) {
      ruban.avancer(poussait ? [vue.x - cos * 18 - sin * cote, vue.y + 6, vue.z - sin * 18 + cos * cote] : null, dt);
    }
    soleil.suivre(vue);
    fantome.afficher(partie, chrono);
    monde.animer(vue.temps, vue);
    miniCarte.afficher(modeles);
    particules.animer(dt);
    ondes.animer(dt);
    const vitesse = Math.hypot(vue.vx, vue.vz);
    // Très vite, quelques traits de vitesse apparaissent même sans turbo
    flou.dessiner(scene, poursuite.camera, vitesse + 250 * elan, {
      elan: Math.max(elan, Math.min(.45, (vitesse - 480) / 700)), eclair, teinte: eclair > .05 ? teinteEclair : couleurTurbo,
    });

    affichage.chrono.textContent = (arrivee ? temps : chrono).toFixed(2) + ' s';
    affichage.record.textContent = 'Record ' + formaterTemps(record);
    affichage.message.textContent = dureeMessage > 0 ? message : '';

    // Jauge : bleue en se remplissant, orange une fois pleine, puis elle se vide pendant la poussée
    const rempli = etat.turbo > 0 ? etat.turbo / (TURBO.duree * voiture.dureeTurbo) : etat.jauge / voiture.jaugeMax, pret = etat.turbo > 0 || etat.jauge >= 1;
    affichage.turbo.classList.toggle('pleine', etat.jauge >= 1);
    affichage.turbo.classList.toggle('double', voiture.jaugeMax > 1); // un trait sépare les deux turbos
    affichage.turbo.firstElementChild.style.width = `${rempli * 100}%`;
    affichage.turbo.firstElementChild.style.background = COULEURS_TURBO[pret ? 1 : 0];
  }

  return {
    rival,
    runes, etat, monde, // utiles pour tester depuis la console
    get temps() { return temps; },
    get ancienTemps() { return ancienRecord?.temps; },
    get publication() { return publication; },
    get arrivee() { return arrivee; },
    // dt : temps écoulé depuis la dernière image. Il contient zéro, un ou plusieurs pas de physique
    avancer(dt) {
      if (!dernier) simuler(0);
      reste += dt;
      while (reste >= PAS - PRESQUE) {
        simuler(PAS);
        reste = Math.max(0, reste - PAS);
      }
      dureeMessage -= dt;
      dessiner(dt);
    },
    // La mémoire de la carte graphique doit être rendue à la main.
    // Le circuit et les voitures sont gardés : ils resservent pour la course suivante.
    liberer() {
      scene.remove(monde.groupe, modeles.joueur, modeles.fantome);
      scene.traverse(objet => {
        objet.geometry?.dispose();
        if (objet.isInstancedMesh) objet.dispose();
      });
      flammes.liberer();
      scene.background.dispose();
      flou.liberer();
      soleil.liberer();
    },
  };
}
