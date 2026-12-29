// Ciel, brouillard, lumières et caméra de la course.
import { rendu } from './rendu.js';

export function creerScene() {
  const scene = new THREE.Scene();
  scene.background = creerCiel();
  scene.environment = creerReflets();
  scene.fog = new THREE.Fog('#f09a72', 900, 2800);
  scene.add(new THREE.HemisphereLight(0xb79ae0, 0x6a4a48, .7));
  return scene;
}

function creerCiel() {
  const image = document.createElement('canvas');
  image.width = 2;
  image.height = 256;
  const dessin = image.getContext('2d'), degrade = dessin.createLinearGradient(0, 0, 0, 256);
  for (const [position, couleur] of [[0, '#46366f'], [.3, '#c2607f'], [.48, '#ff9a5a'], [.6, '#ffd27a']]) {
    degrade.addColorStop(position, couleur);
  }
  dessin.fillStyle = degrade;
  dessin.fillRect(0, 0, 2, 256);
  return new THREE.CanvasTexture(image);
}

// Image floue du ciel, reflétée par la carrosserie, les vitres et les chromes
let reflets = null;

export function creerReflets() {
  if (reflets) return reflets;
  const decor = new THREE.Scene();
  decor.background = new THREE.Color('#8a7f9c');
  const panneau = (couleur, l, h, x, y, z) => {
    const p = new THREE.Mesh(new THREE.BoxGeometry(l, h, l), new THREE.MeshBasicMaterial({ color: couleur }));
    p.position.set(x, y, z);
    decor.add(p);
  };
  panneau('#4a4038', 60, 1, 0, -6, 0);   // sol
  panneau('#ffe2bd', 9, 5, -16, 7, -8);  // soleil couchant
  panneau('#ffffff', 12, 1, 0, 15, 0);   // ciel au zénith
  panneau('#c98a86', 6, 5, 16, 3, 10);   // montagnes
  const generateur = new THREE.PMREMGenerator(rendu);
  reflets = generateur.fromScene(decor, .04).texture;
  generateur.dispose();
  return reflets;
}

export function creerSoleil(scene) {
  const soleil = new THREE.DirectionalLight(0xff9a4d, 1.25);
  soleil.castShadow = true;
  soleil.shadow.mapSize.set(2048, 2048);
  Object.assign(soleil.shadow.camera, { left: -700, right: 700, top: 700, bottom: -700, near: 1, far: 3000 });
  soleil.shadow.bias = -.0005;
  soleil.shadow.normalBias = 2;
  scene.add(soleil, soleil.target);

  return {
    // Les ombres ne sont calculées qu'autour de la voiture
    suivre({ x, y, z }) {
      soleil.target.position.set(x, y, z);
      soleil.position.set(x - 900, y + 300, z - 400);
    },
    liberer() { soleil.shadow.map?.dispose(); },
  };
}

export function creerCameraPoursuite(angleDepart) {
  const camera = new THREE.PerspectiveCamera(65, 1, 1, 4000);
  let angle = angleDepart, elan = 0, secousse = 0, temps = 0; // elan : 0 au repos, 1 en plein turbo

  return {
    camera,
    // Secousse à l'atterrissage, selon la vitesse de chute ; rien pour un petit saut
    secouer(impact) { secousse = Math.max(secousse, Math.min(9, (impact - 110) / 20)); },
    // Tourne avec un léger retard sur la voiture, ce qui rend les dérapages visibles
    suivre({ x, y, z, angle: cible }, { trace, relief }, dt, turbo) {
      angle += Math.atan2(Math.sin(cible - angle), Math.cos(cible - angle)) * Math.min(1, dt * 4);
      // Turbo : la caméra recule et le champ de vision s'élargit, vite à l'aller, doucement au retour
      elan += ((turbo ? 1 : 0) - elan) * Math.min(1, dt * (turbo ? 9 : 2.5));
      camera.fov = 65 + 13 * elan;
      camera.updateProjectionMatrix();
      const recul = 130 + 22 * elan;
      const cx = x - Math.cos(angle) * recul, cz = z - Math.sin(angle) * recul;
      const route = trace.plusProche(cx, cz);
      if (trace.dansTunnel(route.i) && route.distance < 250) {
        // Dans un tunnel, la caméra reste entre les parois et sous la voûte
        const garde = Math.min(1, 62 / (route.distance || 1));
        camera.position.set(route.x + (cx - route.x) * garde, Math.min(y + 60, route.hauteur + 82), route.z + (cz - route.z) * garde);
      } else {
        camera.position.set(cx, Math.max(y + 65, relief.terrain(cx, cz) + 30), cz);
      }
      temps += dt;
      secousse *= Math.exp(-7 * dt);
      const tremble = Math.sin(temps * 55) * secousse;
      camera.position.y += tremble;
      camera.lookAt(x + Math.cos(angle) * 60, y + 10 - tremble, z + Math.sin(angle) * 60);
    },
  };
}
