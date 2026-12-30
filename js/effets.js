// Effets visuels : poussière, étincelles, ondes de choc, traînées de lumière, traces de pneus et flou de vitesse.

const NB_TRACES = 1600;
export const COULEURS_TURBO = ['#7fd8ff', '#ff8a1f']; // jauge qui se remplit, jauge pleine
const CONFETTIS = ['#ffd23f', '#ff5a7a', '#7fd8ff', '#7be38b', '#ffffff'];
// Réglage « réduire les animations » de l'ordinateur ou du téléphone : ni éclair, ni tremblement, ni traits de vitesse
export const CALME = matchMedia('(prefers-reduced-motion: reduce)').matches;
const auHasard = () => Math.random() - .5;
const lumineux = reglages => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, ...reglages });

// ---------- Particules ----------

// Des cubes dessinés tous en une seule fois (InstancedMesh). Quand il n'y en a plus de libre, on réutilise le plus ancien.
function creerFamille(scene, nombre, matiere) {
  const cubes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), matiere, nombre);
  const gabarit = new THREE.Object3D(), couleur = new THREE.Color();
  const particules = Array.from({ length: nombre }, () => ({ vie: 0 }));
  let suivante = 0;
  cubes.frustumCulled = false;
  for (let i = 0; i < nombre; i++) {
    cubes.setMatrixAt(i, gabarit.matrix.makeScale(0, 0, 0));
    cubes.setColorAt(i, couleur.set('#ffffff'));
  }
  scene.add(cubes);

  return {
    // p : { x, y, z, vx, vy, vz, vie, taille, poids, grandit, file } ; file : étirée dans le sens où elle va
    ajouter(p, teinte = '#ffffff') {
      particules[suivante] = { poids: 0, tour: Math.random() * 6, ...p, duree: p.vie };
      cubes.setColorAt(suivante, couleur.set(teinte));
      cubes.instanceColor.needsUpdate = true;
      suivante = (suivante + 1) % nombre;
    },
    animer(dt) {
      let bouge = false;
      particules.forEach((p, i) => {
        if (p.vie <= 0) return;
        bouge = true;
        p.vie -= dt;
        p.vy -= p.poids * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        const reste = Math.max(0, p.vie / p.duree);
        gabarit.position.set(p.x, p.y, p.z);
        if (p.file) {
          gabarit.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz);
          gabarit.scale.set(p.taille * .5, p.taille * .5, p.taille * p.file).multiplyScalar(reste);
        } else {
          gabarit.rotation.set(p.tour + p.vie * 4, p.tour + p.vie * 3, 0);
          gabarit.scale.setScalar(p.grandit ? p.taille * (1 + p.grandit * (1 - reste)) * Math.min(1, reste * 3) : p.taille * Math.min(1, reste * 4));
        }
        gabarit.updateMatrix();
        cubes.setMatrixAt(i, gabarit.matrix);
      });
      if (bouge) cubes.instanceMatrix.needsUpdate = true;
    },
  };
}

export function creerParticules(scene, ambiance) {
  const poussiere = creerFamille(scene, 160, new THREE.MeshBasicMaterial({ transparent: true, opacity: .45, depthWrite: false }));
  const terre = creerFamille(scene, 140, new THREE.MeshLambertMaterial());
  const eclats = creerFamille(scene, 260, lumineux());

  return {
    // deTerre : mottes projetées hors piste ; sinon simple nuage de poussière
    emettre(x, y, z, deTerre) {
      if (deTerre) {
        terre.ajouter({ x, y: y + 4, z, vx: auHasard() * 110, vy: 50 + Math.random() * 90, vz: auHasard() * 110,
          vie: .7, taille: 3 + Math.random() * 4, poids: 300 }, ambiance.mottes);
      } else {
        poussiere.ajouter({ x, y: y + 4, z, vx: auHasard() * 30, vy: 12, vz: auHasard() * 30,
          vie: .9, taille: 5 + Math.random() * 4, grandit: 2.2 }, ambiance.poussiere);
      }
    },
    // Traits de lumière. elan : [vx, vz] ajouté à tous ; force : à quel point ils se dispersent
    etinceler(x, y, z, couleur, nombre = 1, force = 140, [vx, vz] = [0, 0]) {
      for (let i = 0; i < nombre; i++) {
        const vie = .2 + Math.random() * .25;
        eclats.ajouter({ x, y: y + 3, z, vx: vx + auHasard() * force, vy: force * (.15 + Math.random() * .5), vz: vz + auHasard() * force,
          vie, taille: 1.6 + Math.random() * 1.4, poids: 300, file: 4 }, couleur);
      }
    },
    confettis(x, y, z) {
      for (let i = 0; i < 110; i++) {
        terre.ajouter({ x: x + auHasard() * 90, y: y + 10, z: z + auHasard() * 90, vx: auHasard() * 260, vy: 110 + Math.random() * 190, vz: auHasard() * 260,
          vie: 1.8 + Math.random(), taille: 2 + Math.random() * 1.6, poids: 170 }, CONFETTIS[i % CONFETTIS.length]);
      }
    },
    animer(dt) { for (const famille of [poussiere, terre, eclats]) famille.animer(dt); },
  };
}

