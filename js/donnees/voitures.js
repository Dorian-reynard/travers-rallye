// Les réglages sont dans donnees/voitures.json, lus aussi par le serveur.
//  id            nom interne : le modèle 3D est modeles/voitures/<id>.glb
//  specialite    type de circuit où la voiture est avantagée (voir reglerPour dans physique.js)
//  acceleration, frottement, adherence, maniabilite    conduite sur la piste
//  horsPiste     freinage subi hors piste : plus c'est petit, mieux la voiture coupe
//  verglas       part de l'adhérence gardée sur le verglas (0 à 1)
export const VOITURES = await (await fetch('donnees/voitures.json')).json();

// Les jauges du garage, calculées à partir des vrais réglages
const STATS = {
  'Accélération': v => v.acceleration,
  'Vitesse max': v => v.acceleration / v.frottement,
  'Adhérence': v => v.adherence,
  'Maniabilité': v => v.maniabilite,
  'Hors piste': v => v.acceleration / (v.frottement + v.horsPiste), // vitesse atteinte dans l'herbe
  'Verglas': v => v.adherence * v.verglas,
};

// [nom, valeur de 0 à 100] : la moins bonne voiture est à 20, la meilleure à 100.
// Une voiture équipée peut faire un peu mieux ou un peu moins bien.
export function jauges(voiture) {
  return Object.entries(STATS).map(([nom, calcul]) => {
    const valeurs = VOITURES.map(calcul), min = Math.min(...valeurs), max = Math.max(...valeurs);
    const valeur = 20 + 80 * (calcul(voiture) - min) / (max - min || 1);
    return [nom, Math.max(4, Math.min(120, valeur))];
  });
}
