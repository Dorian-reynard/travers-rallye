// Charge un circuit : son modèle 3D, son tracé, son relief et ses obstacles.
import { chargerGlb, couleurEcran } from '../glb.js';
import { creerTrace } from './trace.js';
import { creerRelief } from './relief.js';

const ECHELLE = 10; // 1 mètre dans Blender = 10 unités dans le jeu

export async function chargerMonde(circuit) {
  const groupe = await chargerGlb(`modeles/circuits/${circuit.id}.glb`, { creerMatiere, instancier: true });
  groupe.scale.setScalar(ECHELLE);
  groupe.updateMatrixWorld(true);
  groupe.traverse(objet => { if (objet.isMesh) objet.castShadow = objet.receiveShadow = true; });

  const trace = creerTrace(circuit);
  const relief = creerRelief(circuit, trace, groupe.getObjectByName('Terrain'));

  // Tout objet Blender ayant une propriété « rayon » (en mètres) arrête la voiture,
  // sauf si elle passe au-dessus de son sommet. Un objet sans forme (les poteaux) n'a pas de sommet.
  const obstacles = [], position = new THREE.Vector3();
  groupe.traverse(objet => {
    const { rayon, sommet = Infinity } = objet.userData;
    if (!rayon) return;
    objet.getWorldPosition(position);
    obstacles.push({
      x: position.x, z: position.z, rayon: rayon * ECHELLE,
      sommet: position.y + sommet * objet.scale.y * ECHELLE,
    });
  });

  return {
    circuit, groupe, trace, relief, obstacles,
    liberer() { groupe.traverse(objet => { objet.geometry?.dispose(); objet.material?.dispose(); }); },
  };
}

function creerMatiere(m) {
  const pbr = m.pbrMetallicRoughness || {}, base = pbr.baseColorFactor || [1, 1, 1, 1];
  const reglages = { color: couleurEcran(base), transparent: base[3] < 1, opacity: base[3], side: THREE.DoubleSide };
  if (m.emissiveFactor) return new THREE.MeshBasicMaterial(reglages);
  const colorees = ['Sol', 'Route'].includes(m.name); // couleurs peintes sur les sommets
  if (colorees) reglages.color = new THREE.Color('#ffffff');
  return new THREE.MeshLambertMaterial({ ...reglages, vertexColors: colorees });
}
