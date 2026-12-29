// Le fantôme : une voiture transparente qui rejoue le meilleur temps.

const IMAGES_PAR_SECONDE = 10;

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
      const image = enCourse && parcours && parcours[Math.floor(temps * IMAGES_PAR_SECONDE)];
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
