// Les règles particulières de certains circuits, lues dans donnees/circuits.json. Ce fichier ne dessine rien
// (voir mecanismes3d.js) : il ne dit que ce qui arrive à la voiture. js/physique.js l'appelle à chaque image.
//
//  gravite        1 : normale ; 0.45 : tout vole deux fois plus longtemps
//  lacGele        { frein, adherence } : part du freinage et de l'adhérence qui restent sur l'eau gelée (relief.mer)
//  geysers        [[x, z], ...] : ils jaillissent en rythme, et projettent en avant la voiture qui passe dessus
//  portails       [{ entree: [x, z], sortie: [x, z], cap }, ...] : on ressort avec la même vitesse, vers « cap » (radians)
//  accelerateurs  [[x, z, cap], ...] : des flèches au sol, qui poussent dans leur sens ; hors piste, elles servent aussi de tremplin

export const GEYSER = { rayon: 62, periode: 2.4, duree: 1.4, elan: 340, pousse: 380, portee: 90 };
export const PORTAIL = { rayon: 58, hauteur: 150, repit: .6 };
export const ACCELERATEUR = { rayon: 62, elan: 420, saut: 210, repit: .35 };

// Les geysers partent chacun leur tour : le numéro décale le rythme
export const jaillit = (numero, temps) => (temps + numero * .8) % GEYSER.periode < GEYSER.duree;

export function creerMecanismes(circuit) {
  const { gravite = 1, lacGele = null, geysers = [], portails = [], accelerateurs = [] } = circuit;
  const pres = (etat, x, z, rayon) => Math.abs(etat.x - x) < rayon && Math.hypot(etat.x - x, etat.z - z) < rayon;

  return {
    gravite, lacGele, geysers, portails, accelerateurs,

    // Renvoie ce qui vient de se passer : { type: 'geyser' | 'portail' | 'accelerateur', tour }, ou null
    agir(etat, relief, dt) {
      etat.repitMecanisme = Math.max(0, etat.repitMecanisme - dt);
      if (etat.repitMecanisme) return null;

      for (let i = 0; i < geysers.length; i++) {
        const [x, z] = geysers[i];
        if (!jaillit(i, etat.temps) || !pres(etat, x, z, GEYSER.rayon) || etat.y > relief.sol(x, z) + GEYSER.portee) continue;
        // Il projette vers le haut, et vers l'avant : dans le sens où on arrive
        const vitesse = Math.hypot(etat.vx, etat.vz) || 1;
        etat.vx *= 1 + GEYSER.pousse / Math.max(vitesse, 100);
        etat.vz *= 1 + GEYSER.pousse / Math.max(vitesse, 100);
        etat.vy = GEYSER.elan;
        etat.y += 1;
        etat.enLair = true;
        etat.repitMecanisme = GEYSER.duree;
        return { type: 'geyser', tour: 0 };
      }

      for (const { entree: [x, z], sortie, cap } of portails) {
        if (!pres(etat, x, z, PORTAIL.rayon) || etat.y > relief.sol(x, z) + PORTAIL.hauteur) continue;
        // La vitesse tourne avec la voiture, pour ressortir droit devant même en dérapant
        const hauteur = etat.y - relief.sol(x, z), sens = Math.atan2(etat.vz, etat.vx), vitesse = Math.hypot(etat.vx, etat.vz);
        const tour = cap - (vitesse > 1 ? sens : etat.angle);
        etat.vx = Math.cos(cap) * vitesse;
        etat.vz = Math.sin(cap) * vitesse;
        etat.angle += tour;
        [etat.x, etat.z] = sortie;
        etat.y = relief.sol(...sortie) + Math.max(0, hauteur);
        etat.repitMecanisme = PORTAIL.repit;
        return { type: 'portail', tour };
      }

      if (!etat.enLair) {
        for (const [x, z, cap] of accelerateurs) {
          if (!pres(etat, x, z, ACCELERATEUR.rayon)) continue;
          etat.vx += Math.cos(cap) * ACCELERATEUR.elan;
          etat.vz += Math.sin(cap) * ACCELERATEUR.elan;
          etat.repitMecanisme = ACCELERATEUR.repit;
          // Dans l'herbe, le frottement mangerait tout l'élan : la flèche y sert de tremplin
          if (etat.horsPiste) { etat.vy = ACCELERATEUR.saut; etat.y += 1; etat.enLair = etat.saute = true; }
          return { type: 'accelerateur', tour: 0 };
        }
      }
      return null;
    },
  };
}
