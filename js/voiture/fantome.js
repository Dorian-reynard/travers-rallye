// Le fantôme : une voiture transparente qui rejoue le meilleur temps.

export const IMAGES_PAR_SECONDE = 10;
const BOND = 250; // aucune voiture ne va si loin d'une image à l'autre : c'est un portail

export const parPortail = ([x, z], [x2, z2]) => Math.hypot(x2 - x, z2 - z) > BOND;

// Où en était la voiture à cet instant : [x, z, y, angle], entre les deux images les plus proches. null après la fin.
export function imageA(parcours, temps) {
  const position = temps * IMAGES_PAR_SECONDE, i = Math.floor(position), avant = parcours[i], apres = parcours[i + 1] ?? avant;
  if (avant && parPortail(avant, apres)) return avant; // on attend devant le portail, au lieu de traverser la carte
  return avant ? avant.map((valeur, n) => valeur + (apres[n] - valeur) * (position - i)) : null;
}

export function creerFantome(modele, parcours) {
  modele.visible = false;
  modele.traverse(objet => {
    if (!objet.isMesh) return;
    objet.castShadow = objet.receiveShadow = false;
    objet.material = objet.material.clone();
    Object.assign(objet.material, { transparent: true, opacity: .28, depthWrite: false });
  });

  return {
    afficher(enCourse, temps) {
      const image = enCourse && parcours && imageA(parcours, temps);
      modele.visible = !!image;
      if (!image) return;
      const [x, z, y, angle] = image;
      modele.position.set(x, y, z);
      modele.rotation.y = -angle;
    },
  };
}

// Enregistre le parcours en cours, pour devenir le prochain fantôme en cas de record.
export function creerEnregistreur() {
  const images = [];
  return {
    images,
    noter(etat, temps) {
      if (temps < images.length / IMAGES_PAR_SECONDE) return;
      images.push([etat.x | 0, etat.z | 0, Math.round(etat.y), +etat.angle.toFixed(2)]);
    },
  };
}
