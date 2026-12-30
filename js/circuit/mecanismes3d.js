// Ce qu'on voit des règles particulières d'un circuit : geysers, portails et flèches (voir mecanismes.js).
// Tout est construit ici, avec des formes simples : rien à modéliser dans Blender.
import { GEYSER, PORTAIL, jaillit } from './mecanismes.js';

// Un portail et sa sortie ont la même couleur, ici et sur la mini-carte
export const COULEURS_PORTAILS = ['#3fd8ff', '#ff5a5a', '#ffd23f', '#ff8ad8', '#7dff8a', '#b58cff'];

const lumineux = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, opacity, transparent: opacity < 1, depthWrite: opacity === 1, side: THREE.DoubleSide, fog: false });

// Renvoie { groupe, animer(temps, voiture) } ; « temps » est celui de la course, pour que les geysers suivent la physique
export function dessinerMecanismes({ geysers, portails, accelerateurs }, relief) {
  const groupe = new THREE.Group(), animations = [];
  const poser = (parent, forme, matiere, x = 0, y = 0, z = 0) => {
    const objet = new THREE.Mesh(forme, matiere);
    objet.position.set(x, y, z);
    parent.add(objet);
    return objet;
  };

  geysers.forEach(([x, z], i) => {
    const lieu = new THREE.Group();
    lieu.position.set(x, relief.sol(x, z), z);
    const rond = new THREE.CircleGeometry(GEYSER.rayon, 10).rotateX(-Math.PI / 2);
    poser(lieu, new THREE.RingGeometry(GEYSER.rayon - 8, GEYSER.rayon + 6, 10).rotateX(-Math.PI / 2), lumineux('#f7e8c8'), 0, 3, 0);
    poser(lieu, rond, lumineux('#2fb9c4', .85), 0, 2.4, 0);
    const jet = new THREE.Group();
    for (const [rayon, haut, opacite] of [[17, 190, .8], [30, 130, .4], [46, 45, .35]]) {
      poser(jet, new THREE.CylinderGeometry(rayon * 1.25, rayon * .7, haut, 7), lumineux('#e6fbff', opacite), 0, haut / 2, 0);
    }
    lieu.add(jet);
    groupe.add(lieu);
    let force = 0;
    const opacites = jet.children.map(({ material }) => { material.transparent = true; return material.opacity; });
    animations.push((temps, voiture) => {
      // Tout près, le jet devient presque transparent : sinon il cache la voiture quand on le traverse
      const distance = voiture ? Math.hypot(voiture.x - x, voiture.z - z) : Infinity, clarte = Math.max(.12, Math.min(1, (distance - 90) / 260));
      jet.children.forEach(({ material }, k) => { material.opacity = opacites[k] * clarte; });
      const actif = jaillit(i, temps), bientot = jaillit(i, temps + .5);
      force += ((actif ? 1 : bientot ? .12 : 0) - force) * .3; // il bouillonne une demi-seconde avant de partir
      jet.visible = force > .02;
      jet.scale.set(.8 + force * .2, Math.max(.01, force * (1 + .06 * Math.sin(temps * 40))), .8 + force * .2);
      jet.rotation.y = temps * 5;
    });
  });

  portails.forEach(({ entree, sortie, cap }, i) => {
    const couleur = COULEURS_PORTAILS[i % COULEURS_PORTAILS.length];
    // Entrée : un disque plein qui tourne. Sortie : un simple anneau, avec une flèche au sol
    for (const [[x, z], pleine] of [[entree, true], [sortie, false]]) {
      const lieu = new THREE.Group(), y = relief.sol(x, z);
      lieu.position.set(x, y + PORTAIL.rayon + 4, z);
      const cadre = poser(lieu, new THREE.TorusGeometry(PORTAIL.rayon + 6, pleine ? 7 : 4, 6, 14), lumineux(couleur));
      if (pleine) {
        const fond = poser(lieu, new THREE.CircleGeometry(PORTAIL.rayon + 3, 14), lumineux(couleur, .45));
        const spirale = poser(lieu, new THREE.RingGeometry(16, 40, 5, 1, 0, 4.6), lumineux('#ffffff', .55), 0, 0, 1);
        animations.push(temps => {
          spirale.rotation.z = -temps * 4;
          fond.scale.setScalar(1 + .04 * Math.sin(temps * 5));
          lieu.rotation.y = temps * .9; // visible de tous les côtés
        });
      } else {
        lieu.rotation.y = Math.PI / 2 - cap;
        animations.push(temps => cadre.scale.setScalar(1 + .03 * Math.sin(temps * 5)));
      }
      groupe.add(lieu);
    }
  });

  if (accelerateurs.length) {
    const chevron = new THREE.Shape([[-22, -40], [4, 0], [-22, 40], [2, 40], [28, 0], [2, -40]].map(([a, b]) => new THREE.Vector2(a, b)));
    const forme = new THREE.ShapeGeometry(chevron).rotateX(-Math.PI / 2);
    accelerateurs.forEach(([x, z, cap]) => {
      const lieu = new THREE.Group();
      lieu.position.set(x, 0, z);
      lieu.rotation.y = -cap;
      groupe.add(lieu);
      [-34, 0, 34].forEach((avance, k) => {
        const px = x + Math.cos(cap) * avance, pz = z + Math.sin(cap) * avance;
        const fleche = poser(lieu, forme, lumineux('#3fe8ff'), avance, relief.sol(px, pz) + 5, 0);
        animations.push(temps => fleche.material.color.set(Math.floor(temps * 8 - k) % 3 === 0 ? '#ffffff' : '#18b6d8'));
      });
    });
  }

  return { groupe, animer: (temps, voiture) => animations.forEach(animer => animer(temps, voiture)) };
}
