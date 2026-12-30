// Les petites images des boutons du garage : les voitures et les pièces des runes,
// photographiées une seule fois à partir de leurs modèles 3D.
import { VOITURES } from '../donnees/voitures.js';
import { RUNES } from '../donnees/runes.js';
import { creerVoiture } from '../voiture/modele.js';

// Sous quel angle montrer chaque rune (en radians) ; ANGLE pour les autres
const ANGLES = { herbe: 2.5, clous: 2.5, route: 2.5, ricochet: 2.5, planeur: .7, nitro: .8 }, ANGLE = -.9;

const images = new Map(); // id de la voiture ou de la rune : adresse de l'image

// Balise à mettre dans un bouton. L'image y apparaît dès qu'elle est prête.
export const miniature = id => `<img data-miniature="${id}" src="${images.get(id) ?? VIDE}" alt="" draggable="false">`;
const VIDE = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='; // un point transparent

export async function preparerMiniatures() {
  const studio = creerStudio();
  try {
    for (const voiture of VOITURES) {
      noter(voiture.id, studio.photographier(await creerVoiture(voiture), 260, 150, -.6));
    }
    for (const rune of RUNES) {
      const modele = await creerVoiture(VOITURES[0], [rune]);
      const piece = modele.getObjectByName(rune.emplacement === 'roues' ? 'Roue_AVG' : 'Runes');
      piece.children.filter(p => p.userData.secondaire).forEach(p => piece.remove(p));
      noter(rune.id, studio.photographier(piece, 120, 120, ANGLES[rune.id] ?? ANGLE));
    }
  } finally {
    studio.fermer();
  }
}

function noter(id, adresse) {
  images.set(id, adresse);
  for (const image of document.querySelectorAll(`img[data-miniature="${id}"]`)) image.src = adresse;
}

function creerStudio() {
  const rendu = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -500, 500);
  camera.position.set(0, .37, 1); // regarde un peu vers le bas
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  scene.add(new THREE.HemisphereLight('#ffffff', '#6b7080', .85));
  const lampe = new THREE.DirectionalLight('#ffffff', .75);
  lampe.position.set(1, 2, 2);
  scene.add(lampe);

  return {
    // Photographie l'objet, tourné de « angle » et cadré au plus juste
    photographier(objet, largeur, hauteur, angle) {
      const support = new THREE.Group();
      objet.position.set(0, 0, 0);
      support.add(objet);
      support.rotation.y = angle;
      scene.add(support);
      support.updateMatrixWorld(true);
      // Place occupée à l'image : chaque sommet, vu par la caméra
      const boite = new THREE.Box3(), sommet = new THREE.Vector3();
      support.traverse(({ geometry, matrixWorld }) => {
        for (let i = 0; i < (geometry?.attributes.position.count ?? 0); i++) {
          boite.expandByPoint(sommet.fromBufferAttribute(geometry.attributes.position, i)
            .applyMatrix4(matrixWorld).applyMatrix4(camera.matrixWorldInverse));
        }
      });
      const { x, y } = boite.getCenter(new THREE.Vector3()), taille = boite.getSize(new THREE.Vector3());
      const demi = Math.max(taille.x / largeur, taille.y / hauteur) / 2 * 1.04;
      Object.assign(camera, { left: x - demi * largeur, right: x + demi * largeur, top: y + demi * hauteur, bottom: y - demi * hauteur });
      camera.updateProjectionMatrix();
      rendu.setSize(largeur, hauteur);
      rendu.render(scene, camera);
      scene.remove(support);
      return rendu.domElement.toDataURL();
    },
    fermer() { rendu.dispose(); rendu.forceContextLoss(); },
  };
}
