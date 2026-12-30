// L'apparence des runes : de petites pièces low poly ajoutées au modèle de la voiture.
//
// Repères, en mètres : x vers l'avant, y vers le haut, z vers la droite. Pour la caisse, y = 0 est l'axe
// des roues. « hauteur(x, z) » donne le dessus de la carrosserie : les pièces s'adaptent à chaque voiture.

const mat = (color, reglages) => new THREE.MeshStandardMaterial({ color, roughness: .6, metalness: .1, flatShading: true, ...reglages });
const NOIR = mat('#22242a'), ACIER = mat('#c3cad6', { metalness: .5, roughness: .35 }), CUIVRE = mat('#d9793a', { metalness: .4 });
const ROUGE = mat('#e0322b'), BLANC = mat('#f4f1ea'), ORANGE = mat('#ff8a1f'), JAUNE = mat('#ffd23f');
const LUEUR_BLEUE = mat('#7fd8ff', { emissive: '#2fb4ff' }), LUEUR_VIOLETTE = mat('#c58bff', { emissive: '#9a3dff' });

// ---------- Formes simples ----------

function poser(parent, forme, matiere, x, y, z) {
  const piece = new THREE.Mesh(forme, matiere);
  piece.position.set(x, y, z);
  piece.castShadow = piece.receiveShadow = true;
  parent.add(piece);
  return piece;
}
const bloc = (parent, matiere, [l, h, p], x, y, z) => poser(parent, new THREE.BoxGeometry(l, h, p), matiere, x, y, z);

// Tube couché le long de l'axe x (vers l'avant) ou z (vers le côté) ; r1 : rayon du bout côté +x ou +z
function tube(parent, matiere, axe, [r1, r2, longueur], x, y, z) {
  const forme = new THREE.CylinderGeometry(r1, r2, longueur, 8);
  if (axe === 'x') forme.rotateZ(-Math.PI / 2); else forme.rotateX(Math.PI / 2);
  return poser(parent, forme, matiere, x, y, z);
}
function anneau(parent, matiere, axe, [rayon, epaisseur], x, y, z) {
  const forme = new THREE.TorusGeometry(rayon, epaisseur, 5, 10);
  if (axe === 'x') forme.rotateY(Math.PI / 2);
  return poser(parent, forme, matiere, x, y, z);
}
const DEUX_COTES = [-1, 1];

// Répartit des pièces sur la bande de roulement
function autourDeLaRoue(roue, nombre, creer) {
  for (let i = 0; i < nombre; i++) {
    const rayon = new THREE.Group();
    rayon.rotation.z = i / nombre * Math.PI * 2;
    creer(rayon, i);
    roue.add(rayon);
  }
}

// ---------- Une entrée par rune ----------
// jante : couleur des jantes ; roue(roue, rayon) : pour chaque roue, l'extérieur est vers -z ;
// caisse(caisse, hauteur, peinture) : une seule fois, « peinture » est la matière de la voiture.
// Une pièce « secondaire » n'apparaît pas sur l'image du bouton (interface/miniatures.js).

