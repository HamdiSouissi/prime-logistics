// V1.7 : page d'inscription en 4 étapes (maquette Main.dc.html).
// Les saisies restent en mémoire de la page : rien n'est écrit dans le navigateur.
import { appeler } from './commun.js';

const $ = (id) => document.getElementById(id);
const ARRETS = [[170, 170], [430, 310], [170, 470], [430, 620], [300, 750]];
const AVANCE = [0, 0.2703, 0.5541, 0.8311, 1];
const TITRES = ['Entreprise', 'Dépôt', 'Votre accès', 'E-mail', 'Essai ouvert'];
const BOUTONS = ['Continuer', 'Continuer', 'Recevoir le code', 'Démarrer mon essai', ''];
const demande = new URLSearchParams(location.search).get('forfait');
const forfait = ['pro', 'essentiel', 'frais'].includes(demande) ? demande : null;

const etat = { etape: 1, chauffeurs: 3, type: 'magasins', depot: null, id: null, sirenCherche: '' };

function montrerErreur(message) {
  $('erreur').textContent = message;
  $('erreur').hidden = message === '';
  // Sur une petite fenêtre, le formulaire défile jusqu'au message.
  if (message !== '' && matchMedia('(min-width: 900px)').matches) $('erreur').scrollIntoView({ block: 'nearest' });
}

function dessiner() {
  const i = etat.etape - 1;
  const fini = etat.etape === 5;
  document.querySelectorAll('[data-step]').forEach((s) => { s.hidden = Number(s.dataset.step) !== etat.etape; });
  $('retour').hidden = !(etat.etape > 1 && !fini);
  $('numero').hidden = etat.etape !== 1;
  $('suite').hidden = fini;
  $('suite').textContent = BOUTONS[i];
  $('ouvrir').hidden = !fini;
  const annonce = fini ? 'Inscription terminée' : `Étape ${etat.etape} sur 4 : ${TITRES[i]}`;
  $('carte').setAttribute('aria-label', annonce);
  $('mini').setAttribute('aria-label', annonce);
  $('trace').style.strokeDashoffset = String(1 - AVANCE[i]);
  $('mini-line').style.strokeDashoffset = String(1 - Math.min(i, 4) / 4);
  $('camion').style.transform = `translate(${ARRETS[i][0]}px, ${ARRETS[i][1]}px)`;
  document.querySelectorAll('.mini-stop').forEach((c, k) => {
    const fait = k < i || fini;
    c.setAttribute('r', k === i ? '10' : '7');
    c.setAttribute('fill', fait ? '#E5202E' : (k === i ? '#141414' : '#FFFFFF'));
    c.setAttribute('stroke', fait ? '#E5202E' : (k === i ? '#141414' : '#8E949B'));
  });
  const details = [
    $('nom').value.trim() || 'À renseigner',
    etat.etape > 2 ? `${villeDuDepot()}${etat.chauffeurs} chauffeur${etat.chauffeurs > 1 ? 's' : ''}` : 'Et chauffeurs',
    etat.etape > 3 ? ($('contact').value.trim() || 'Administrateur') : 'Administrateur',
    etat.etape > 4 ? 'Vérifié' : 'À vérifier',
    '14 jours',
  ];
  document.querySelectorAll('.arret').forEach((groupe, k) => {
    const cercle = groupe.querySelector('circle');
    const numero = groupe.querySelector('.arret-n');
    const fait = k < i || fini;
    cercle.setAttribute('r', k === i ? '0' : '17');
    cercle.setAttribute('fill', fait ? '#E5202E' : '#FFFFFF');
    cercle.setAttribute('stroke', fait ? '#E5202E' : '#141414');
    numero.setAttribute('fill', fait ? '#FFFFFF' : '#141414');
    numero.textContent = k === i ? '' : String(k + 1);
    groupe.querySelector('.arret-d').textContent = details[k];
  });
}

/** Ville lue dans l'adresse du dépôt (ou du siège), pour la carte de progression. */
function villeDuDepot() {
  const adresse = $('meme').checked ? $('adresse').value : $('depot').value;
  const trouve = /\d{5}\s+([^,]+)/.exec(adresse);
  return trouve ? `${trouve[1].trim()}, ` : '';
}

function aller(etape) {
  etat.etape = etape;
  montrerErreur('');
  dessiner();
  document.querySelector(`[data-step="${etape}"] .in-h`)?.focus();
}

// Étape 1 : recherche du SIREN, jamais bloquante.
$('siren').addEventListener('input', async () => {
  const siren = $('siren').value.replace(/\D/g, '');
  if (siren.length !== 9) {
    etat.sirenCherche = '';
    $('found').hidden = true;
    return;
  }
  if (siren === etat.sirenCherche) return;
  etat.sirenCherche = siren;
  try {
    const fiche = await appeler('inscription.siren', { siren });
    if (etat.sirenCherche !== siren) return;
    $('found').hidden = !fiche.trouve;
    if (fiche.trouve) {
      $('nom').value = fiche.nom;
      $('adresse').value = fiche.adresse;
    }
    montrerErreur('');
    dessiner();
  } catch (erreur) {
    $('found').hidden = true;
    if (erreur.code === 'SIREN_INVALIDE') montrerErreur(erreur.message);
  }
});
$('nom').addEventListener('input', dessiner);

