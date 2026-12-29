// Effets visuels : poussière, traces de pneus et flou de vitesse.

const NB_PARTICULES = 220;
const NB_TRACES = 1600;
export const COULEURS_TURBO = ['#7fd8ff', '#ff8a1f']; // jauge qui se remplit, jauge pleine
const auHasard = () => Math.random() - .5;

export function creerParticules(scene, ambiance) {
  const cube = new THREE.BoxGeometry(1, 1, 1);
  const poussiere = new THREE.MeshBasicMaterial({ color: ambiance.poussiere, transparent: true, opacity: .45, depthWrite: false });
  const terre = new THREE.MeshLambertMaterial({ color: ambiance.mottes });
  // Étincelles du turbo, mêmes couleurs que la jauge
  const etincelles = COULEURS_TURBO.map(color => new THREE.MeshBasicMaterial({ color }));
  const particules = Array.from({ length: NB_PARTICULES }, () => {
    const objet = new THREE.Mesh(cube, poussiere);
    objet.visible = false;
    scene.add(objet);
    return { objet, vie: 0 };
  });
  let derniere = 0;

  return {
    // deTerre : mottes projetées hors piste ; sinon simple nuage de poussière
    emettre(x, y, z, deTerre) {
      derniere = (derniere + 1) % NB_PARTICULES; // on réutilise la plus ancienne
      const p = particules[derniere];
      p.deTerre = deTerre;
      p.vie = p.duree = deTerre ? .7 : .9;
      p.taille = deTerre ? 3 + Math.random() * 4 : 5 + Math.random() * 4;
      p.vx = auHasard() * (deTerre ? 110 : 30);
      p.vz = auHasard() * (deTerre ? 110 : 30);
      p.vy = deTerre ? 50 + Math.random() * 90 : 12;
      p.objet.material = deTerre ? terre : poussiere;
      p.objet.position.set(x, y + 4, z);
      p.objet.visible = true;
    },
    // Petits éclats vifs, sous les roues pendant la charge et derrière pendant la poussée
    etinceler(x, y, z, niveau) {
      derniere = (derniere + 1) % NB_PARTICULES;
      const p = particules[derniere];
      Object.assign(p, { deTerre: true, vie: .3, duree: .3, taille: 2 + Math.random() * 2,
        vx: auHasard() * 140, vz: auHasard() * 140, vy: 40 + Math.random() * 60 });
      p.objet.material = etincelles[niveau - 1];
      p.objet.position.set(x, y + 3, z);
      p.objet.visible = true;
    },
    animer(dt) {
      for (const p of particules) {
        if (p.vie <= 0) continue;
        p.vie -= dt;
        if (p.vie <= 0) { p.objet.visible = false; continue; }
        if (p.deTerre) p.vy -= 300 * dt;
        const { position, scale, rotation } = p.objet;
        position.x += p.vx * dt;
        position.y += p.vy * dt;
        position.z += p.vz * dt;
        const reste = p.vie / p.duree;
        scale.setScalar(p.deTerre ? p.taille : p.taille * (1 + 2.2 * (1 - reste)) * Math.min(1, reste * 3));
        rotation.x += dt * 4;
        rotation.y += dt * 3;
      }
    },
  };
}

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

// Flou radial : la scène est dessinée dans une image, puis étirée depuis le centre.
export function creerFlou(rendu) {
  const image = rendu.capabilities.isWebGL2
    ? new THREE.WebGLMultisampleRenderTarget(2, 2)
    : new THREE.WebGLRenderTarget(2, 2);
  // Profondeur sur 24 bits au lieu de 16 : sinon les montagnes au loin se mélangent et clignotent
  if (rendu.capabilities.isWebGL2) image.depthTexture = new THREE.DepthTexture(2, 2, THREE.UnsignedIntType);
  const matiere = new THREE.ShaderMaterial({
    uniforms: { map: { value: image.texture }, k: { value: 0 } },
    depthTest: false,
    vertexShader: `
      varying vec2 u;
      void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `
      uniform sampler2D map;
      uniform float k;
      varying vec2 u;
      void main() {
        vec2 d = u - vec2(.5, .45);
        float m = k * smoothstep(.12, .6, length(d));
        vec4 c = vec4(0.);
        for (int i = 0; i < 12; i++) c += texture2D(map, u - d * m * float(i) / 11.);
        gl_FragColor = c / 12.;
      }`,
  });
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const plan = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), matiere);
  plan.frustumCulled = false;
  scene.add(plan);
  const taille = new THREE.Vector2();

  return {
    dessiner(sceneJeu, cameraJeu, vitesse) {
      rendu.getDrawingBufferSize(taille);
      if (image.width !== taille.x || image.height !== taille.y) image.setSize(taille.x, taille.y);
      matiere.uniforms.k.value = Math.min(.16, Math.max(0, vitesse - 150) / 3500);
      rendu.setRenderTarget(image);
      rendu.render(sceneJeu, cameraJeu);
      rendu.setRenderTarget(null);
      rendu.render(scene, camera);
    },
    liberer() { image.depthTexture?.dispose(); image.dispose(); plan.geometry.dispose(); matiere.dispose(); },
  };
}
