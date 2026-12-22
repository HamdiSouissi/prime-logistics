// V1.7 : choix d'un mot de passe depuis un lien (invitation, oubli, administration).
import { appeler } from './commun.js';

const $ = (id) => document.getElementById(id);
const jeton = new URLSearchParams(location.search).get('jeton') ?? '';
// Le jeton ne reste pas dans l'adresse affichée ni dans l'historique.
history.replaceState(null, '', location.pathname);

function montrer(id) {
  ['form-mdp', 'form-lien', 'fini'].forEach((bloc) => { $(bloc).hidden = bloc !== id; });
  $('erreur').hidden = true;
}

function erreur(message) {
  $('erreur').textContent = message;
  $('erreur').hidden = false;
}

function terminer(titre, texte) {
  $('fini-titre').textContent = titre;
  $('fini-texte').textContent = texte;
  montrer('fini');
}

$('mdp').addEventListener('input', () => {
  const reste = 10 - $('mdp').value.length;
  $('mdpa').textContent = reste <= 0 ? '10 caractères minimum : c’est bon.' : `Encore ${reste} caractère${reste > 1 ? 's' : ''}.`;
});

$('form-mdp').addEventListener('submit', async (evenement) => {
  evenement.preventDefault();
  if ($('mdp').value.length < 10) {
    erreur('Le mot de passe doit faire au moins 10 caractères.');
    return;
  }
  $('valider').disabled = true;
  try {
    await appeler('auth.mdp.changer', { jeton, password: $('mdp').value });
    terminer('Mot de passe enregistré.', 'Connectez-vous avec ce nouveau mot de passe.');
  } catch (e) {
    if (e.code === 'LIEN_EXPIRE') montrer('form-lien');
    else erreur(e.message);
  } finally {
    $('valider').disabled = false;
  }
});

$('form-lien').addEventListener('submit', async (evenement) => {
  evenement.preventDefault();
  if (!$('email').value || !$('email').checkValidity()) {
    erreur('Entrez un e-mail valide.');
    return;
  }
  $('recevoir').disabled = true;
  try {
    await appeler('auth.mdp.demander', { email: $('email').value });
    terminer('Regardez vos e-mails.', 'Si un compte existe avec cette adresse, un lien vient d’être envoyé.');
  } catch (e) {
    erreur(e.message);
  } finally {
    $('recevoir').disabled = false;
  }
});

try {
  const { valide, email } = jeton ? await appeler('auth.mdp.lien', { jeton }) : { valide: false };
  if (valide) {
    $('compte').textContent = email;
    montrer('form-mdp');
  } else {
    montrer('form-lien');
  }
} catch (e) {
  erreur(e.message);
}