// Étape 2 : dépôt, chauffeurs, type de livraison.
$('meme').addEventListener('change', () => { $('depot-bloc').hidden = $('meme').checked; });
let minuterie = 0;
$('depot').addEventListener('input', () => {
  etat.depot = null;
  clearTimeout(minuterie);
  const requete = $('depot').value.trim();
  if (requete.length < 3) {
    $('suggestions').hidden = true;
    return;
  }
  minuterie = setTimeout(async () => {
    const { results = [] } = await appeler('inscription.adresse', { query: requete }).catch(() => ({}));
    if ($('depot').value.trim() !== requete) return;
    $('suggestions').replaceChildren(...results.map((r) => {
      const bouton = document.createElement('button');
      bouton.type = 'button';
      bouton.textContent = [r.label, r.secondary].filter(Boolean).join(', ');
      bouton.addEventListener('click', () => {
        etat.depot = { label: bouton.textContent, lat: r.lat, lng: r.lng };
        $('depot').value = bouton.textContent;
        $('suggestions').hidden = true;
      });
      const li = document.createElement('li');
      li.append(bouton);
      return li;
    }));
    $('suggestions').hidden = results.length === 0;
  }, 350);
});
const changerNombre = (delta) => {
  etat.chauffeurs = Math.max(1, Math.min(99, etat.chauffeurs + delta));
  $('nombre').textContent = String(etat.chauffeurs);
};
$('moins').addEventListener('click', () => changerNombre(-1));
$('plus').addEventListener('click', () => changerNombre(1));
document.querySelectorAll('[data-kind]').forEach((bouton) => bouton.addEventListener('click', () => {
  etat.type = bouton.dataset.kind;
  document.querySelectorAll('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', String(b === bouton)));
}));

/** Dépôt à l'adresse du siège : géolocalisée si possible, sinon laissée à « Bien démarrer ». */
async function depotDuSiege() {
  const adresse = $('adresse').value.trim();
  const { results = [] } = await appeler('inscription.adresse', { query: adresse }).catch(() => ({}));
  return results[0] ? { label: adresse, lat: results[0].lat, lng: results[0].lng } : null;
}

// Étape 3.
$('mdp').addEventListener('input', () => {
  const reste = 10 - $('mdp').value.length;
  $('mdpa').textContent = reste <= 0 ? '10 caractères minimum : c’est bon.' : `Encore ${reste} caractère${reste > 1 ? 's' : ''}.`;
});
$('code').addEventListener('input', () => { $('code').value = $('code').value.replace(/\D/g, '').slice(0, 6); });

async function envoyerDemande() {
  const depot = $('meme').checked ? await depotDuSiege() : etat.depot;
  const { id } = await appeler('inscription.envoyer', {
    siren: $('siren').value,
    nom: $('nom').value,
    adresse_siege: $('adresse').value,
    depot,
    chauffeurs: etat.chauffeurs,
    type_livraison: etat.type,
    contact_nom: $('contact').value,
    telephone: $('telephone').value,
    email: $('email').value,
    password: $('mdp').value,
    cgv: $('cgv').checked,
    site_web: $('site_web').value,
  });
  etat.id = id;
  $('envoye-a').textContent = $('email').value.trim();
}

function controler() {
  if (etat.etape === 1) {
    if ($('siren').value.replace(/\D/g, '').length !== 9) return 'Entrez les 9 chiffres de votre SIREN.';
    if (!$('nom').value.trim() || !$('adresse').value.trim()) return 'Renseignez le nom et l’adresse de votre entreprise.';
  }
  if (etat.etape === 3) {
    if (!$('contact').value.trim() || !$('email').checkValidity() || !$('email').value) return 'Renseignez votre nom et un e-mail valide.';
    if ($('mdp').value.length < 10) return 'Le mot de passe doit faire au moins 10 caractères.';
    if (!$('cgv').checked) return 'Acceptez les conditions générales et la politique de confidentialité.';
  }
  if (etat.etape === 4 && $('code').value.length !== 6) return 'Entrez les 6 chiffres du code.';
  return '';
}

$('form').addEventListener('submit', async (evenement) => {
  evenement.preventDefault();
  const probleme = controler();
  if (probleme) {
    montrerErreur(probleme);
    return;
  }
  $('suite').disabled = true;
  montrerErreur('');
  try {
    if (etat.etape === 3) await envoyerDemande();
    if (etat.etape === 4) {
      const resultat = await appeler('inscription.valider', { id: etat.id, code: $('code').value });
      $('mdp').value = '';
      const suite = forfait ? `./?forfait=${forfait}` : './';
      if (resultat.essai_refuse) {
        location.assign(`./?forfait=${forfait ?? 'pro'}`);
        return;
      }
      const fin = new Date(resultat.fin_le.replace(' ', 'T'));
      $('jusque').textContent = `Jusqu'au ${fin.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} à ${fin.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}. Sans carte bancaire.`;
      $('ouvrir').href = suite;
    }
    aller(etat.etape + 1);
  } catch (erreur) {
    montrerErreur(erreur.message);
  } finally {
    $('suite').disabled = false;
  }
});
$('retour').addEventListener('click', () => aller(Math.max(1, etat.etape - 1)));
$('changer').addEventListener('click', () => aller(3));
$('renvoyer').addEventListener('click', async () => {
  try {
    await appeler('inscription.renvoyer', { id: etat.id });
    montrerErreur('');
  } catch (erreur) {
    montrerErreur(erreur.message);
  }
});

dessiner();
