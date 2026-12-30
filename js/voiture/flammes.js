// Les flammes à l'échappement pendant le turbo. Elles sont attachées à la caisse : elles suivent tous ses mouvements.

// Couleurs du turbo : [extérieur de la flamme, milieu]. La rune Nitro a les siennes, et sort de ses propres tuyères.
export const STYLES_TURBO = {
  normal: { couleurs: ['#ff6a1f', '#ffd23f'], sorties: [-2.5, .08, .45], longueur: 1.7, son: 'turbo' },
  nitro: { couleurs: ['#9a3dff', '#7fd8ff'], sorties: [-2.77, .42, .5], longueur: 2.5, son: 'nitro' },
};
export const styleTurbo = runes => runes.some(r => r.id === 'nitro') ? STYLES_TURBO.nitro : STYLES_TURBO.normal;

// Un cône d'un mètre, la base en x = 0 et la pointe vers l'arrière
const CONE = new THREE.ConeGeometry(1, 1, 8, 1, true).rotateZ(Math.PI / 2).translate(-.5, 0, 0);

export function creerFlammes(modele, { couleurs, sorties: [x, y, z], longueur }) {
  const caisse = modele.getObjectByName('Caisse'), flammes = [];
  // Trois cônes l'un dans l'autre, du plus gros au plus petit ; le cœur est blanc
  const couches = [[couleurs[0], .3, 1, .85], [couleurs[1], .19, .62, .55], ['#ffffff', .08, .32, .7]].map(([color, rayon, part, opacity]) =>
    ({ rayon, part, matiere: new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }) }));
  for (const cote of [-1, 1]) {
    const flamme = new THREE.Group();
    flamme.position.set(x, y, z * cote);
    for (const { matiere } of couches) flamme.add(new THREE.Mesh(CONE, matiere));
    flamme.visible = false;
    caisse.add(flamme);
    flammes.push(flamme);
  }

  return {
    // force : 0 éteint, 1 en plein turbo, un peu plus à l'allumage
    animer(force) {
      for (const flamme of flammes) {
        flamme.visible = force > .03;
        if (!flamme.visible) continue;
        flamme.children.forEach((cone, i) => {
          const { rayon, part } = couches[i], vacille = .75 + Math.random() * .5;
          cone.scale.set(longueur * part * force * vacille, rayon * Math.min(1.25, .4 + force * .6), rayon * Math.min(1.25, .4 + force * .6));
        });
      }
    },
    liberer() { for (const { matiere } of couches) matiere.dispose(); },
  };
}