const APPARENCES = {
  herbe: {
    jante: '#8fbf3f',
    roue(roue, rayon) {
      autourDeLaRoue(roue, 9, r => bloc(r, NOIR, [.17, .16, .6], 0, rayon + .03, -.03));
    },
  },
  clous: {
    jante: '#8fd6ff',
    roue(roue, rayon) {
      autourDeLaRoue(roue, 14, (r, i) => poser(r, new THREE.ConeGeometry(.05, .15, 4), ACIER, 0, rayon + .04, i % 2 ? .1 : -.17));
    },
  },
  route: {
    jante: '#ffd23f',
    roue(roue, rayon) {
      roue.scale.z = 1.4; // pneus larges et lisses
      anneau(roue, JAUNE, 'z', [rayon * .8, .025], 0, 0, -.3);
    },
  },

  ricochet: { // des pneus ballons, cerclés de caoutchouc
    jante: '#ff8a1f',
    roue(roue, rayon) {
      roue.scale.set(1.12, 1.12, 1.25);
      for (const z of [-.2, .2]) anneau(roue, ORANGE, 'z', [rayon * .98, .07], 0, 0, z);
    },
  },

  planeur: {
    caisse(caisse, hauteur, peinture) {
      const x = -1.95, haut = Math.max(hauteur(-.3, .65), hauteur(x, 0) + .3) + .25; // z = .65 : à côté des bagages
      for (const cote of DEUX_COTES) {
        const bas = hauteur(-1.8, cote * .6) - .05;
        bloc(caisse, NOIR, [.14, haut - bas, .08], -1.85, (haut + bas) / 2, cote * .6);
        bloc(caisse, NOIR, [.8, .4, .06], x, haut + .05, cote * 1.3);
        const ailette = bloc(caisse, peinture, [.5, .06, .45], 2, .22, cote * 1.2);
        ailette.rotation.x = cote * -.2;
        ailette.userData.secondaire = true;
      }
      bloc(caisse, peinture, [.65, .08, 2.6], x, haut, 0).rotation.z = -.16;
    },
  },
  ressort: {
    caisse(caisse) {
      for (const cote of DEUX_COTES) {
        tube(caisse, NOIR, 'x', [.05, .05, .6], 2.35, .05, cote * .6);
        for (let i = 0; i < 4; i++) anneau(caisse, JAUNE, 'x', [.15, .04], 2.25 + i * .1, .05, cote * .6);
        bloc(caisse, ACIER, [.1, .6, .12], 2.7, .2, cote * .35);
      }
      bloc(caisse, ROUGE, [.16, .28, 2.3], 2.68, .05, 0);
      bloc(caisse, ACIER, [.1, .1, 1.3], 2.7, .5, 0);
    },
  },
  aimant: {
    caisse(caisse, hauteur) {
      const x = -.3, y = hauteur(x, 0) + .5;
      const fer = new THREE.TorusGeometry(.38, .14, 6, 8, Math.PI);
      fer.rotateZ(Math.PI); // ouvert vers le haut
      fer.rotateY(Math.PI / 2);
      poser(caisse, fer, ROUGE, x, y, 0);
      for (const cote of DEUX_COTES) {
        bloc(caisse, ROUGE, [.26, .2, .26], x, y + .1, cote * .38);
        bloc(caisse, BLANC, [.27, .2, .27], x, y + .3, cote * .38);
      }
    },
  },

  enclume: {
    caisse(caisse, hauteur) {
      const x = -.3, y = hauteur(x, 0);
      bloc(caisse, NOIR, [.7, .16, .6], x, y + .08, 0);
      bloc(caisse, ACIER, [.34, .24, .34], x, y + .28, 0);
      bloc(caisse, ACIER, [.95, .24, .5], x, y + .5, 0);
      poser(caisse, new THREE.ConeGeometry(.17, .5, 6).rotateZ(-Math.PI / 2), ACIER, x + .7, y + .52, 0);
    },
  },

  moteur: {
    caisse(caisse, hauteur) {
      const x = 1.3, y = hauteur(x, 0);
      bloc(caisse, ACIER, [.75, .4, .6], x, y + .12, 0);
      bloc(caisse, NOIR, [.5, .2, .42], x, y + .4, 0);
      bloc(caisse, ROUGE, [.3, .14, .5], x + .05, y + .56, 0);
      for (const cote of DEUX_COTES) {
        for (const recul of [-.24, 0, .24]) tube(caisse, CUIVRE, 'z', [.06, .06, .45], x + recul, y + .14, cote * .48).rotation.x = cote * -.45;
      }
    },
  },
  dynamo: {
    caisse(caisse, hauteur) {
      const x = 1.3, y = hauteur(x, 0) + .2;
      bloc(caisse, NOIR, [.5, .3, .9], x, y - .15, 0);
      tube(caisse, NOIR, 'z', [.17, .17, 1.1], x, y, 0);
      for (let i = -3; i <= 3; i++) anneau(caisse, CUIVRE, 'z', [.2, .05], x, y, i * .13);
      for (const cote of DEUX_COTES) tube(caisse, LUEUR_BLEUE, 'z', [.22, .22, .12], x, y, cote * .56);
    },
  },
  reservoir: { // deux bonbonnes debout à l'arrière, entre les feux
    caisse(caisse) {
      bloc(caisse, NOIR, [.3, .1, 1.1], -2.35, -.05, 0);
      for (const cote of DEUX_COTES) {
        const bonbonne = new THREE.Group();
        bonbonne.position.set(-2.42, .45, cote * .28);
        bonbonne.rotation.z = Math.PI / 2; // construite couchée, puis redressée
        tube(bonbonne, ORANGE, 'x', [.24, .24, .8], 0, 0, 0);
        tube(bonbonne, ACIER, 'x', [.1, .22, .16], .48, 0, 0);
        for (const bout of DEUX_COTES) anneau(bonbonne, NOIR, 'x', [.24, .03], bout * .22, 0, 0);
        caisse.add(bonbonne);
      }
    },
  },
  biturbo: { // deux turbines côte à côte sur le capot
    caisse(caisse, hauteur) {
      const x = 1.3, y = hauteur(x, 0) + .2;
      bloc(caisse, NOIR, [.5, .16, 1.2], x, y - .12, 0);
      for (const cote of DEUX_COTES) {
        tube(caisse, ACIER, 'x', [.3, .2, .6], x, y + .08, cote * .34);
        tube(caisse, ORANGE, 'x', [.22, .22, .05], x + .3, y + .08, cote * .34);
        tube(caisse, NOIR, 'x', [.07, .07, .05], x + .33, y + .08, cote * .34);
      }
    },
  },
  nitro: {
    caisse(caisse, hauteur) {
      for (const cote of DEUX_COTES) {
        tube(caisse, ACIER, 'x', [.17, .3, .7], -2.4, .42, cote * .5);
        tube(caisse, LUEUR_VIOLETTE, 'x', [.24, .24, .06], -2.74, .42, cote * .5);
      }
      const x = 1.3, y = hauteur(x, 0); // prise d'air sur le capot
      bloc(caisse, NOIR, [.7, .26, .6], x, y + .08, 0).userData.secondaire = true;
      bloc(caisse, LUEUR_VIOLETTE, [.05, .14, .46], x + .35, y + .12, 0).userData.secondaire = true;
    },
  },
};

