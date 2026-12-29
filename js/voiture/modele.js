// Charge les voitures modélisées dans Blender (modeles/voitures/<id>.glb).
import { chargerGlb, couleurEcran } from '../glb.js';

const ECHELLE = 10; // 1 mètre dans Blender = 10 unités, comme les circuits
const modeles = new Map(); // chaque fichier n'est chargé qu'une fois

function chargerModele(voiture) {
  if (!modeles.has(voiture.id)) {
    const promesse = chargerGlb(`modeles/voitures/${voiture.id}.glb`, { creerMatiere });
    promesse.catch(() => modeles.delete(voiture.id)); // permet de réessayer
    modeles.set(voiture.id, promesse);
  }
  return modeles.get(voiture.id);
}

// Renvoie un nouvel exemplaire. Les formes sont partagées : ne pas les libérer.
export async function creerVoiture(voiture) {
  const exemplaire = (await chargerModele(voiture)).clone(true);
  exemplaire.scale.setScalar(ECHELLE);
  exemplaire.rotation.order = 'YZX'; // cap, puis tangage, puis roulis
  exemplaire.traverse(objet => {
    if (!objet.isMesh) return;
    objet.castShadow = objet.receiveShadow = true;
    if (objet.material.name === 'Feu_stop') objet.material = objet.material.clone(); // s'allume séparément
  });
  return exemplaire;
}

function creerMatiere(m) {
  const pbr = m.pbrMetallicRoughness || {}, base = pbr.baseColorFactor || [1, 1, 1, 1];
  const matiere = new THREE.MeshStandardMaterial({
    color: couleurEcran(base),
    roughness: pbr.roughnessFactor ?? 1,
    metalness: pbr.metallicFactor ?? 1,
    transparent: base[3] < 1,
    opacity: base[3],
    depthWrite: base[3] === 1,
  });
  if (m.emissiveFactor) matiere.emissive = couleurEcran(m.emissiveFactor);
  matiere.name = m.name;
  return matiere;
}