// ---------- Ondes de choc : des anneaux qui grandissent et s'effacent ----------

export function creerOndes(scene) {
  const forme = new THREE.RingGeometry(.8, 1, 28);
  const ondes = Array.from({ length: 6 }, () => {
    const objet = new THREE.Mesh(forme, lumineux({ side: THREE.DoubleSide }));
    objet.visible = false;
    scene.add(objet);
    return { objet, vie: 0 };
  });
  let suivante = 0;

  return {
    // cap : l'anneau est debout, la voiture passe au travers ; sans cap, il est posé au sol
    lancer(x, y, z, couleur, taille, cap = null, duree = .4) {
      const onde = ondes[suivante++ % ondes.length], { objet } = onde;
      Object.assign(onde, { vie: duree, duree, taille });
      objet.material.color.set(couleur);
      objet.position.set(x, y, z);
      objet.rotation.set(cap === null ? -Math.PI / 2 : 0, cap === null ? 0 : Math.PI / 2 - cap, 0);
      objet.visible = true;
    },
    animer(dt) {
      for (const onde of ondes) {
        if (onde.vie <= 0) continue;
        onde.vie -= dt;
        const reste = Math.max(0, onde.vie / onde.duree);
        onde.objet.visible = reste > 0;
        onde.objet.scale.setScalar(onde.taille * (1 - reste ** 3) + 1);
        onde.objet.material.opacity = reste * .8;
      }
    },
  };
}

// ---------- Traînées de lumière derrière les roues pendant le turbo ----------

export function creerTrainee(scene, couleur) {
  const MAX = 48, DUREE = .4, HAUTEUR = 2.2, teinte = new THREE.Color(couleur);
  const forme = new THREE.BufferGeometry(), places = new Float32Array(MAX * 6), couleurs = new Float32Array(MAX * 6), faces = [];
  for (let i = 0; i < MAX - 1; i++) faces.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  forme.setAttribute('position', new THREE.BufferAttribute(places, 3));
  forme.setAttribute('color', new THREE.BufferAttribute(couleurs, 3));
  forme.setIndex(faces);
  const ruban = new THREE.Mesh(forme, lumineux({ vertexColors: true, side: THREE.DoubleSide }));
  ruban.frustumCulled = false;
  scene.add(ruban);
  let points = [], tracait = false;

  return {
    // position : [x, y, z] pendant le turbo, null sinon
    avancer(position, dt) {
      if (position && !tracait) points = [];
      tracait = !!position;
      for (const p of points) p.vie -= dt;
      points = points.filter(p => p.vie > 0);
      const dernier = points[points.length - 1];
      if (position && dernier && Math.hypot(position[0] - dernier.x, position[2] - dernier.z) > 150) points = []; // un portail
      if (position && dt) points.push({ x: position[0], y: position[1], z: position[2], vie: DUREE });
      if (points.length > MAX) points.shift();
      points.forEach(({ x, y, z, vie }, i) => {
        const force = (vie / DUREE) ** 2, haut = HAUTEUR * vie / DUREE; // elle s'amincit et s'éteint
        places.set([x, y - haut, z, x, y + haut, z], i * 6);
        for (const k of [0, 3]) couleurs.set([teinte.r * force, teinte.g * force, teinte.b * force], i * 6 + k);
      });
      forme.setDrawRange(0, Math.max(0, points.length - 1) * 6);
      forme.attributes.position.needsUpdate = forme.attributes.color.needsUpdate = true;
    },
  };
}

// ---------- Traces de pneus ----------

