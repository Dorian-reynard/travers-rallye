// La rediffusion : la caméra suit une voiture qui refait un parcours enregistré, en boucle.
import { creerScene, creerSoleil, creerCameraPoursuite } from './ambiance.js';
import { creerAnimation } from './voiture/animation.js';
import { imageA, parPortail, IMAGES_PAR_SECONDE } from './voiture/fantome.js';
import { creerFlou } from './effets.js';
import { formaterTemps } from './records.js';
import { rendu, ajusterTaille } from './rendu.js';

const PAUSE = 1.5;        // secondes à l'arrivée, avant de recommencer
const EN_L_AIR = 6;       // hauteur au-dessus du sol à partir de laquelle la voiture vole
const BRAQUAGE = .4;      // roues tournées selon la vitesse de rotation de la voiture

// chrono : l'élément de la page où écrire le temps
export function creerRediffusion(monde, voiture, { parcours, temps: tempsFinal }, chrono) {
  const { relief, circuit } = monde;
  const scene = creerScene(circuit), soleil = creerSoleil(scene, circuit), flou = creerFlou(rendu);
  scene.add(monde.groupe, voiture);
  const animation = creerAnimation(voiture);
  const fin = (parcours.length - 1) / IMAGES_PAR_SECONDE;
  let temps, precedente, camera;

  function recommencer() {
    temps = 0;
    precedente = imageA(parcours, 0);
    camera = creerCameraPoursuite(precedente[3]);
  }
  recommencer();

  return {
    avancer(dt) {
      temps += dt;
      if (temps > tempsFinal + PAUSE) recommencer();
      const image = imageA(parcours, Math.min(temps, fin)), [x, z, y, angle] = image;
      const cos = Math.cos(angle), sin = Math.sin(angle), pas = Math.max(dt, 1e-3);
      if (parPortail(precedente, image)) {
        camera.tourner(angle - precedente[3]);
        precedente = image;
      }
      const [vx, vz, vy, rotation] = image.map((valeur, i) => (valeur - precedente[i]) / pas);
      precedente = image;
      const vitesse = Math.hypot(vx, vz), etat = { x, y, z, angle, vx, vz, vy, enLair: y > relief.sol(x, z) + EN_L_AIR };

      ajusterTaille(camera.camera);
      voiture.position.set(x, y, z);
      voiture.rotation.y = -angle;
      animation.animer(etat, {
        cos, sin, vitesse, rotation, avant: vx * cos + vz * sin,
        volant: Math.max(-1, Math.min(1, rotation * BRAQUAGE)),
      }, {}, relief, dt);
      camera.suivre(etat, monde, dt, false);
      soleil.suivre(etat);
      monde.animer(temps, etat);
      flou.dessiner(scene, camera.camera, vitesse);
      chrono.textContent = formaterTemps(Math.min(temps, tempsFinal));
    },
    liberer() {
      scene.remove(monde.groupe, voiture); // gardés : ils resservent
      scene.traverse(objet => objet.geometry?.dispose());
      scene.background.dispose();
      flou.liberer();
      soleil.liberer();
    },
  };
}