const jantes = new Map(); // matières déjà recolorées, partagées entre les voitures

function peindreJantes(roue, couleur) {
  roue.traverse(objet => {
    if (objet.material?.name !== 'Jante') return;
    if (!jantes.has(couleur)) {
      const matiere = objet.material.clone();
      matiere.color.set(couleur);
      jantes.set(couleur, matiere);
    }
    objet.material = jantes.get(couleur);
  });
}

// Ajoute les pièces des runes à un modèle tout neuf, à l'échelle 1
export function monterRunes(modele, runes) {
  modele.updateMatrixWorld(true);
  const caisse = modele.getObjectByName('Caisse'), rayon = modele.getObjectByName('Voiture').userData.rayon_roue;
  const roues = ['AVG', 'AVD', 'ARG', 'ARD'].map(nom => modele.getObjectByName('Roue_' + nom));
  let peinture;
  caisse.traverse(objet => { if (objet.material?.name === 'Peinture') peinture = objet.material; });

  const rayonLaser = new THREE.Raycaster(), bas = new THREE.Vector3(0, -1, 0);
  const hauteur = (x, z) => {
    rayonLaser.set(new THREE.Vector3(x, 10, z), bas);
    const touche = rayonLaser.intersectObject(caisse, true)[0];
    return touche ? touche.point.y - caisse.position.y : .3;
  };

  const pieces = new THREE.Group(); // ajouté à la fin, pour ne mesurer que la carrosserie
  for (const { id } of runes) {
    const apparence = APPARENCES[id];
    if (!apparence) continue;
    apparence.caisse?.(pieces, hauteur, peinture);
    for (const roue of roues) {
      if (apparence.jante) peindreJantes(roue, apparence.jante);
      apparence.roue?.(roue, rayon);
    }
  }
  pieces.name = 'Runes';
  caisse.add(pieces);
}
