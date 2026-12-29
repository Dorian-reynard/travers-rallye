// Le moteur de rendu three.js, partagé par la course et le garage.
export const vue = document.getElementById('vue');

export const rendu = new THREE.WebGLRenderer({ canvas: vue, antialias: true });
rendu.setPixelRatio(Math.min(2, devicePixelRatio || 1));
rendu.shadowMap.enabled = true;
rendu.shadowMap.type = THREE.PCFSoftShadowMap;

const taille = new THREE.Vector2();

// Adapte le rendu et la caméra à la taille de la fenêtre.
export function ajusterTaille(camera) {
  const largeur = vue.clientWidth, hauteur = vue.clientHeight;
  rendu.getSize(taille);
  if (taille.x !== largeur || taille.y !== hauteur) rendu.setSize(largeur, hauteur, false);
  const format = largeur / hauteur;
  if (camera.aspect !== format) {
    camera.aspect = format;
    camera.updateProjectionMatrix();
  }
}
