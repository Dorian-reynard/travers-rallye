// Clavier et boutons tactiles. Le reste du jeu lit seulement l'objet « commandes ».

export const commandes = { gaz: false, frein: false, gauche: false, droite: false, turbo: false };

const TOUCHES = {
  z: 'gaz', q: 'gauche', // clavier AZERTY
  w: 'gaz', a: 'gauche', // clavier QWERTY
  s: 'frein', d: 'droite', ' ': 'turbo',
  arrowup: 'gaz', arrowdown: 'frein', arrowleft: 'gauche', arrowright: 'droite',
};

export function relacherTout() {
  for (const nom in commandes) commandes[nom] = false;
}

function surTouche(evenement, appuyee) {
  if (evenement.target instanceof HTMLInputElement) return; // le joueur écrit son pseudo
  const nom = TOUCHES[evenement.key.toLowerCase()];
  if (!nom) return;
  commandes[nom] = appuyee;
  evenement.preventDefault();
}

export function ecouterCommandes() {
  addEventListener('keydown', e => surTouche(e, true));
  addEventListener('keyup', e => surTouche(e, false));
  addEventListener('blur', relacherTout);
  for (const bouton of document.querySelectorAll('.tactile')) {
    const nom = bouton.dataset.commande;
    bouton.addEventListener('pointerdown', e => {
      e.preventDefault();
      bouton.setPointerCapture(e.pointerId);
      commandes[nom] = true;
    });
    const relacher = () => { commandes[nom] = false; };
    bouton.addEventListener('pointerup', relacher);
    bouton.addEventListener('pointercancel', relacher);
  }
}
