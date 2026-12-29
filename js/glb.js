// Charge les modèles .glb exportés par Blender et les convertit en objets three.js.
//
// Un .glb contient deux blocs : un texte JSON qui décrit les objets,
// et un bloc binaire avec les nombres (positions, normales, couleurs...).
// Ce chargeur ne gère pas les textures ni les animations enregistrées dans le fichier.

const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const TAILLES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

// creerMatiere(description) fabrique la matière three.js.
// instancier : regroupe les objets qui partagent la même forme (arbres, bornes...)
// pour les dessiner en une seule fois.
export async function chargerGlb(adresse, { creerMatiere, instancier = false }) {
  const reponse = await fetch(adresse);
  if (!reponse.ok) throw new Error(`${adresse} : erreur ${reponse.status}`);
  const donnees = await reponse.arrayBuffer();
  const entete = new DataView(donnees);
  if (entete.getUint32(0, true) !== 0x46546c67) throw new Error(`${adresse} n'est pas un fichier glb`);
  const longueurJson = entete.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(donnees, 20, longueurJson)));
  const debutBinaire = 20 + longueurJson + 8;

  const lire = indice => {
    const a = json.accessors[indice], v = json.bufferViews[a.bufferView];
    const debut = debutBinaire + (v.byteOffset || 0) + (a.byteOffset || 0);
    return { taille: TAILLES[a.type], valeurs: new TYPES[a.componentType](donnees, debut, a.count * TAILLES[a.type]) };
  };

  const matieres = (json.materials || []).map(creerMatiere);
  const formes = (json.meshes || []).map(mesh => mesh.primitives.map(p => {
    const geometrie = new THREE.BufferGeometry();
    const position = lire(p.attributes.POSITION);
    geometrie.setAttribute('position', new THREE.BufferAttribute(position.valeurs, 3));
    if (p.attributes.NORMAL !== undefined) geometrie.setAttribute('normal', new THREE.BufferAttribute(lire(p.attributes.NORMAL).valeurs, 3));
    else geometrie.computeVertexNormals();
    if (p.attributes.COLOR_0 !== undefined) geometrie.setAttribute('color', couleursEcran(lire(p.attributes.COLOR_0)));
    if (p.indices !== undefined) geometrie.setIndex(new THREE.BufferAttribute(lire(p.indices).valeurs, 1));
    return { geometrie, matiere: matieres[p.material] };
  }));

  const utilisations = new Map();
  const objets = json.nodes.map(noeud => {
    const objet = new THREE.Group();
    objet.name = noeud.name || '';
    objet.userData = noeud.extras || {};
    if (noeud.translation) objet.position.fromArray(noeud.translation);
    if (noeud.rotation) objet.quaternion.fromArray(noeud.rotation);
    if (noeud.scale) objet.scale.fromArray(noeud.scale);
    if (noeud.mesh !== undefined) {
      // Point le plus haut de la forme, pour savoir si la voiture passe au-dessus
      objet.userData.sommet = Math.max(...formes[noeud.mesh].map(({ geometrie }) => {
        geometrie.computeBoundingBox();
        return geometrie.boundingBox.max.y;
      }));
      if (!utilisations.has(noeud.mesh)) utilisations.set(noeud.mesh, []);
      utilisations.get(noeud.mesh).push(objet);
    }
    return objet;
  });
  json.nodes.forEach((noeud, i) => (noeud.children || []).forEach(enfant => objets[i].add(objets[enfant])));
  const racine = new THREE.Group();
  json.scenes[json.scene || 0].nodes.forEach(i => racine.add(objets[i]));
  racine.updateMatrixWorld(true);

  for (const [numero, porteurs] of utilisations) {
    for (const { geometrie, matiere } of formes[numero]) {
      if (instancier && porteurs.length > 3) {
        const lot = new THREE.InstancedMesh(geometrie, matiere, porteurs.length);
        porteurs.forEach((porteur, i) => lot.setMatrixAt(i, porteur.matrixWorld));
        lot.frustumCulled = false;
        racine.add(lot);
      } else {
        for (const porteur of porteurs) porteur.add(new THREE.Mesh(geometrie, matiere));
      }
    }
  }
  return racine;
}

// Blender enregistre des couleurs « linéaires » ; le jeu travaille en couleurs d'écran.
const versEcran = c => c <= .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055;

export const couleurEcran = ([r, g, b]) => new THREE.Color(versEcran(r), versEcran(g), versEcran(b));

function couleursEcran({ taille, valeurs }) {
  const maximum = valeurs instanceof Uint16Array ? 65535 : valeurs instanceof Uint8Array ? 255 : 1;
  const nombre = valeurs.length / taille, resultat = new Uint8Array(nombre * 3);
  for (let i = 0; i < nombre; i++) {
    for (let k = 0; k < 3; k++) resultat[i * 3 + k] = versEcran(valeurs[i * taille + k] / maximum) * 255;
  }
  return new THREE.BufferAttribute(resultat, 3, true);
}
