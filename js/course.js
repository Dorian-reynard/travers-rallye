// Une course : assemble le circuit, la voiture et les effets, et gère le chrono.
import { creerFantome, creerEnregistreur } from './voiture/fantome.js';
import { creerAnimation } from './voiture/animation.js';
import { creerScene, creerSoleil, creerCameraPoursuite, lireAmbiance } from './ambiance.js';
import { creerParticules, creerTracesPneus, creerFlou, COULEURS_TURBO } from './effets.js';
import { creerEtatDepart, avancerVoiture, TURBO } from './physique.js';
import { sonsDeConduite, sonDeChoc, sonDeTurbo } from './sons.js';
import { lireRecord, enregistrerRecord, formaterTemps } from './records.js';
import { publierSiMieux } from './compte.js';
import { envoyerFantome } from './rival.js';
import { rendu, ajusterTaille } from './rendu.js';
import { commandes } from './commandes.js';
import { creerMiniCarte } from './interface/minicarte.js';
import { mesurerEcart, formaterEcart } from './ecart.js';

const GLISSE_VISIBLE = 60; // vitesse latérale à partir de laquelle les pneus marquent
const ENTRE_ECARTS = .5;   // secondes entre deux mesures de l'écart avec le fantôme : plus souvent, il serait illisible
const AIDE = matchMedia('(pointer: coarse)').matches
  ? 'Tourne près des bords : dérapage\nJauge pleine : Turbo !'
  : 'ZQSD ou WASD : conduire. Espace : turbo. R : recommencer\nTourne près des bords pour déraper et remplir la jauge';
let aideVue = false; // l'aide ne s'affiche qu'à la première course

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
  const flou = creerFlou(rendu);
  const miniCarte = creerMiniCarte(trace);

  // --- L'état de la partie ---
  const etat = creerEtatDepart(trace, relief);
  const poursuite = creerCameraPoursuite(etat.angle);
  const enregistreur = creerEnregistreur();
  let temps = 0, partie = false, arrivee = false;
  let record = ancienRecord?.temps;
  let publication = null; // promesse : la réponse du serveur au temps envoyé
  let message = AIDE, dureeMessage = aideVue ? 0 : 5;
  aideVue = true;
  affichage.rival.textContent = rival ? `${rival.pseudo} ${formaterTemps(rival.temps, 3)}` : '';
  let etaitPleine = true, poussait = false;
  let prochaineMesure = ENTRE_ECARTS;
  montrerEcart(null);

  // Vert en avance sur le fantôme, rouge en retard ; rien si on ne peut pas comparer
  function montrerEcart(ecart) {
    affichage.ecart.textContent = ecart === null ? '' : formaterEcart(ecart);
    affichage.ecart.className = ecart > 0 ? 'retard' : 'avance';
  }

  function simuler(dt) {
    const resultat = avancerVoiture(etat, voiture, commandes, monde, arrivee, dt);
    if (resultat.vitesse > 1 && !arrivee) partie = true; // le chrono démarre dès que la voiture bouge
    resultat.choc.forEach(sonDeChoc);
    const pleine = etat.jauge >= 1, pousse = etat.turbo > 0;
    if (pleine && !etaitPleine) sonDeTurbo('pret');
    if (resultat.saut) sonDeTurbo(resultat.saut);
    if (resultat.frolement) sonDeTurbo('frolement');
    if (pousse && !poussait) sonDeTurbo('poussee');
    etaitPleine = pleine;
    poussait = pousse;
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
    sonsDeConduite({ vitesse: resultat.vitesse, glisse, horsPiste: resultat.horsPiste, enLair: etat.enLair });
    ajouterEffets(resultat, glisse, dt);
    animation.animer(etat, resultat, commandes, relief, dt);
  }

  function terminer() {
    arrivee = true;
    if (adversaire) montrerEcart(temps - adversaire.temps);
    const nouveauRecord = !record || temps < record;
    if (nouveauRecord) {
      record = temps;
      enregistrerRecord(circuit, voiture, temps, enregistreur.images, runes);
    }
    publication = publierSiMieux(circuit, voiture, runes, temps);
    publication.then(reponse => reponse?.ameliore && envoyerFantome(circuit, temps, enregistreur.images))
      .catch(() => {}); // l'écran des résultats montre l'erreur éventuelle
    message = `${nouveauRecord ? 'Nouveau record !' : 'Arrivée !'} ${formaterTemps(temps)}`;
    dureeMessage = Infinity;
  }

  function ajouterEffets({ cos, sin, vitesse, horsPiste, impact, saut, frolement, derape }, glisse, dt) {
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
      for (const cote of [-9, 9]) if (Math.random() < dt * 40) particules.etinceler(...roue(17, cote), poussait ? 2 : 1);
    }
    if (frolement) for (let i = 0; i < 10; i++) particules.etinceler(etat.x, etat.y + 6, etat.z, 1);
    // Nuage au décollage et à l'atterrissage, d'autant plus gros que la chute est rapide
    const nuage = saut === 'grand' ? 10 : Math.min(24, Math.round(impact / 10));
    if (nuage > 5) for (let i = 0; i < nuage; i++) particules.emettre(...roue(Math.random() * 40 - 20, Math.random() * 40 - 20), horsPiste);
    poursuite.secouer(impact);
    if (glisse > GLISSE_VISIBLE) {
      for (const cote of [-9, 9]) tracesPneus.marquer(...roue(12, cote), etat.angle);
    }
  }

  function dessiner(dt) {
    ajusterTaille(poursuite.camera);
    modeles.joueur.position.set(etat.x, etat.y, etat.z);
    modeles.joueur.rotation.y = -etat.angle;
    poursuite.suivre(etat, monde, dt, poussait);
    soleil.suivre(etat);
    fantome.afficher(partie, temps);
    miniCarte.afficher(modeles);
    particules.animer(dt);
    flou.dessiner(scene, poursuite.camera, Math.hypot(etat.vx, etat.vz) + (poussait ? 250 : 0));

    affichage.chrono.textContent = temps.toFixed(2) + ' s';
    affichage.record.textContent = 'Record ' + formaterTemps(record);
    affichage.message.textContent = dureeMessage > 0 ? message : '';

    // Jauge : bleue en se remplissant, orange une fois pleine, puis elle se vide pendant la poussée
    const rempli = etat.turbo > 0 ? etat.turbo / (TURBO.duree * voiture.dureeTurbo) : etat.jauge, pret = etat.turbo > 0 || etat.jauge >= 1;
    affichage.turbo.classList.toggle('pleine', etat.jauge >= 1);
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
    avancer(dt) {
      simuler(dt);
      dureeMessage -= dt;
      dessiner(dt);
    },
    // La mémoire de la carte graphique doit être rendue à la main.
    // Le circuit et les voitures sont gardés : ils resservent pour la course suivante.
    liberer() {
      scene.remove(monde.groupe, modeles.joueur, modeles.fantome);
      scene.traverse(objet => objet.geometry?.dispose());
      scene.background.dispose();
      flou.liberer();
      soleil.liberer();
    },
  };
}
