// L'atelier 3D où tourne la voiture choisie.
import { rendu, vue, ajusterTaille } from '../rendu.js';
import { creerVoiture } from '../voiture/modele.js';
import { creerAnimation } from '../voiture/animation.js';
import { creerReflets } from '../ambiance.js';

const scene = new THREE.Scene();
scene.background = new THREE.Color('#14141a');
scene.environment = creerReflets();
const camera = new THREE.PerspectiveCamera(42, 1, 1, 1000);
const plateau = new THREE.Group(), voitureExposee = new THREE.Group();
plateau.add(voitureExposee);
scene.add(plateau);

let angle = .6;
let animation = null, temps = 0, demande = 0;
let dernierX = null; // position de la souris pendant qu'on fait tourner la voiture

construireAtelier();

export async function exposerVoiture(voiture, runes) {
  const numero = ++demande;
  const modele = await creerVoiture(voiture, runes);
  if (numero !== demande) return; // le joueur a déjà choisi une autre voiture
  voitureExposee.clear();
  voitureExposee.add(modele);
  animation = creerAnimation(modele);
}

export function dessinerGarage(dt) {
  ajusterTaille(camera);
  camera.fov = vue.clientWidth < vue.clientHeight ? 56 : 34; // plus large sur un téléphone tenu droit
  camera.position.set(0, 52, 128);
  camera.lookAt(0, -9, 0);
  // Sur un grand écran, la fiche ou le menu principal est à gauche : on décale la voiture pour la centrer dans la place qui reste
  const { clientWidth: largeur, clientHeight: hauteur } = vue, fiche = document.querySelector('.garage :is(.fiche, .panneau)');
  const decalage = largeur > 700 && fiche ? fiche.offsetWidth / 2 : 0; // 0 aussi quand la fiche est cachée
  camera.setViewOffset(largeur, hauteur, -decalage, 0, largeur, hauteur);
  if (dernierX === null) angle += dt * .4;
  temps += dt;
  animation?.presenter(temps);
  plateau.rotation.y = angle;
  rendu.render(scene, camera);
}

// Faire tourner la voiture en glissant sur l'écran
export function ecouterRotation(ecran, estAuGarage) {
  ecran.addEventListener('pointerdown', e => {
    if (estAuGarage() && !e.target.closest('button')) dernierX = e.clientX;
  });
  addEventListener('pointermove', e => {
    if (dernierX === null) return;
    angle += (e.clientX - dernierX) * .01;
    dernierX = e.clientX;
  });
  const lacher = () => { dernierX = null; };
  addEventListener('pointerup', lacher);
  addEventListener('pointercancel', lacher);
}

function construireAtelier() {
  const mat = couleur => new THREE.MeshLambertMaterial({ color: couleur });
  const lumineux = couleur => new THREE.MeshBasicMaterial({ color: couleur });
  const poser = (geometrie, matiere, x, y, z, parent = scene) => {
    const objet = new THREE.Mesh(geometrie, matiere);
    objet.position.set(x, y, z);
    objet.castShadow = !matiere.isMeshBasicMaterial;
    objet.receiveShadow = true;
    parent.add(objet);
    return objet;
  };
  const boite = (l, h, p, couleur, x, y, z) => poser(new THREE.BoxGeometry(l, h, p), mat(couleur), x, y, z);

  // Sol et damier
  boite(400, 2, 400, '#3b3d45', 0, -5, 0);
  for (let i = -10; i < 10; i++) for (let j = 0; j < 2; j++) {
    boite(10, .4, 10, (i + j) % 2 ? '#eeeeee' : '#17171b', i * 10 + 5, -3.8, -70 + j * 10);
  }
  // Murs et bandes
  boite(400, 160, 4, '#2b2e3a', 0, 75, -120);
  boite(4, 160, 400, '#252833', -150, 75, 0);
  boite(4, 160, 400, '#252833', 150, 75, 0);
  boite(396, 8, 1, '#d8342c', 0, 30, -117);
  boite(396, 4, 1, '#f4f4f4', 0, 23, -117);
  poser(new THREE.PlaneGeometry(160, 30), new THREE.MeshBasicMaterial({ map: textureEnseigne() }), 0, 62, -117);
  // Servantes à outils
  for (const x of [-95, 95]) {
    boite(46, 34, 22, '#c42b25', x, 13, -100);
    for (let i = 0; i < 4; i++) boite(40, 1.5, 1, '#d9dde3', x, 3 + i * 8, -88.5);
    boite(50, 3, 26, '#9ba1ab', x, 32, -100);
  }
  // Piles de pneus
  const pneu = new THREE.TorusGeometry(10, 4.5, 8, 20);
  for (const [x, z, nombre] of [[-60, -95, 4], [62, -95, 3], [-120, -30, 5], [118, -45, 4]]) {
    for (let i = 0; i < nombre; i++) poser(pneu, mat('#121216'), x, i * 9, z).rotation.x = Math.PI / 2;
  }
  // Néons et plateau tournant
  for (const x of [-70, 0, 70]) poser(new THREE.BoxGeometry(5, 2, 150), lumineux('#eaf4ff'), x, 105, -30);
  poser(new THREE.CylinderGeometry(38, 40, 4, 48), mat('#6b707c'), 0, -2, 0, plateau);
  poser(new THREE.TorusGeometry(39, .8, 6, 64), lumineux('#ffd23f'), 0, .2, 0, plateau).rotation.x = Math.PI / 2;
  // Lumières
  scene.add(new THREE.HemisphereLight(0xcfd8ff, 0x30281f, .65));
  const projecteur = new THREE.SpotLight(0xffffff, 1, 0, .6, .5);
  projecteur.position.set(40, 150, 70);
  projecteur.castShadow = true;
  projecteur.shadow.mapSize.set(1024, 1024);
  scene.add(projecteur);
}

function textureEnseigne() {
  const image = document.createElement('canvas');
  image.width = 1024;
  image.height = 192;
  const dessin = image.getContext('2d');
  dessin.fillStyle = '#15161a';
  dessin.fillRect(0, 0, 1024, 192);
  dessin.fillStyle = '#ffd23f';
  dessin.font = 'italic 900 110px system-ui';
  dessin.textAlign = 'center';
  dessin.fillText('TRAVERS RACING', 512, 135);
  return new THREE.CanvasTexture(image);
}
