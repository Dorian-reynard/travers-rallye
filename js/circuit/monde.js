// Charge un circuit : son modèle 3D, son tracé, son relief et ses obstacles.
import { chargerGlb, couleurEcran } from '../glb.js';
import { creerTrace } from './trace.js';
import { creerRelief } from './relief.js';
import { creerMecanismes } from './mecanismes.js';
import { dessinerMecanismes } from './mecanismes3d.js';

const ECHELLE = 10; // 1 mètre dans Blender = 10 unités dans le jeu

export async function chargerMonde(circuit) {
  const modele = await chargerGlb(`modeles/circuits/${circuit.id}.glb`, { creerMatiere, instancier: true });
  modele.scale.setScalar(ECHELLE);
  modele.updateMatrixWorld(true);
  modele.traverse(objet => { if (objet.isMesh) objet.castShadow = objet.receiveShadow = true; });

  const trace = creerTrace(circuit);
  const relief = creerRelief(circuit, trace, modele.getObjectByName('Terrain'));

  // Tout objet Blender ayant une propriété « rayon » (en mètres) arrête la voiture,
  // sauf si elle passe au-dessus de son sommet. Un objet sans forme (les poteaux) n'a pas de sommet.
  const obstacles = [], position = new THREE.Vector3();
  modele.traverse(objet => {
    const { rayon, sommet = Infinity } = objet.userData;
    if (!rayon) return;
    objet.getWorldPosition(position);
    obstacles.push({
      x: position.x, z: position.z, rayon: rayon * ECHELLE,
      sommet: position.y + sommet * objet.scale.y * ECHELLE,
    });
  });

  const mecanismes = creerMecanismes(circuit), dessin = dessinerMecanismes(mecanismes, relief);
  const groupe = new THREE.Group();
  groupe.add(modele, dessin.groupe);

  return {
    circuit, groupe, trace, relief, obstacles, mecanismes,
    animer: dessin.animer,
    liberer() { groupe.traverse(objet => { objet.geometry?.dispose(); objet.material?.dispose(); }); },
  };
}

function creerMatiere(m) {
  const pbr = m.pbrMetallicRoughness || {}, base = pbr.baseColorFactor || [1, 1, 1, 1];
  const reglages = { color: couleurEcran(base), transparent: base[3] < 1, opacity: base[3], side: THREE.DoubleSide };
  if (m.emissiveFactor) return new THREE.MeshBasicMaterial(reglages);
  const colorees = ['Sol', 'Route', 'Falaise'].includes(m.name); // couleurs peintes sur les sommets
  if (colorees) reglages.color = new THREE.Color('#ffffff');
  const matiere = new THREE.MeshLambertMaterial({ ...reglages, vertexColors: colorees });
  if (m.name === 'Falaise') degagerLaVue(matiere);
  return matiere;
}

// La roche des falaises n'est qu'un décor que la voiture traverse : elle ne doit jamais la cacher.
// Elle est invisible de l'intérieur, et percée d'un trou entre la caméra et la voiture.
function degagerLaVue(matiere) {
  Object.assign(matiere, { side: THREE.FrontSide, shadowSide: THREE.DoubleSide });
  matiere.onBeforeCompile = programme => {
    programme.vertexShader = programme.vertexShader
      .replace('void main() {', 'varying vec3 vVue;\nvoid main() {')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvVue = mvPosition.xyz;');
    // Vue de la caméra de poursuite, la voiture est environ 141 devant et 22 plus bas (voir ambiance.js)
    programme.fragmentShader = programme.fragmentShader
      .replace('void main() {', `varying vec3 vVue;
        void main() {
          float devant = -vVue.z / 141.;
          if (devant < .95 && length(vVue.xy - vec2(0., -22.) * devant) < 18. + 40. * devant) discard;`);
  };
}
