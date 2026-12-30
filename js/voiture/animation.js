// Anime les pièces du modèle : roues, direction, volant, suspension et feux stop.
// Les pièces sont retrouvées par leur nom, donné dans Blender (voir blender/voitures.py).

const BRAQUAGE_MAX = .5;      // radians
const DEBATTEMENT = .13;      // course des roues, en mètres
const DUREE_MAX = .033;        // au-delà, les ressorts s'emballeraient
const borner = (v, max) => Math.max(-max, Math.min(max, v));

// Rapproche une valeur de sa cible, à la même vitesse quel que soit le nombre d'images par seconde
const approcher = (valeur, cible, rapidite, dt) => valeur + (cible - valeur) * (1 - Math.exp(-rapidite * dt));

// Ressort amorti : la caisse dépasse un peu sa cible puis se stabilise
function creerRessort(raideur = 130, amorti = 13) {
  return {
    valeur: 0, vitesse: 0,
    avancer(cible, dt) {
      this.vitesse += ((cible - this.valeur) * raideur - this.vitesse * amorti) * dt;
      this.valeur += this.vitesse * dt;
      return this.valeur;
    },
  };
}

export function creerAnimation(modele) {
  const caisse = modele.getObjectByName('Caisse'), volant = modele.getObjectByName('Volant'); // volant facultatif
  const hauteurCaisse = caisse.position.y;
  const rayon = modele.getObjectByName('Voiture').userData.rayon_roue;
  const roues = [['Direction_AVG', 'Roue_AVG'], ['Direction_AVD', 'Roue_AVD'], ['Essieu_ARG', 'Roue_ARG'], ['Essieu_ARD', 'Roue_ARD']]
    .map(([nomSupport, nomRoue]) => {
      const support = modele.getObjectByName(nomSupport), roue = modele.getObjectByName(nomRoue);
      return {
        support, roue, avant: nomSupport.startsWith('Direction'),
        sens: roue.parent === support ? -1 : 1, // les roues droites sont montées retournées
        x: support.position.x, y: support.position.y, z: support.position.z, angle: 0,
      };
    });
  const feuxStop = [];
  modele.traverse(objet => { if (objet.material?.name === 'Feu_stop') feuxStop.push(objet.material); });

  const tangage = creerRessort(), roulis = creerRessort(), pompage = creerRessort(160, 12);
  const etirement = creerRessort(210, 11); // turbo : la caisse s'allonge d'un coup, puis reprend sa forme
  let temps = 0;
  let braquage = 0, vitesseAvant = 0, etaitEnLair = false, chute = 0;

  function appliquer() {
    for (const r of roues) {
      r.roue.rotation.z = r.sens * r.angle;
      if (r.avant) r.support.rotation.y = -braquage;
    }
    if (volant) volant.rotation.x = braquage * 3;
  }

  return {
    // etat : voiture (physique.js) ; r : résultat de avancerVoiture()
    animer(etat, r, commandes, relief, dt) {
      dt = Math.min(DUREE_MAX, dt || 1e-4);
      const { cos, sin } = r, echelle = modele.scale.x;

      // Roues : rotation, braquage, blocage à l'arrière en dérapage
      braquage = approcher(braquage, r.volant * BRAQUAGE_MAX, 10, dt);
      for (const roue of roues) {
        const patinage = roue.avant || !commandes.gaz ? 0 : etat.turbo > 0 ? 700 : 250;
        const vitesse = r.derape && !roue.avant ? r.avant * .3 : r.avant + patinage;
        roue.angle = (roue.angle + vitesse * dt / (rayon * echelle)) % (Math.PI * 2);
      }

      // Hauteur du sol sous chaque roue : elle donne l'assiette de la voiture
      const sols = roues.map(({ x, z }) => relief.sol(
        etat.x + (cos * x - sin * z) * echelle, etat.z + (sin * x + cos * z) * echelle));
      const [avg, avd, arg, ard] = sols;
      const empattement = (roues[0].x - roues[2].x) * echelle, voie = (roues[1].z - roues[0].z) * echelle;
      const pente = Math.atan2((avg + avd - arg - ard) / 2, empattement);
      const devers = -Math.atan2((avd + ard - avg - arg) / 2, voie);
      const suivi = etat.enLair ? 1.5 : 14;
      // Le nez vise la hauteur du sol 20 unités devant, sans lissage : face à une falaise, la voiture
      // se dresse d'un coup et rentre dedans, comme dans le jeu d'origine.
      const devant = relief.sol(etat.x + cos * 20, etat.z + sin * 20) - etat.y;
      // En l'air au-dessus du sol, le nez suit la trajectoire : il monte, puis redescend.
      modele.rotation.z = etat.enLair && devant < 0 ? Math.atan2(etat.vy, Math.max(200, r.vitesse)) : Math.atan2(devant, 20);
      modele.rotation.x = approcher(modele.rotation.x, etat.enLair ? 0 : borner(devers, .6), suivi, dt);

      // Suspension : chaque roue reste collée au sol
      const milieu = (avg + avd + arg + ard) / 4;
      roues.forEach((roue, i) => {
        const plan = milieu + Math.tan(pente) * (roue.x - (roues[0].x + roues[2].x) / 2) * echelle
          - Math.tan(devers) * roue.z * echelle;
        const cible = etat.enLair ? -DEBATTEMENT : borner((sols[i] - plan) / echelle, DEBATTEMENT);
        roue.support.position.y = approcher(roue.support.position.y, roue.y + cible, 22, dt);
      });

      // Caisse : se cabre à l'accélération, plonge au freinage, penche en virage, s'écrase à l'atterrissage
      const acceleration = borner((r.avant - vitesseAvant) / dt, 700);
      vitesseAvant = r.avant;
      if (etat.enLair) chute = Math.min(chute, etat.vy);
      else if (etaitEnLair) { pompage.vitesse += Math.max(-2.6, chute / 90); chute = 0; }
      etaitEnLair = etat.enLair;
      if (r.saut) pompage.vitesse += r.saut === 'grand' ? 2.2 : 1.2; // la caisse se détend en sautant
      // Allumage du turbo : le nez se lève et la caisse s'étire. Ensuite elle vibre, tant que ça pousse.
      if (r.saut === 'grand') { tangage.vitesse += 1.7; etirement.vitesse += 3.4; }
      temps += dt;
      const pousse = etat.turbo > 0, vibration = pousse ? Math.sin(temps * 95) : 0;
      const allonge = borner(etirement.avancer(pousse ? .05 : 0, dt), .22);
      caisse.rotation.z = tangage.avancer(acceleration * .00011, dt);
      caisse.rotation.x = roulis.avancer(-borner(r.avant * r.rotation * .00006, .11), dt);
      caisse.position.y = hauteurCaisse + borner(pompage.avancer(0, dt), .11) + vibration * .012;
      caisse.scale.set(1 + allonge, 1 + borner(pompage.valeur * 1.6, .25) - allonge * .4, 1 - allonge * .35); // s'écrase et s'étire, comme dans un dessin animé

      const freine = commandes.frein;
      for (const feu of feuxStop) feu.emissive.setRGB(freine ? 1 : .22, freine ? .12 : .02, freine ? .08 : .02);
      appliquer();
    },

    // Mouvement de démonstration au garage
    presenter(temps) {
      braquage = Math.sin(temps * .9) * BRAQUAGE_MAX * .8;
      for (const roue of roues) roue.angle = temps * .8;
      caisse.rotation.x = Math.cos(temps * .9) * -.012;
      appliquer();
    },
  };
}
