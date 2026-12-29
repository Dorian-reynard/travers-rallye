// L'écran d'arrivée sur le site : créer son compte ou se connecter.
import { compte, retrouverCompte, entrer, envoyerAttente, jouerHorsLigne, dernierPseudo, dejaInscrit } from '../compte.js';
import { reprendreAnciensRecords } from '../records.js';
import { envoyerFantomesManquants } from '../rival.js';
import { ecran, afficher, bouton } from './ecran.js';

// Appelle « suite » dès que le joueur est connu
export async function ouvrirSession(suite) {
  afficher('<h1>TRAVERS</h1><p>Connexion…</p>', {});
  try {
    if (await retrouverCompte()) {
      rattraper();
      return suite();
    }
    ecranConnexion(suite);
  } catch (erreur) {
    console.error(erreur);
    afficher(`<h1>TRAVERS</h1><h2>Classement injoignable</h2>
      <p>Tu peux jouer quand même : tes meilleurs temps seront publiés à ta prochaine connexion.</p>
      ${bouton('reessayer', 'Réessayer', true)}${bouton('horsLigne', 'Jouer hors ligne')}`, {
      reessayer: () => ouvrirSession(suite),
      horsLigne: () => { jouerHorsLigne(); suite(); },
    });
  }
}

// Publie, sans faire attendre, ce qui n'a pas pu l'être avant
async function rattraper() {
  await envoyerAttente();
  await envoyerFantomesManquants();
}

export function ecranConnexion(suite, nouveau = !dejaInscrit(), pseudo = dernierPseudo()) {
  afficher(`<h1>TRAVERS</h1>
    <form class="connexion">
      <div class="bascule">
        <button type="button" data-action="inscription" aria-pressed="${nouveau}">Créer un compte</button>
        <button type="button" data-action="connexion" aria-pressed="${!nouveau}">Se connecter</button>
      </div>
      <label>Pseudo<input name="pseudo" required minlength="2" maxlength="16" autocomplete="username" autocapitalize="off" spellcheck="false"></label>
      <label>Mot de passe<input name="motDePasse" type="password" required minlength="8" maxlength="128"
        autocomplete="${nouveau ? 'new-password' : 'current-password'}"></label>
      <p class="aide">${nouveau ? '8 caractères au minimum. Prends-en un que tu n\'utilises nulle part ailleurs.' : 'Mot de passe oublié ? Demande à la personne qui héberge le jeu.'}</p>
      <p class="avis" role="alert"></p>
      <button class="action principale">${nouveau ? 'Créer mon compte' : 'Me connecter'}</button>
    </form>`, {
    inscription: () => ecranConnexion(suite, true, formulaire.pseudo.value),
    connexion: () => ecranConnexion(suite, false, formulaire.pseudo.value),
  });

  const formulaire = ecran.querySelector('form'), avis = ecran.querySelector('.avis');
  formulaire.pseudo.value = pseudo;
  formulaire[pseudo ? 'motDePasse' : 'pseudo'].focus();
  formulaire.onsubmit = async evenement => {
    evenement.preventDefault();
    const envoyer = formulaire.querySelector('.principale');
    envoyer.disabled = true;
    avis.textContent = '';
    try {
      await entrer(nouveau, formulaire.pseudo.value.trim(), formulaire.motDePasse.value);
    } catch (erreur) {
      avis.textContent = erreur.message;
      envoyer.disabled = false;
      return;
    }
    if (compte.connecte) {
      reprendreAnciensRecords();
      rattraper();
    }
    suite();
  };
}
