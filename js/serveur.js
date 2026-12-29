// Dialogue avec serveur.py : comptes et classement.

// Envoie une demande au serveur (en POST si « donnees » est fourni) et renvoie sa réponse.
// En cas d'échec, erreur.refus indique que le serveur a compris la demande et l'a rejetée pour de bon.
export async function demander(adresse, donnees) {
  let reponse;
  try {
    reponse = await fetch(adresse, donnees && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(donnees),
    });
  } catch {
    throw new Error('Serveur injoignable');
  }
  const type = reponse.headers.get('Content-Type') || '';
  if (!type.includes('json')) throw new Error('Classement indisponible : lance le jeu avec serveur.py');
  const resultat = await reponse.json();
  if (!reponse.ok) throw Object.assign(new Error(resultat.erreur), { refus: reponse.status === 400, deconnecte: reponse.status === 401 });
  return resultat;
}

export const lireClassement = circuit => demander(`api/classement?circuit=${encodeURIComponent(circuit.id)}`);
// pseudo : la course d'un joueur précis, au lieu du meilleur (seulement sur le serveur des IA)
export const lireMeilleurParcours = (circuit, pseudo) =>
  demander(`api/meilleur?circuit=${encodeURIComponent(circuit.id)}${pseudo ? `&pseudo=${encodeURIComponent(pseudo)}` : ''}`);
export const lireParcoursPilote = circuit => demander(`api/pilote?circuit=${encodeURIComponent(circuit.id)}`);
export const lireGeneral = () => demander('api/general');