export function creerTracesPneus(scene) {
  // InstancedMesh : 1600 traces dessinées en une seule fois
  const traces = new THREE.InstancedMesh(new THREE.BoxGeometry(7, .3, 4),
    new THREE.MeshBasicMaterial({ color: '#4a3d30' }), NB_TRACES);
  traces.frustumCulled = false;
  traces.count = 0;
  scene.add(traces);
  const gabarit = new THREE.Object3D();
  let suivante = 0;

  return {
    marquer(x, y, z, angle) {
      gabarit.position.set(x, y + 1, z);
      gabarit.rotation.y = -angle;
      gabarit.updateMatrix();
      traces.setMatrixAt(suivante, gabarit.matrix);
      suivante = (suivante + 1) % NB_TRACES;
      traces.count = Math.min(NB_TRACES, traces.count + 1);
      traces.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------- Flou de vitesse ----------

// La scène est dessinée dans une image, puis étirée depuis le centre. Le turbo y ajoute des traits de vitesse,
// des couleurs qui se séparent sur les bords, et un éclair au départ.
export function creerFlou(rendu) {
  const image = rendu.capabilities.isWebGL2
    ? new THREE.WebGLMultisampleRenderTarget(2, 2)
    : new THREE.WebGLRenderTarget(2, 2);
  // Profondeur sur 24 bits au lieu de 16 : sinon les montagnes au loin se mélangent et clignotent
  if (rendu.capabilities.isWebGL2) image.depthTexture = new THREE.DepthTexture(2, 2, THREE.UnsignedIntType);
  const matiere = new THREE.ShaderMaterial({
    uniforms: { map: { value: image.texture }, k: { value: 0 }, elan: { value: 0 }, eclair: { value: 0 }, temps: { value: 0 }, teinte: { value: new THREE.Color('#ffffff') } },
    depthTest: false,
    vertexShader: `
      varying vec2 u;
      void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `
      uniform sampler2D map;
      uniform float k, elan, eclair, temps;
      uniform vec3 teinte;
      varying vec2 u;
      float hasard(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
      void main() {
        vec2 d = u - vec2(.5, .45);
        float m = k * smoothstep(.12, .6, length(d)), bord = length(d);
        vec4 c = vec4(0.);
        for (int i = 0; i < 12; i++) {
          float f = float(i) / 11., ecart = elan * (1. - 2. * f); // le rouge au début du flou, le bleu à la fin
          c += texture2D(map, u - d * m * f) * vec4(1. + ecart * .8, 1., 1. - ecart * .8, 1.);
        }
        c /= 12.;
        // Traits de vitesse : l'écran est coupé en rayons, et quelques-uns s'allument au hasard
        float rayon = atan(d.y, d.x) * 24., numero = floor(rayon), tirage = hasard(numero + floor(temps * 18.) * 31.);
        float trait = step(.8, tirage) * (1. - 2. * abs(fract(rayon) - .5)) * smoothstep(.3 + .2 * hasard(numero), .8, bord);
        c.rgb += mix(teinte, vec3(1.), .5) * trait * elan * .55;
        c.rgb += teinte * (elan * .16 * smoothstep(.35, .8, bord) + eclair * .3 * smoothstep(0., .6, bord));
        gl_FragColor = c;
      }`,
  });
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const plan = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), matiere);
  plan.frustumCulled = false;
  scene.add(plan);
  const taille = new THREE.Vector2();

  return {
    // elan : force du turbo ; eclair : de 1 à 0 juste après un évènement ; teinte : couleur des deux
    dessiner(sceneJeu, cameraJeu, vitesse, { elan = 0, eclair = 0, teinte = '#ffffff' } = {}) {
      rendu.getDrawingBufferSize(taille);
      if (image.width !== taille.x || image.height !== taille.y) image.setSize(taille.x, taille.y);
      matiere.uniforms.k.value = Math.min(.16, Math.max(0, vitesse - 150) / 3500);
      if (!CALME) {
        matiere.uniforms.elan.value = Math.min(1.3, elan);
        matiere.uniforms.eclair.value = eclair;
        matiere.uniforms.teinte.value.set(teinte);
        matiere.uniforms.temps.value = performance.now() / 1000 % 100;
      }
      rendu.setRenderTarget(image);
      rendu.render(sceneJeu, cameraJeu);
      rendu.setRenderTarget(null);
      rendu.render(scene, camera);
    },
    liberer() { image.depthTexture?.dispose(); image.dispose(); plan.geometry.dispose(); matiere.dispose(); },
  };
}
