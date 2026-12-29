// Dialogue avec le serveur (serveur.py) pour le classement en ligne.

async function demander(adresse, options) {
  let reponse;
  try {
    reponse = await fetch(adresse, options);
  } catch {
    throw new Error('Serveur injoignable');
  }
  const type = reponse.headers.get('Content-Type') || '';
  if (!type.includes('json')) throw new Error('Classement indisponible : lance le jeu avec serveur.py');
  const donnees = await reponse.json();
  if (!reponse.ok) throw new Error(donnees.erreur);
  return donnees;
}

export const lireClassement = circuit => demander(`api/classement?circuit=${encodeURIComponent(circuit.id)}`);

export const publierTemps = (pseudo, circuit, voiture, build, temps) => demander('api/scores', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    pseudo, circuit: circuit.id, voiture: voiture.id, pneus: build.pneus.id, chassis: build.chassis.id, temps,
  }),
});

export function lirePseudo() {
  try { return localStorage.getItem('travers:pseudo') || ''; } catch { return ''; }
}

export function retenirPseudo(pseudo) {
  try { localStorage.setItem('travers:pseudo', pseudo); } catch { /* stockage indisponible */ }
}
